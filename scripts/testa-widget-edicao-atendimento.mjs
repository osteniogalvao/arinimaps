import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import ts from "typescript";

const load=(file,deps={})=>{
  const source=readFileSync(new URL("../src/"+file,import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};compileFunction(js,["require","exports"])(k=>{assert.ok(Object.hasOwn(deps,k),k);return deps[k]},exports);return exports;
};
const regras=load("lib/atendimento-widget.ts"),ed=load("lib/atendimento-edicao.ts"),corpo=load("lib/seguranca/json-limitado.ts");
const script=load("lib/atendimento-widget-script.ts");
const id=()=>randomUUID();
const site="https://equipe.example", outro="https://outro.example";
function mockDb(tabelas){
  return {from(tabela){
    const tabelaAtual=tabelas[tabela];assert.ok(tabelaAtual,tabela);
    const filtros=[];let op="select",valor;
    const obter=(unico=false)=>{
      let linhas=tabelaAtual.filter(l=>filtros.every(f=>f(l)));
      if(op==="insert"){linhas=[{id:id(),created_at:new Date().toISOString(),...valor}];tabelaAtual.push(...linhas);}
      if(op==="update")for(const l of linhas)Object.assign(l,valor);
      return {data:structuredClone(unico?linhas[0]??null:linhas),error:null};
    };
    const q={select:()=>q,order:()=>q,limit:()=>q,eq:(k,v)=>{filtros.push(l=>l[k]===v);return q},is:(k,v)=>{filtros.push(l=>(l[k]??null)===v);return q},
      or:f=>{assert.equal(f,"status.is.null,status.neq.apagada");filtros.push(l=>l.status!=="apagada");return q;},
      insert:v=>{op="insert";valor=v;return q},update:v=>{op="update";valor=v;return q},maybeSingle:async()=>obter(true),single:async()=>obter(true),
      then:(resolve,reject)=>Promise.resolve().then(()=>obter()).then(resolve,reject)};
    return q;
  }};
}
test("Widget exige origem exata e isola os visitantes entre duas instalações e origens",async()=>{
  const caixa=(token)=>({id:id(),token,ativo:true,titulo:"Atendimento de teste",origens:[site,outro],pedir_nome:true,cor:"#125a41",saudacao:"Olá",posicao:"direita"});
  const a=caixa(id()),b=caixa(id());
  const ts={atendimento_widgets:[a,b],atendimento_widget_sessoes:[],whatsapp_mensagens:[],atendimento_bloqueados:[]};
  const db=mockDb(ts),recebidas=[];
  const api=load("app/api/widget/[token]/[operacao]/route.ts",{"@/lib/seguranca/json-limitado":corpo,"node:crypto":{randomBytes,createHash},
    "@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/atendimento":{entradaAtendimento:async o=>{recebidas.push(o);return true}},
    "@/lib/seguranca/limite":{ipDoPedido:()=>"local",limitar:async()=>({permitido:true})},"@/lib/atendimento-widget":regras,"@/lib/atendimento-widget-script":script});
  const fazer=(box,op,method,origem=site,token="",body)=>api[method](new Request("https://brasil.example/api/widget/"+box.token+"/"+op,{method,
    headers:{Origin:origem,...(token?{Authorization:"Bearer "+token}:{}),"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})}),{params:Promise.resolve({token:box.token,operacao:op})});
  assert.equal(regras.origemWidget("https://site.example/path"),null);
  assert.equal(regras.origemWidget("https://*.site.example"),null);
  assert.equal(regras.origemWidget("https://site.example"),"https://site.example");
  assert.equal((await fazer(a,"config","GET","https://equipe.example.fora.invalid")).status,404);
  const opts=await fazer(a,"messages","OPTIONS");assert.equal(opts.status,204);assert.equal(opts.headers.get("Access-Control-Allow-Origin"),site);
  const conf=await fazer(a,"config","GET");assert.equal((await conf.json()).preChatAtivo,true);
  assert.equal((await fazer(a,"session","POST",site,"",{})).status,400);
  const resp=await fazer(a,"session","POST",site,"",{preChat:{nome:"Visitante sintético"}}), {contactToken}=await resp.json();assert.equal(resp.status,201);assert.match(contactToken,/^[a-f0-9]{64}$/);
  assert.equal((await fazer(a,"session","POST",site,contactToken,{})).status,200);
  assert.equal((await fazer(b,"messages","GET",site,contactToken)).status,404);
  assert.equal((await fazer(a,"messages","GET",outro,contactToken)).status,404);
  assert.equal((await fazer(a,"messages","POST",site,contactToken,{texto:"Teste privado"})).status,201);
  assert.equal(recebidas.length,1);assert.ok(!JSON.stringify(ts).includes(contactToken));
  ts.whatsapp_mensagens.push({id:id(),telefone:recebidas[0].telefone,canal:"site",direcao:"saida",texto:"Resposta sintética",created_at:new Date().toISOString()});
  const hist=await(await fazer(a,"messages","GET",site,contactToken)).json();assert.equal(hist.mensagens.length,2);
  ts.atendimento_bloqueados.push({telefone:recebidas[0].telefone});assert.equal((await fazer(a,"messages","POST",site,contactToken,{texto:"Não enviar"})).status,403);
  assert.equal((await fazer(a,"messages","POST",site,contactToken,{texto:"x".repeat(9500)})).status,400);
  a.ativo=false;assert.equal((await fazer(a,"messages","GET",site,contactToken)).status,404);
});
test("Edição preserva autoria, fila, nota e confirmação do provedor para o mesmo texto",async()=>{
  const user=id(),conv=id(),msg=id(),nota=id();let chamado=0,recusar=false,permitir=true,leitura=false,admin=false;
  const enviado={id:msg,conversa_id:conv,tipo:"text",direcao:"saida",enviado_por:user,status:"sent",texto:"*Ana:* Original",wa_id:"QA-WA",canal:"whatsapp",created_at:new Date().toISOString()};
  const n={id:nota,conversa_id:conv,acao:"nota",autor:user,texto:"Nota original"};
  const ts={atendimento_conversas:[{id:conv,telefone:"551199990000"}],whatsapp_mensagens:[enviado],atendimento_eventos:[n]},db=mockDb(ts);
  class EvolutionErro extends Error {entregaIncerta=false;}
  const api=load("app/api/admin/atendimento/[id]/edicao/route.ts",{"@/lib/atendimento":{atorAtendimento:async()=>({ehArini:true,userId:user,somenteLeitura:leitura}),podeVer:()=>permitir,papelAtendimento:async()=>admin?"administrador":"atendente"},
    "@/lib/meta":{provedorWhatsapp:()=>"evolution"},"@/lib/whatsapp/evolution":{EvolutionErro,evolutionEditarTexto:async(t,mid,novo)=>{chamado++;assert.equal(mid,"QA-WA");assert.equal(novo,"*Ana:* Revisado");if(recusar)throw new EvolutionErro();return "id-confirmado"}},
    "@/lib/atendimento-edicao":ed,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/audit":{logAudit:async()=>{}},
    "@/lib/seguranca/json-limitado":corpo,"@/lib/seguranca/origem":{conferirOrigem:()=>({ok:true})}});
  const editar=(tipo,registro,texto,anterior)=>api.POST(new Request(site,{method:"POST",body:JSON.stringify({tipo,registro,texto,anterior})}),{params:Promise.resolve({id:conv})});
  const enviar=()=>editar("mensagem",msg,"Revisado","*Ana:* Original");
  permitir=false;assert.equal((await enviar()).status,403);permitir=true;leitura=true;assert.equal((await enviar()).status,403);leitura=false;
  enviado.enviado_por=id();assert.equal((await enviar()).status,403);enviado.enviado_por=user;
  enviado.created_at=new Date(Date.now()-16*60000).toISOString();assert.equal((await enviar()).status,403);enviado.created_at=new Date().toISOString();assert.equal(chamado,0);
  assert.equal((await editar("nota",nota,"Outra nota","texto antigo")).status,409);
  assert.equal((await editar("nota",nota,"Nota corrigida","Nota original")).status,200);assert.equal(n.texto,"Nota corrigida");assert.equal(chamado,0);
  recusar=true;assert.equal((await enviar()).status,422);assert.equal(enviado.texto,"*Ana:* Original");assert.equal(enviado.edicao_token,null);
  recusar=false;assert.equal((await enviar()).status,200);assert.equal(enviado.texto,"*Ana:* Revisado");assert.ok(enviado.editada_em);assert.equal(chamado,2);
  assert.equal((await enviar()).status,409);assert.equal(chamado,2);
});
