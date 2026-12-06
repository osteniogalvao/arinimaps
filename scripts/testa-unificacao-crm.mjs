import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { caminhosDoCrm, caminhosDoAtendimentoAnterior } from "../src/lib/crm-redirecionamentos.ts";
import { SETOR_IDS, setoresDe } from "../src/lib/setores.ts";
import { daCarteira, soCaptacoesProprias, SETORES_CATALOGO, editaPeloCatalogo } from "../src/lib/crm2/acesso-captacao.ts";

function carregar(arquivo, dependencias) {
  const fonte = readFileSync(new URL("../src/" + arquivo, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(fonte, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((nome) => {
    assert.ok(Object.hasOwn(dependencias, nome), nome);
    return dependencias[nome];
  }, exports);
  return exports;
}

function bancoDeTeste(tabelas, consultas, email = "") {
  return {
    auth: { admin: { getUserById: async () => ({ data: { user: { email } }, error: null }) } },
    from(tabela) {
      assert.ok(Object.hasOwn(tabelas, tabela), tabela);
      let linhas = tabelas[tabela];
      let limite = Infinity;
      const passos = [];
      consultas.push({ tabela, passos });
      const q = {
        select: (...args) => { passos.push(["select", ...args]); return q; },
        eq: (k, v) => { linhas = linhas.filter((l) => l[k] === v); return q; },
        neq: (k, v) => { linhas = linhas.filter((l) => l[k] !== v); return q; },
        is: (k, v) => { linhas = linhas.filter((l) => (l[k] ?? null) === v); return q; },
        in: (k, opcoes) => { linhas = linhas.filter((l) => opcoes.includes(l[k])); return q; },
        lt: (k, limite) => { linhas = linhas.filter((l) => l[k] != null && l[k] < limite); return q; },
        gt: (k, minimo) => { linhas = linhas.filter((l) => l[k] > minimo); return q; },
        gte: (k, limite) => { linhas = linhas.filter((l) => l[k] != null && l[k] >= limite); return q; },
        or: (termo) => { passos.push(["or", termo]); return q; },
        ilike: (campo, termo) => { passos.push(["ilike", campo, termo]); return q; },
        order: () => q, limit: (n) => { limite = n; return q; }, range: () => q,
        maybeSingle: async () => ({ data: linhas[0] ?? null, error: null }),
        then: (resolve, reject) => Promise.resolve({ data: linhas.slice(0, limite), count: linhas.length, error: null }).then(resolve, reject),
      };
      return q;
    },
  };
}

test("A prévia da Mesa aplica o escopo da Caixa, omite conversas impedidas e abre o UUID brasileiro", async () => {
  const consultas = [];
  let ator = null;
  const conversa = { id: "permitida", setor: "recepcao", status: "aberta", adiada: false, ultimo_texto: "prévia" };
  const db = bancoDeTeste({ atendimento_fila_operacional: [conversa, { ...conversa, id: "outra-equipe" }, { ...conversa, id: "adiada", adiada: true }] }, consultas);
  const { conversasNaMesa } = carregar("lib/atendimento-mesa.ts", {
    "server-only": {}, "@/lib/supabase/admin": { supabaseAdmin: () => db },
    "@/lib/atendimento": { atorAtendimento: async () => ator, papelAtendimento: () => "recepcao", filtroVisivel: () => "escopo-da-caixa", podeVer: (_a, _p, c) => c.id !== "outra-equipe" },
    "@/lib/atendimento-anexos-legado": { textoSemEnderecoDoAnexo: (texto) => texto },
  });
  assert.equal(await conversasNaMesa("recepcao"), null);
  assert.equal(consultas.length, 0);
  ator = { ehArini: true };
  assert.deepEqual((await conversasNaMesa("recepcao")).data.map((c) => c.id), ["permitida"]);
  assert.ok(consultas[0].passos.some(([op, valor]) => op === "or" && valor === "escopo-da-caixa"));
  assert.ok(readFileSync("src/components/admin/MesaSetor.tsx", "utf8").includes("&conversa=${c.id}"));
});

test("Catálogo busca a cidade oficial e a região arquivada sem transformar pontuação em filtros", async () => {
  const consultas = [];
  const db = bancoDeTeste({ properties: [] }, consultas);
  const { listarImoveis } = carregar("lib/crm2/imoveis.ts", { "server-only": {}, "@/lib/supabase/admin": { supabaseAdmin: () => db }, "./tipos": {} });
  await listarImoveis({ q: "São José,()" });
  const passos = consultas[0].passos;
  assert.ok(passos.some(([op, coluna, termo]) => op === "ilike" && coluna === "cidade_buscada.nome" && termo === "%São José%"));
  const filtro = passos.find(([op]) => op === "or")[1];
  assert.ok(filtro.includes("caracteristicas->>cidade.ilike.%São José%") && filtro.includes("cidade_buscada.not.is.null"));
});

test("Vencidas da empresa inclui despesas em aberto de meses anteriores e mantém filtros das faturas por papel", async () => {
  let setor = "administrativo";
  const db = bancoDeTeste({
    lancamentos_contabeis: [],
    despesas: [
      { codigo: "VELHA", descricao: "Aberta em novembro", vencimento: "2026-11-30", status: "aprovada", valor: 9 },
      { codigo: "PAGA", descricao: "Despesa quitada", vencimento: "2026-11-15", status: "paga", valor: 3 },
      { codigo: "HOJE", descricao: "Vence hoje", vencimento: "2026-12-05", status: "pendente", valor: 7 },
    ],
  }, []);
  const pagina = carregar("app/admin/financeiro/empresarial/page.tsx", {
    "react/jsx-runtime": jsx, "next/link": { default: (props) => jsx.jsx("a", props) }, "@/lib/supabase/admin": { supabaseAdmin: () => db },
    "@/components/ui/Pagina": { CabecalhoPagina: () => null }, "@/components/admin/estilos": {},
    "@/lib/supabase/lotes": { lerEmLotes: async (ler) => ler(0, 999) }, "@/lib/format": { formatBRLFinanceiro: String },
    "@/lib/setores-servidor": { exigirSetor: async (...validos) => { assert.ok(validos.includes(setor)); return { setores: [setor] }; } },
    "@/lib/ponto": { diaSP: () => "2026-12-05" },
  }).default;
  const abrir = async (filtro) => renderToStaticMarkup(await pagina({ searchParams: Promise.resolve({ mes: "2026-12", despesas: filtro }) }));
  const vencidas = await abrir("vencidas");
  assert.match(vencidas, /VELHA/);
  assert.doesNotMatch(vencidas, /PAGA|HOJE|Faturas e recebimentos/);
  const doMes = await abrir("mes");
  assert.match(doMes, /HOJE/);
  assert.doesNotMatch(doMes, /VELHA/);
  setor = "financeiro";
  assert.match(await abrir("vencidas"), /Faturas e recebimentos/);
});

test("Ficha de colaborador respeita o setor, exclui contas externas e mantém o histórico separado por UUID", async () => {
  const id = "00000000-0000-4000-a000-000000000001";
  const externo = "00000000-0000-4000-a000-000000000002";
  const antigo = "00000000-0000-4000-a000-000000000003";
  const data = "2026-12-01T14:00:00Z";
  let setor = "administrativo";
  const consultas = [];
  const db = bancoDeTeste({
    profiles: [{ user_id: id, role: "analista_arini", nome: "Pessoa de teste", setores: ["administrativo"], ativo: true, created_at: data }, { user_id: externo, role: "comprador", nome: "Externo" }],
    atendimento_permissoes: [], properties: [], oportunidades_oficiais: [{ id: "teste", codigo: "LE-TESTE", etapa: "novo", responsavel_user_id: id, created_at: data }], partners: [], audit_log: [],
    ponto_antigo_pessoas: [], crm_antigo_registros: [], crm_auditoria_negocios: [{ classe: "imobiliaria", autor_origem: antigo, origem_id: "hist", acao: "Edição histórica", ocorrido_em: data }],
  }, consultas, "teste@example.invalid");
  const pagina = carregar("app/admin/usuarios/[id]/page.tsx", {
    "react/jsx-runtime": jsx, "next/link": { default: (props) => jsx.jsx("a", props) }, "next/navigation": { notFound: () => { throw Error("404"); } },
    "@/components/ui/Pagina": { CabecalhoPagina: ({ titulo }) => jsx.jsx("h1", { children: titulo }) },
    "@/lib/format": {}, "@/lib/perfis": { PAPEIS_EQUIPE: ["analista_arini", "admin_central"] }, "@/lib/setores": { setorPorId: () => null },
    "@/lib/setores-servidor": { exigirSetor: async (...permitidos) => { if (!permitidos.includes(setor)) throw Error("403"); return { setores: [setor] }; } },
    "@/lib/supabase/admin": { supabaseAdmin: () => db },
  }).default;
  const abrir = async (uuid) => renderToStaticMarkup(await pagina({ params: Promise.resolve({ id: uuid }) }));
  assert.match(await abrir(id), /LE-TESTE/);
  assert.doesNotMatch(await abrir(id), /Edição histórica/);
  assert.match(await abrir(antigo), /Edição histórica/);
  assert.doesNotMatch(await abrir(antigo), /teste@example|LE-TESTE/);
  await assert.rejects(abrir(externo), /404/);
  setor = "recepcao";
  const anterior = consultas.length;
  await assert.rejects(abrir(id), /403/);
  assert.equal(consultas.length, anterior);
});

test("Catálogo da Captação e Recepção mostra dados de balcão e o painel encaminha aos módulos internos",()=>{
  for(const setor of ["captacao","recepcao"]){
    assert.ok(SETORES_CATALOGO.includes(setor));
    assert.equal(editaPeloCatalogo({setores:[setor],somenteLeitura:false,is_admin_central:false}),false);
  }
  assert.equal(editaPeloCatalogo({setores:["administrativo"],somenteLeitura:false,is_admin_central:false}),true);
  assert.equal(editaPeloCatalogo({setores:["operacoes"],somenteLeitura:true,is_admin_central:false}),false);
  const paginas=readFileSync("src/app/admin/painel-crm/page.tsx","utf8");
  for(const destino of ["/admin/captacao/novo","/admin/leads/quadro","/admin/aprovacoes/imoveis","/admin/financeiro/empresarial","/admin/consulta-imoveis/catalogo"]){
    assert.ok(paginas.includes('href: "'+destino+'"'),destino);
    assert.ok(existsSync("src/app"+destino+"/page.tsx"),destino);
  }
});

test("os 50 favoritos do painel anterior abrem destinos reais, com os mesmos parâmetros", () => {
  assert.equal(caminhosDoCrm.length, 50);
  assert.equal(new Set(caminhosDoCrm.map(([origem]) => origem)).size, 50);
  const parametros = (rota) => [...rota.matchAll(/:(\w+)/g)].map((m) => m[1]).sort();
  for (const [origem, destino] of caminhosDoCrm) {
    assert.deepEqual(parametros(origem), parametros(destino));
    assert.ok(destino.startsWith("/admin/"));
    assert.ok(existsSync("src/app" + destino.replace(/:(\w+)/g, "[$1]") + "/page.tsx"), destino);
  }
  const indice = (origem) => caminhosDoCrm.findIndex(([s]) => s === origem);
  assert.ok(indice("/crm2/leads/novo") < indice("/crm2/leads/:id"));
  assert.ok(indice("/crm2/juridico/assinaturas") < indice("/crm2/juridico/:id"));
});
test("Captação acessa seus imóveis e as quatro funções da imobiliária podem ser delegadas sem dar Diretoria", () => {
  assert.equal(SETOR_IDS.length, 14);
  const novos = ["captacao", "administrativo", "recepcao", "locacao"];
  const setores = setoresDe("analista_arini", [...novos, "diretoria"]);
  assert.deepEqual(new Set(setores), new Set(novos));
  assert.deepEqual(setoresDe("admin_central", []), SETOR_IDS);
  assert.equal(soCaptacoesProprias(["captacao"]), true);
  assert.equal(soCaptacoesProprias(["captacao", "administrativo"]), false);
  assert.equal(daCarteira("eu", { created_by: "terceiro", captador_user_id: "eu" }), true);
  assert.equal(daCarteira("eu", { created_by: "eu", captador_user_id: null }), true);
  assert.equal(daCarteira("eu", { created_by: null, captador_user_id: "terceiro" }), false);
  const sql = readFileSync("supabase/migrations/0197_setores_imobiliarios_na_matriz.sql", "utf8");
  const lista = sql
    .match(/select array\[([^\]]+)\]::text\[\]/)[1]
    .match(/'[^']+'/g)
    .map((s) => s.slice(1, -1));
  assert.deepEqual(new Set(lista), new Set(SETOR_IDS));
});

test("Os 39 endereços da Caixa antiga chegam às telas nativas", () => {
  assert.equal(caminhosDoAtendimentoAnterior.length,39);
  assert.equal(new Set(caminhosDoAtendimentoAnterior.map(([origem])=>origem)).size,39);
  for (const [origem,destino] of caminhosDoAtendimentoAnterior) {
    assert.ok(origem.startsWith("/atendimento"));
    const alvo=destino.split(/[?#]/)[0];
    assert.ok(existsSync("src/app"+alvo+"/page.tsx") || existsSync("src/app/(public)"+alvo+"/page.tsx"),destino);
  }
});
