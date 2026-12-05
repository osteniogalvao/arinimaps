import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

const arquivo = new URL("../src/app/api/saude/route.ts", import.meta.url);
const codigo = ts.transpileModule(readFileSync(arquivo, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function preparar(fontes) {
  const banco = {
    from(tabela) {
      switch (tabela) {
        case "fontes_externas": return { select: () => ({ eq: () => ({ data: fontes }) }) };
        case "settings": return { select: () => ({ limit: () => ({}) }) };
        case "jobs": return { select: () => ({ eq: () => ({ lt: () => ({ count: 0 }) }) }) };
        default: throw new Error("Tabela inesperada: " + tabela);
      }
    },
    storage: { from: () => ({ list: () => ({}) }) },
    rpc: () => ({}),
  };
  const dependencias = {
    "next/server": { NextResponse: Response },
    "@/lib/supabase/admin": { supabaseAdmin: () => banco },
    "@/lib/ia/config": { iaConfigurada: () => false },
  };
  const rota = {};
  const token = "operacao-sintetica";
  compileFunction(codigo, ["exports", "require", "process"])(
    rota, nome => dependencias[nome], { env: { SAUDE_TOKEN: token } },
  );
  return (detalhada = false) => rota.GET(new Request("https://arini.test/api/saude", {
    headers: detalhada ? { "x-saude-token": token } : {},
  }));
}

const semSonda = { nome: "Fonte sem sonda", situacao: "sem_verificacao", sonda_url: null };

test("fonte instável aciona o monitor sem derrubar a saúde pública", async () => {
  const consultar = preparar([{ nome: "Fonte piloto", situacao: "instavel" }, semSonda]);
  const publica = await consultar();
  assert.equal(publica.status, 200);
  assert.deepEqual(await publica.json(), { ok: true });

  const { componentes } = await (await consultar(true)).json();
  assert.equal(componentes.fontes.ok, false);
  assert.match(componentes.fontes.detalhe, /Instáveis \(1\): Fonte piloto/);
  assert.match(componentes.fontes.detalhe, /Sem verificação/);
});

test("fonte sem verificação aparece no diagnóstico sem disparar alerta de instabilidade", async () => {
  const consultar = preparar([semSonda]);
  const { componentes } = await (await consultar(true)).json();
  assert.equal(componentes.fontes.ok, true);
  assert.match(componentes.fontes.detalhe, /Fonte sem sonda \(sem sonda\)/);
});
