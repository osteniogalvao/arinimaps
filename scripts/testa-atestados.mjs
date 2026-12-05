import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileFunction } from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsx from "react/jsx-runtime";
import pg from "pg";
import ts from "typescript";

const src = caminho => readFileSync(new URL(caminho, import.meta.url), "utf8");
function carregar(caminho, deps) {
  const codigo = ts.transpileModule(src(caminho), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const modulo = {};
  compileFunction(codigo, ["exports", "require"])(modulo, id => {
    assert.ok(Object.hasOwn(deps, id), "Dependência inesperada: " + id);
    return deps[id];
  });
  return modulo;
}

const titular = { userId: randomUUID(), setores: [] };
const gestor = { userId: randomUUID(), setores: ["comercial"], ehArini: true };
const diretoria = { userId: randomUUID(), setores: ["diretoria"], ehArini: true };
const path = `atestados/${titular.userId}/arquivo.pdf`;
const ajuste = { id: randomUUID(), user_id: titular.userId, tipo: "atestado", status: "aprovado",
  data: "2026-12-04", data_fim: "2026-12-06", anexo_path: path, anexo_nome: "nome-privado.pdf", motivo: "observação privada" };

test("a autorização anterior à assinatura do link admite titular e Diretoria", async () => {
  const banco = { from: tabela => {
    assert.equal(tabela, "ponto_ajustes");
    return { select: () => ({ eq: () => ({ maybeSingle: () => ({ data: ajuste }) }) }) };
  } };
  const { resolverArquivo } = carregar("../src/lib/seguranca/documentos.ts", {
    "server-only": {}, "@/lib/supabase/admin": { supabaseAdmin: () => banco },
    "@/lib/authz": { temSetor: (a, setor) => a.ehArini && a.setores.includes(setor) },
    "./limite": {}, "@/lib/cofre": {}, "@/lib/imovel/verificacao": {},
  });
  for (const [ator, esperado] of [[titular, true], [diretoria, true], [gestor, false]]) {
    assert.equal((await resolverArquivo(ator, path)).permitido, esperado);
  }
});

test("gestor vê período e situação da ausência sem receber motivo nem link do documento", async () => {
  const pessoa = { user_id: titular.userId, nome: "Funcionário de teste", setores: ["comercial"] };
  for (const [ator, podeAbrir] of [[gestor, false], [diretoria, true]]) {
    let campos;
    const banco = { from: tabela => ({ select: colunas => {
      if (tabela === "profiles") return {
        eq: () => ({ maybeSingle: () => ({ data: { setores_gestor: ["comercial"] } }) }),
        in: () => ({ eq: () => ({ data: [pessoa] }) }),
      };
      assert.equal(tabela, "ponto_ajustes");
      campos = colunas.split(",");
      return { in: () => ({ gte: () => ({ order: () => ({ limit: () => ({ data: [ajuste] }) }) }) }) };
    } }) };
    const conteudo = ({ children }) => children;
    const { default: Ausencias } = carregar("../src/app/admin/ponto/ausencias/page.tsx", {
      "react/jsx-runtime": jsx, "next/navigation": {}, "@/lib/supabase/admin": { supabaseAdmin: () => banco },
      "@/lib/setores-servidor": { exigirEquipe: async () => ator }, "@/lib/seguranca/link-arquivo": { urlArquivo: p => "/api/arquivos/" + p },
      "@/lib/setores": { setorPorId: () => ({ nome: "Comercial" }) },
      "@/components/ui/Pagina": { CabecalhoPagina: () => null, Etiqueta: conteudo }, "@/components/admin/Painel": { Secao: conteudo },
      "@/components/admin/estilos": {},
    });
    const html = renderToStaticMarkup(await Ausencias());
    assert.match(html, /Funcionário de teste/);
    assert.match(html, /04\/12\/2026/);
    assert.match(html, /aprovado/);
    assert.equal(html.includes(path), podeAbrir);
    assert.equal(html.includes(ajuste.motivo), podeAbrir);
    assert.equal(campos.includes("anexo_path"), podeAbrir);
    assert.equal(campos.includes("motivo"), podeAbrir);
  }
});

const origem = process.env.ARINI_TESTE_CARTEIRA_DB;
const local = origem && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origem).hostname);
test("RLS preserva os eventos antigos com detalhes médicos para a Diretoria", { skip: !local }, async () => {
  const host = new pg.Client({ connectionString: origem });
  await host.connect();
  const nome = "atestado_qa_" + randomUUID().replaceAll("-", "");
  const url = new URL(origem);
  url.pathname = "/" + nome;
  const db = new pg.Client({ connectionString: url.href });
  try {
    await host.query("create database " + nome);
    await db.connect();
    await db.query("begin");
    // Um leitor ordinário já possui a permissão original do setor Segurança.
    const leitor = nome + "_leitor";
    await db.query("create role " + leitor);
    await db.query(`create function public.fn_tem_setor(text) returns boolean language sql as
      $$ select $1 = current_setting('qa.setor') $$;
      create table public.audit_log(id int, entidade text, dados_antes jsonb);
      alter table public.audit_log enable row level security;
      create policy auditoria on public.audit_log for select using (true);
      insert into public.audit_log values
        (1, 'ponto_ajustes', '{"tipo":"atestado","motivo":"privado"}'),
        (2, 'ponto_ajustes', '{"tipo":"atestado","status":"pendente"}'),
        (3, 'outros', null);
      grant select on public.audit_log to ${leitor}`);
    await db.query(src("../supabase/migrations/0192_sigilo_atestados_auditoria.sql"));
    await db.query("set local role " + leitor);
    for (const [setor, ids] of [["seguranca", [2, 3]], ["diretoria", [1, 2, 3]]]) {
      await db.query("select set_config('qa.setor',$1,true)", [setor]);
      const { rows } = await db.query("select id from public.audit_log order by id");
      assert.deepEqual(rows.map(row => row.id), ids);
    }
  } finally {
    await db.end();
    await host.query("drop database if exists " + nome);
    await host.end();
  }
});
