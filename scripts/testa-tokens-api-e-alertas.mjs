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
  const db={from(tabela){return {select(){return this},eq(){return this},is(){return this},gt(){return this},maybeSingle:async()=>({data:{id:caixa}}),insert:async dados=>{assert.equal(tabela,"atendimento_api_tokens");inserido=dados;return {}}}},
    rpc:async(fn,args)=>{assert.equal(fn,"fn_atendimento_api_caixa");consulta=args;return {data:{conversas:[]}}}};
  const base={"server-only":{},"node:crypto":crypto,"@/lib/seguranca/corpo-limitado":limite,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/seguranca/limite":{limitar:async()=>({permitido:true})}};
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
test("A API da Caixa limita o IP antes da autenticação e compartilha a cota da credencial válida entre endereços e operações", async () => {
  const primeiro = "aibcaixa_" + "1".repeat(64), segundo = "aibcaixa_" + "2".repeat(64);
  const digest = (token) => crypto.createHash("sha256").update(token).digest("hex");
  const credenciais = new Map([[digest(primeiro), crypto.randomUUID()], [digest(segundo), crypto.randomUUID()]]);
  const contadores = new Map(), operacoes = [];
  let consultas = 0;
  const db = {
    from(tabela) {
      assert.equal(tabela, "atendimento_api_tokens");
      consultas++;
      const filtros = {};
      const consulta = {
        select: (campos) => { assert.match(campos, /atendimento_filas!inner/); return consulta; },
        eq: (k, v) => { filtros[k] = v; return consulta; },
        is: (k, v) => { filtros[k] = v; return consulta; },
        gt: (k, v) => { filtros[k] = v; return consulta; },
        maybeSingle: async () => {
          assert.equal(filtros.revogado_em, null);
          assert.ok(Date.parse(filtros.expira_em) > 0);
          assert.equal(filtros["caixa.ativo"], true);
          assert.equal(filtros["caixa.tipo"], "caixa");
          const id = credenciais.get(filtros.token_hash);
          return { data: id ? { id } : null };
        },
      };
      return consulta;
    },
    async rpc(funcao, p) {
      if (funcao === "fn_rate_limit") {
        assert.match(p.p_chave, /^caixa-api:(?:ip:192\.0\.2\.\d+|credencial:[a-f0-9-]{36})$/);
        assert.equal(p.p_janela_s, 60);
        assert.equal(p.p_max, p.p_chave.includes(":ip:") ? 180 : 60);
        const total = 1 + (contadores.get(p.p_chave) || 0);
        contadores.set(p.p_chave, total);
        return { data: { permitido: total <= p.p_max, restante: Math.max(0, p.p_max - total), libera_em: new Date(Date.now() + 20_000) } };
      }
      assert.equal(funcao, "fn_atendimento_api_caixa");
      operacoes.push(p);
      return { data: p.p_operacao === "ler" ? { conversas: [], proximo: null } : { id: p.p_conversa, status: p.p_status, alterada: true } };
    },
  };
  const admin = { supabaseAdmin: () => db };
  const cotas = modulo("lib/seguranca/limite.ts", { "server-only": {}, "next/server": { NextResponse: Response }, "@/lib/supabase/admin": admin });
  const token = modulo("lib/atendimento-api-token.ts", { "server-only": {}, "node:crypto": crypto,
    "@/lib/seguranca/corpo-limitado": limite, "@/lib/supabase/admin": admin, "@/lib/seguranca/limite": cotas });
  const rota = modulo("app/api/atendimento/v1/conversas/route.ts", { "@/lib/atendimento-api-token": token, "@/lib/seguranca/limite": cotas });
  const id = crypto.randomUUID();
  function chamar(metodo, ip, chave) {
    const headers = { "x-real-ip": "192.0.2." + ip };
    if (chave) headers.authorization = "Bearer " + chave;
    const body = metodo === "PATCH" ? JSON.stringify({ id, status: "pendente" }) : undefined;
    return rota[metodo](new Request("https://example.test/api/atendimento/v1/conversas", { method: metodo, headers, body }));
  }
  async function excedido(resposta) {
    assert.equal(resposta.status, 429);
    assert.ok(Number(resposta.headers.get("Retry-After")) > 0);
    assert.equal((await resposta.json()).codigo, "limite_excedido");
  }
  for (let i = 0; i < 180; i++) assert.equal((await chamar("GET", 1)).status, 401);
  await excedido(await chamar("PATCH", 1, primeiro));
  assert.equal(consultas, 0);
  assert.equal((await chamar("GET", 2, "aibcaixa_" + "0".repeat(64))).status, 401);
  assert.equal([...contadores.keys()].filter(k => k.includes(":credencial:")).length, 0);
  for (let i = 0; i < 59; i++) assert.equal((await chamar("GET", 2, primeiro)).status, 200);
  assert.deepEqual(await (await chamar("GET", 3, primeiro)).json(), { conversas: [], proximo: null });
  await excedido(await chamar("PATCH", 4, primeiro));
  assert.equal(operacoes.length, 60);
  assert.deepEqual(await (await chamar("PATCH", 4, segundo)).json(), { id, status: "pendente", alterada: true });
  assert.equal(operacoes.length, 61);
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
