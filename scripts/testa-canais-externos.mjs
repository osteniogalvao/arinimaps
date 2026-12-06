import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import {readFileSync} from "node:fs";
import {compileFunction} from "node:vm";
import test from "node:test";
import ts from "typescript";

function modulo(path, dependencias) {
  const texto = readFileSync(new URL("../src/"+path,import.meta.url),"utf8");
  const codigo = ts.transpileModule(texto,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  compileFunction(codigo,["require","exports"])(id=>{assert.ok(Object.hasOwn(dependencias,id),id);return dependencias[id]},exports);
  return exports;
}
const limite = modulo("lib/seguranca/corpo-limitado.ts",{});
test("Três canais assinam e encaminham apenas à caixa cadastrada para cada mensagem", async (t)=>{
  const segredo = n => "token-ficticio-exclusivo-para-canal-"+n;
  const caixas = ["api","sms","email"].map((tipo,i)=>({id:crypto.randomUUID(),nome:"Caixa "+tipo,tipo,setor:"suporte",ativo:true,
    remetente: tipo==="sms"?"+5511999997000":tipo==="email"?"caixa@example.test":null,endpoint_saida:"https://provedor.example.test/"+tipo}));
  for(const c of caixas) {
    const nome="ATENDIMENTO_CANAL_"+c.id.replaceAll("-","").toUpperCase();
    process.env[nome]=JSON.stringify({entrada:segredo(c.tipo),saida:segredo("saida-"+c.tipo)});
    t.after(()=>{delete process.env[nome]});
  }
  const chamadas=[], envios=[], bloqueados=new Set();
  const contatos=caixas.map(c=>({telefone:c.tipo+":"+c.id+":chave",canal:c,destino:c.tipo==="sms"?"+5511988886000":c.tipo==="email"?"pessoa@example.test":"contato-opaco"}));
  const tabelas={atendimento_canais_externos:caixas,atendimento_contatos_externos:contatos,atendimento_conversas:contatos.map(c=>({...c,id:"c1"}))};
  const db={
    from(tabela) {
      let linhas=tabela==="atendimento_bloqueados"?Array.from(bloqueados,telefone=>({telefone})):tabelas[tabela];
      assert.ok(linhas,tabela);
      return {select(){return this},eq(k,v){linhas=linhas.filter(l=>l[k]===v);return this},in(k,v){linhas=linhas.filter(l=>v.includes(l[k]));return this},
        limit:async n=>({data:linhas.slice(0,n)}), single:async()=>({data:linhas[0]}), maybeSingle:async()=>({data:linhas[0]??null})};
    }, rpc:async(fn,a)=>{assert.equal(fn,"fn_entrada_canal_externo");chamadas.push(a);return {data:{conversation_id:"c1"}}},
  };
  const canal=modulo("lib/atendimento-canais-externos.ts",{"server-only":{},"@/lib/atendimento":{crmAutomatico:async id=>assert.equal(id,"c1"),avisarEntradaExterna:async(id,e)=>{assert.equal(id,"c1");assert.match(e,/^[0-9a-f]{64}$/)}},"node:crypto":crypto,"@/lib/supabase/admin":{supabaseAdmin:()=>db},
    "@/lib/seguranca/corpo-limitado":limite,"@/lib/seguranca/webhook-https":{enviarWebhookHttps:async(url,body,headers)=>{envios.push({url,body,headers});return {status:202}}}});
  const req=(c,body,headers={},id=c.id)=>new Request("https://app.example.test/api/webhooks/"+c.tipo+(id?"?canal="+id:""),{method:"POST",body:typeof body==="string"?body:JSON.stringify(body),headers});
  const [api,sms,email]=caixas;
  const mensagem={externalId:"externa-um",contatoId:"contato-opaco",texto:"Teste",callback:"https://remetente.example.test/ignorar"};
  assert.equal((await canal.receberCanalExterno(req(api,mensagem),api.tipo)).status,401);
  assert.equal((await canal.receberCanalExterno(req(api,mensagem,{Authorization:"Bearer "+segredo("sms")}),api.tipo)).status,401);
  assert.equal(chamadas.length,0);
  assert.equal((await canal.receberCanalExterno(req(api,mensagem,{Authorization:"Bearer "+segredo("api")}),api.tipo)).status,200);
  assert.equal(chamadas.at(-1).p_destino,"contato-opaco");
  assert.equal(chamadas.at(-1).p_canal,api.id);
  assert.equal((await canal.receberCanalExterno(req(api,{...mensagem,externalId:""},{Authorization:"Bearer "+segredo("api")}),api.tipo)).status,400);
  const form=new URLSearchParams({From:"+5511988886000",To:sms.remetente,MessageSid:"um",Body:"Mensagem"}).toString();
  const cabecalhos={"Content-Type":"application/x-www-form-urlencoded","X-Arini-Secret":segredo("sms")};
  assert.equal((await canal.receberCanalExterno(req(sms,form,cabecalhos,null),sms.tipo)).status,200);
  assert.equal(chamadas.at(-1).p_destino,"+5511988886000");
  assert.equal((await canal.receberCanalExterno(req(sms,form.replace("999997000","111117000"),cabecalhos),sms.tipo)).status,403);
  const dados={from:"Pessoa <pessoa@example.test>",to:[email.remetente],messageId:"id-email",subject:"Assunto",text:"Seu texto",attachments:[{filename:"aviso.pdf"}]};
  const nomeCofre="ATENDIMENTO_CANAL_"+email.id.replaceAll("-","").toUpperCase();
  const segredoSvix=Buffer.from(segredo("email-svix"));
  process.env[nomeCofre]=JSON.stringify({entrada:"whsec_"+segredoSvix.toString("base64"),saida:segredo("saida-email")});
  const id="evt_email", instante=String(Math.floor(Date.now()/1000)), raw=JSON.stringify(dados);
  const assinatura=crypto.createHmac("sha256",segredoSvix).update([id,instante,raw].join(".")).digest("base64");
  const svix={"svix-id":id,"svix-timestamp":instante,"svix-signature":"v1,"+assinatura};
  assert.equal((await canal.receberCanalExterno(req(email,raw,svix,null),"email")).status,200);
  assert.equal(chamadas.at(-1).p_texto,"Assunto\nSeu texto\naviso.pdf");
  assert.equal((await canal.receberCanalExterno(req(email,raw,{...svix,"svix-timestamp":"0"}),"email")).status,401);
  assert.ok(await canal.canalExternoDisponivel(contatos[0].telefone));
  caixas[0].ativo=false; assert.ok(!await canal.canalExternoDisponivel(contatos[0].telefone)); caixas[0].ativo=true;
  for (const c of contatos) await canal.responderCanalExterno(c.telefone,"Minha resposta");
  const [saidaApi,saidaSms,saidaEmail]=envios;
  assert.equal(saidaApi.url,api.endpoint_saida);
  assert.equal(saidaApi.headers["X-Arini-Signature"],"sha256="+crypto.createHmac("sha256",segredo("saida-api")).update(saidaApi.body).digest("hex"));
  assert.equal(JSON.parse(saidaApi.body).dados.contato_id,contatos[0].destino);
  assert.ok(JSON.parse(saidaApi.body).enviado_em);
  assert.equal(saidaSms.url,sms.endpoint_saida);
  assert.equal(JSON.parse(saidaSms.body).para,contatos[1].destino);
  assert.equal(saidaSms.headers.Authorization,"Bearer "+segredo("saida-sms"));
  assert.equal(saidaEmail.url,"https://api.resend.com/emails");
  assert.deepEqual(JSON.parse(saidaEmail.body).to,[contatos[2].destino]);
  bloqueados.add(contatos[0].telefone);
  await assert.rejects(canal.responderCanalExterno(contatos[0].telefone,"bloqueado"));
  assert.equal(envios.length,3);
});
