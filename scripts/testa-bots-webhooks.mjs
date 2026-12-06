import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

function fixture() {
  const tabelas={}, chamadas=[];
  const db={rpc:async()=>({data:tabelas.atendimento_entregas_externas.filter(x=>x.estado==="reservada").map(x=>({...x})),error:null}),
    from(tabela){
      const filtros=[]; let mudanca;
      const achados=()=>(tabelas[tabela]??[]).filter(linha=>filtros.every(([k,v])=>linha[k]===v));
      const obter=unico=>{const linhas=achados();if(mudanca)for(const linha of linhas)Object.assign(linha,mudanca);return {data:structuredClone(unico?(linhas[0]??null):linhas),error:null}};
      const q={select:()=>q,eq:(k,v)=>{filtros.push([k,v]);return q;},order:()=>q,limit:()=>q,update:v=>{mudanca=v;return q;},
        maybeSingle:async()=>obter(true),single:async()=>obter(true),then:(a,b)=>Promise.resolve(obter(false)).then(a,b)};return q;
    }};
  const deps={"server-only":{},"node:crypto":crypto,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/meta-mensagens":{canalDoContato:()=>"whatsapp"},
    "@/lib/atendimento-anexos-legado":{textoSemEnderecoDoAnexo:v=>v},"@/lib/seguranca/cripto":{decifrar:()=> "chave-do-teste"},"@/lib/seguranca/json-limitado":{jsonLimitado:r=>r.json()},
    "@/lib/whatsapp/midia-saida":{},"@/lib/seguranca/webhook-https":{enviarWebhookHttps:async(url,corpo,headers)=>{chamadas.push({url,corpo,headers});return {status:url.includes("falha")?503:200};}},
    "@/lib/seguranca/limite":{limitar:async()=>({permitido:true}),ipDoPedido:()=>"fixture"}};
  const source=readFileSync(new URL("../src/lib/atendimento-integracoes-externas.ts",import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const api={};compileFunction(js,["require","exports"])(nome=>{assert.ok(Object.hasOwn(deps,nome),nome);return deps[nome];},api);
  return {api,tabelas,chamadas};
}
test("Cada entrega privada reconfere a caixa, assina o corpo, descarta as revogadas e limita novas tentativas",async()=>{
  const {api,tabelas:t,chamadas}=fixture();
  const caixa=crypto.randomUUID(), outra=crypto.randomUUID(),conv=crypto.randomUUID(), m=crypto.randomUUID();
  t.atendimento_conversas=[{id:conv,telefone:"fixture",fila_caixa_id:caixa,status:"aberta",canal:"whatsapp"}];
  t.whatsapp_mensagens=[{id:m,conversa_id:conv,direcao:"entrada",status:"recebida",texto:"Mensagem sintética"}];
  t.atendimento_integracoes_externas=[];t.atendimento_entregas_externas=[];
  for(const [url,ativa,grupo,tentativas] of [["https://ok.invalid",true,caixa,1],["https://off.invalid",false,caixa,1],
    ["https://outro.invalid",true,outra,1],["https://falha.invalid",true,caixa,2],["https://falha.invalid",true,caixa,3]]) {
    const id=crypto.randomUUID();t.atendimento_integracoes_externas.push({id,tipo:"webhook",eventos:["mensagem_criada"],url,ativa,caixa_id:grupo,segredo_cifrado:"sintetico",ligada_em:"2025-12-05T22:00:00-03:00"});
    t.atendimento_entregas_externas.push({id:crypto.randomUUID(),reserva:crypto.randomUUID(),estado:"reservada",destino_id:id,criado_em:"2025-12-06T02:15:02Z",conversa_id:conv,mensagem_id:m,evento:"mensagem_criada",tentativas});
  }
  assert.deepEqual(await api.entregarEventosExternos(),{entregues:1,descartadas:2,repetir:1,falhas:1});
  assert.deepEqual(t.atendimento_entregas_externas.map(e=>e.estado),["entregue","descartada","descartada","pendente","falha"]);
  assert.ok(t.atendimento_entregas_externas.every(e=>e.reserva===null));
  const [primeiro]=chamadas;assert.equal(chamadas.length,3);
  assert.equal(primeiro.headers["X-Arini-Signature"],"sha256="+crypto.createHmac("sha256","chave-do-teste").update(primeiro.corpo).digest("hex"));
  assert.equal(JSON.parse(primeiro.corpo).dados.mensagem.texto,"Mensagem sintética");
});
test("Consulta do bot respeita token ativo, conversa e conteúdo apagado",async()=>{
  const {api,tabelas:t}=fixture(),caixa=crypto.randomUUID(),id=crypto.randomUUID(),token=crypto.randomBytes(32).toString("hex");
  const bot={id:crypto.randomUUID(),caixa_id:caixa,tipo:"bot",ativa:true,token_hash:api.hashTokenBot(token)};
  t.atendimento_integracoes_externas=[bot];const conversa={id,fila_caixa_id:caixa,telefone:"fixture",canal:"whatsapp",status:"aberta"};
  t.atendimento_conversas=[conversa];t.atendimento_historico_mensagens=[
    {id:crypto.randomUUID(),conversa_id:id,direcao:"entrada",texto:"apagado",status:"apagada"},
    {id:crypto.randomUUID(),conversa_id:id,direcao:"saida",tipo:"audio",status:"read",origem_dispositivo:true}];
  const chamar=tok=>api.requisicaoBot(new Request("https://example.invalid/api/bot/v1/conversas/"+id,{headers:{Authorization:"Bearer "+tok}}),"consultar",id);
  assert.equal((await chamar(crypto.randomBytes(32).toString("hex"))).status,401);
  const res=await chamar(token);assert.equal(res.status,200);const {mensagens}=await res.json();
  assert.equal(mensagens.find(m=>m.direcao==="in").texto,null);
  assert.equal(mensagens.find(m=>m.tipo==="audio").origem,"dispositivo");
  conversa.fila_caixa_id=crypto.randomUUID();assert.equal((await chamar(token)).status,404);
  conversa.fila_caixa_id=caixa;conversa.responsavel=crypto.randomUUID();assert.equal((await chamar(token)).status,404);
  bot.ativa=false;assert.equal((await chamar(token)).status,401);
});
