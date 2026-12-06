import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { compileFunction } from "node:vm";
import { readFileSync } from "node:fs";
function carregar(path,deps={}) {
  const codigo=ts.transpileModule(readFileSync(new URL("../src/"+path,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const modulo={};
  compileFunction(codigo,["require","exports"])(id=>{if(id==="server-only")return {};assert.ok(Object.hasOwn(deps,id),id);return deps[id]},modulo);
  return modulo;
}
const ponto=carregar("lib/ponto.ts");
test("Relatório de ponto em dois meses considera o dia civil, marcações desconsideradas e abonos",()=>{
  const marca=(id,marcado_em)=>({id,marcado_em,nsr:1,origem:"web"});
  const marcas=[marca("A","2024-02-29T23:00:00-03:00"),marca("B","2024-03-01T02:45:00Z"),marca("C","2024-03-01T10:00:00-03:00"),marca("D","2024-02-29T23:10:00-03:00")];
  const dias=ponto.espelhoPorPeriodo("2024-02-29","2024-03-01",marcas,ponto.JORNADA_PADRAO,new Set(["D"]),new Set(["2024-03-01"]));
  assert.deepEqual(dias.map(d=>[d.data,d.trabalhado,d.previsto,d.incompleto]),[["2024-02-29",45,480,false],["2024-03-01",0,0,true]]);
  assert.ok(ponto.periodoPonto("2024-01-01","2024-12-31"));
  assert.ok(!ponto.periodoPonto("2024-01-01","2025-01-01"));
  assert.ok(!ponto.periodoPonto("2023-02-29","2023-03-01"));
  assert.ok(!ponto.periodoPonto("2024-02-15","2024-02-14"));
  assert.deepEqual(ponto.espelhoPorPeriodo("9999-12-31","9999-12-31",[],ponto.JORNADA_PADRAO,new Set(),new Set()),[]);
});
const temSetor=(a,...s)=>!!a?.ehArini&&s.some(i=>a.setores.includes(i));
const acesso=carregar("lib/registros-servidor.ts",{"@/lib/supabase/admin":{},"@/lib/authz":{temSetor}});
const catalogo=carregar("lib/registros.ts");
const ator=(setor,somenteLeitura=false)=>({ehArini:true,setores:[setor],somenteLeitura});
test("Juridico lê contratos; Administrativo cria despesas, mas não aprova nem transfere",()=>{
  const contrato=catalogo.recursoPorId("contratos-locacao"), despesas=catalogo.recursoPorId("despesas");
  assert.ok(acesso.podeLer(ator("juridico"),contrato)); assert.ok(!acesso.podeEscrever(ator("juridico"),contrato));
  for(const s of ["locacao","administrativo"]) assert.ok(acesso.podeEscrever(ator(s),contrato));
  assert.ok(acesso.podeCriar(ator("administrativo"),despesas)); assert.ok(!acesso.podeEscrever(ator("administrativo"),despesas));
  assert.ok(!acesso.podeCriar(ator("financeiro",true),despesas));
  assert.ok(!acesso.podeEscrever(ator("administrativo"),catalogo.recursoPorId("contas-bancarias")));
  assert.ok(acesso.podeCriar(ator("administrativo"),catalogo.recursoPorId("comissoes-avulsas")));
  assert.ok(!acesso.podeEscrever(ator("administrativo"),catalogo.recursoPorId("comissoes-avulsas")));
});
test("Pausa do rodízio cobre todo o último dia civil e aceita retorno antecipado", async()=>{
  const atualizacoes=[];
  const db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{role:"analista_arini"}})})}),update:d=>({eq:async()=>{atualizacoes.push(d);return {error:null}}})})};
  const {PATCH}=carregar("app/api/admin/rodizio/route.ts",{"next/server":{NextResponse:Response},
    "@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/audit":{logAudit:async()=>{}},
    "@/lib/authz":{ator:async()=>({userId:"operador",ehArini:true,setores:["comercial"]}),temSetor}});
  const mudar=(data)=>PATCH(new Request("https://app.example.test/api/admin/rodizio",{method:"PATCH",body:JSON.stringify({user_id:"fixture",regras:{pausa_ate:data}})}));
  assert.equal((await mudar("2026-02-29")).status,400);
  assert.equal(atualizacoes.length,0);
  assert.equal((await mudar("2028-02-29")).status,200);
  assert.equal(atualizacoes.at(-1).rodizio_pausa_ate,"2028-03-01T02:59:59.999Z");
  assert.equal((await mudar("")).status,200);
  assert.equal(atualizacoes.at(-1).rodizio_pausa_ate,null);
});
