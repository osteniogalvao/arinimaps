import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import {readFileSync} from "node:fs";
import test from "node:test";
import {compileFunction} from "node:vm";
import ts from "typescript";

function modulo(path,deps){
  const raw=readFileSync(new URL("../src/"+path,import.meta.url),"utf8");
  const js=ts.transpileModule(raw,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exp={};compileFunction(js,["require","exports"])(name=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name]},exp);return exp;
}
const limite=modulo("lib/seguranca/corpo-limitado.ts",{});
test("A Diretoria emite a chave uma vez e a rota pública repassa somente o hash e os argumentos documentados",async()=>{
  const caixa=crypto.randomUUID(),pessoa={userId:crypto.randomUUID(),diretoria:false,somenteLeitura:false};let inserido,consulta;
  const db={from(tabela){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:caixa}}),insert:async dados=>{assert.equal(tabela,"atendimento_api_tokens");inserido=dados;return {}}}},
    rpc:async(fn,args)=>{assert.equal(fn,"fn_atendimento_api_caixa");consulta=args;return {data:{conversas:[]}}}};
  const base={"server-only":{},"node:crypto":crypto,"@/lib/seguranca/corpo-limitado":limite,"@/lib/supabase/admin":{supabaseAdmin:()=>db}};
  const token=modulo("lib/atendimento-api-token.ts",base);
  const gestao=modulo("app/api/admin/atendimento/tokens/route.ts",{"@/lib/authz":{ator:async()=>pessoa,temSetor:a=>a.diretoria},"@/lib/atendimento-api-token":token,"@/lib/supabase/admin":base["@/lib/supabase/admin"]});
  const req=()=>new Request("https://example.test/admin",{method:"POST",body:JSON.stringify({caixa,destinatario:"Sistema de teste",dias:10,leitura:true})});
  assert.equal((await gestao.POST(req())).status,403);
  pessoa.diretoria=true;pessoa.somenteLeitura=true;assert.equal((await gestao.POST(req())).status,403);
  pessoa.somenteLeitura=false;
  const r=await gestao.POST(req());assert.equal(r.status,201);assert.equal(r.headers.get("Cache-Control"),"no-store");
  const resultado=await r.json();assert.match(resultado.token,/^aibcaixa_[a-f0-9]{64}$/);
  assert.equal(inserido.token_hash,crypto.createHash("sha256").update(resultado.token).digest("hex"));
  assert.ok(!JSON.stringify(inserido).includes(resultado.token));assert.equal(inserido.escrita,false);
  const endpoint="https://example.test/api/atendimento/v1/conversas";
  assert.equal((await token.usarTokenCaixa(new Request(endpoint),"ler")).status,401);
  const cab={Authorization:"Bearer "+resultado.token};
  assert.equal((await token.usarTokenCaixa(new Request(endpoint+"?id=invalido",{headers:cab}),"ler")).status,400);
  assert.equal((await token.usarTokenCaixa(new Request(endpoint,{headers:cab}),"ler")).status,200);
  assert.deepEqual(consulta,{p_hash:inserido.token_hash,p_operacao:"ler",p_conversa:null,p_status:null,p_apos:null});
});
test("Um alerta crítico só marca a própria notificação quando o provedor aceita o envio",async()=>{
  const registros=new Map(),envios=[],marcados=[];let aceita=false;
  const db={rpc:async(fn,p)=>{if(fn==="fn_atendimento_recebe_aviso")return {data:false};
    assert.equal(fn,"fn_notificar");if(!registros.has(p.p_chave))registros.set(p.p_chave,{id:crypto.randomUUID(),email_em:null});return{}},
    from:()=>{let chave,id;
      return {select(){return this},update(){return this},eq(k,v){if(k==="chave")chave=v;if(k==="id")id=v;return this},maybeSingle:async()=>({data:registros.get(chave)}),
        async is(){const r=Array.from(registros.values()).find(v=>v.id===id);assert.ok(r);r.email_em="confirmado";marcados.push(id);return{}}}}
  };
  const {notificar}=modulo("lib/notificacoes.ts",{"server-only":{},"node:crypto":crypto,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/compartilhar":{urlDoSite:()=>"https://example.test"},"@/lib/notify":{emailDoProfile:async()=>"teste@example.test",sendEmail:async(_d,_t,_c,id)=>{envios.push(id);return aceita}}});
  const n=(k,link="/conta")=>notificar("titular","critico","Mesmo título","Texto",link,k);
  await n("primeira");assert.deepEqual(marcados,[]);
  aceita=true;await n("primeira");await n("primeira");await n("segunda");
  assert.equal(envios.length,3);assert.equal(envios[0],envios[1]);assert.notEqual(envios[1],envios[2]);assert.equal(marcados.length,2);
  await n("negada","/admin/atendimento?conversa="+crypto.randomUUID());assert.equal(envios.length,3);assert.ok(!registros.has("negada"));
});
