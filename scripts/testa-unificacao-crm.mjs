import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { caminhosDoCrm } from "../src/lib/crm-redirecionamentos.ts";
import { SETOR_IDS, setoresDe } from "../src/lib/setores.ts";
import { daCarteira, soCaptacoesProprias } from "../src/lib/crm2/acesso-captacao.ts";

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
