import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

function carregar(caminho, deps) {
  const fonte=readFileSync(new URL("../src/"+caminho,import.meta.url),"utf8");
  const js=ts.transpileModule(fonte,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const modulo={};
  compileFunction(js,["require","exports"])(nome=>{assert.ok(Object.hasOwn(deps,nome),nome);return deps[nome];},modulo);
  return modulo;
}
test("Cópia privada guarda os bytes do áudio antes do envio, uma repetição não duplica e a falha de armazenamento impede o envio",async()=>{
  const eventos=[], mensagens=new Map(), arquivos=new Map();
  let falharStorage=false;
  const db={from(){let id,sit,atualizacao;
    const aplicar=()=>{const m=mensagens.get(id);if(atualizacao&&m&&(!sit||sit===m.status))Object.assign(m,atualizacao);return {data:m,error:null};};
    const q={insert:async linha=>{if(mensagens.has(linha.id))return {error:{code:"23505"}};mensagens.set(linha.id,linha);eventos.push("reserva");return {error:null};},
      update:valor=>{atualizacao=valor;return q;},select:()=>q,eq:(k,v)=>{if(k==="id")id=v;else if(k==="status")sit=v;return q;},maybeSingle:async()=>aplicar(),
      then:(a,b)=>Promise.resolve(aplicar()).then(a,b)};
    return q;},storage:{from:bucket=>({upload:async(caminho,dados,op)=>{assert.equal(bucket,"docs");assert.equal(op.upsert,false);eventos.push("copia");if(falharStorage)return {error:"falhou"};arquivos.set(caminho,Buffer.from(dados));return {error:null};}})}};
  const midia=carregar("lib/whatsapp/midia-saida.ts",{"server-only":{},"node:crypto":crypto,"@/lib/supabase/admin":{supabaseAdmin:()=>db},
    "@/lib/meta":{enviarArquivoWhatsapp:async(_,arquivo)=>{eventos.push("provedor");assert.deepEqual(Buffer.from(arquivo.base64,"base64"),Buffer.from([0,1,2,255]));return "synthetic-message";}}});
  const e={id:crypto.randomUUID(),conversa:crypto.randomUUID(),autor:crypto.randomUUID(),telefone:"fixture",dados:Buffer.from([0,1,2,255]),tipo:"audio",mime:"audio/ogg",nome:"voz.ogg",legenda:""};
  assert.deepEqual(await midia.enviarMidiaNaConversa(e),{id:e.id,duplicada:false});
  assert.deepEqual(eventos,["reserva","copia","provedor"]);
  assert.deepEqual(arquivos.get("whatsapp/midia/"+e.id+"/voz.ogg"),e.dados);
  assert.equal(mensagens.get(e.id).status,"sent");
  assert.deepEqual(await midia.enviarMidiaNaConversa(e),{id:e.id,duplicada:true});
  falharStorage=true;const novo={...e,id:crypto.randomUUID()};
  await assert.rejects(midia.enviarMidiaNaConversa(novo),/guardar/);
  assert.equal(mensagens.get(novo.id).status,"falha");assert.equal(eventos.filter(v=>v==="provedor").length,1);
});
test("Contato público qualifica uma única ficha e valida o telefone, a origem e o aceite",async()=>{
  const registros=new Map();let permitida=true;
  const db={rpc:async(_,args)=>{if(registros.has(args.p_id))return {error:{}};registros.set(args.p_id,args);return {error:null};},from:()=>{let id;const b={select:()=>b,eq:(k,v)=>{if(k==="id")id=v;return b;},maybeSingle:async()=>({data:registros.get(id)})};return b;}};
  const mod=carregar("app/api/contato-imobiliaria/route.ts",{"node:crypto":crypto,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/seguranca/json-limitado":carregar("lib/seguranca/json-limitado.ts",{}),
    "@/lib/seguranca/origem":{conferirOrigem:()=>({ok:permitida})},"@/lib/crmSetores":{FUNIL_QUALIFICACAO:"funil"},"@/lib/seguranca/limite":{ipDoPedido:()=>"fixture",limitar:()=>({permitido:true})}});
  const dados={nome:"Teste",whatsapp:"(11) 99999-0000",pedido:crypto.randomUUID(),aceite:"on",interesse:"locacao"};
  const enviar=(b)=>mod.POST(new Request("https://example.invalid/api/contato-imobiliaria",{method:"POST",body:JSON.stringify(b)}));
  assert.equal((await enviar({...dados,aceite:""})).status,400);
  assert.equal((await enviar({...dados,whatsapp:"abc"})).status,400);
  assert.equal((await enviar(dados)).status,200);assert.equal((await enviar(dados)).status,200);
  assert.equal(registros.size,1);const [f]=registros.values();assert.equal(f.p_autor,null);assert.equal(f.p_dados.locacao,true);assert.equal(f.p_dados.autorizou_contato,true);
  permitida=false;assert.equal((await enviar(dados)).status,403);
});
