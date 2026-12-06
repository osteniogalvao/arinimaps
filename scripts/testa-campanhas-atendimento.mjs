// Regras das campanhas do atendimento (0182): público, horário de envio, {nome} e saída.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ETIQUETA_SEM_CAMPANHAS, PEDE_PARAR_CAMPANHAS, horarioDeDisparo, limparPublicoDisparo, limparPublicoSite, noPublico, personalizar,
} from "../src/lib/atendimento-campanhas.ts";

const agora = Date.parse("2026-11-30T15:00:00Z");
const contato = (x = {}) => ({ telefone: "5534999990000", setor: "comercial", perfil_tipo: "proprietario", etiquetas: ["rural"], ultima_entrada_em: "2026-11-20T10:00:00Z", ...x });
const tudo = limparPublicoDisparo({ dias: 0 }, ["comercial", "juridico"]);

test("só WhatsApp de quem já escreveu, e nunca quem pediu para sair", () => {
  assert.equal(noPublico(contato(), tudo, agora), true);
  assert.equal(noPublico(contato({ telefone: "ig:123" }), tudo, agora), false);
  assert.equal(noPublico(contato({ telefone: "site:abc" }), tudo, agora), false);
  assert.equal(noPublico(contato({ ultima_entrada_em: null }), tudo, agora), false);
  assert.equal(noPublico(contato({ etiquetas: ["rural", ETIQUETA_SEM_CAMPANHAS] }), tudo, agora), false);
  assert.equal(noPublico(contato(), tudo, agora, new Set([contato().telefone])), false);
  const abertas = limparPublicoDisparo({ dias: 0, somente_abertas: true }, []);
  for (const status of ["aberta","pendente"]) assert.equal(noPublico(contato({status}), abertas, agora), true);
  assert.equal(noPublico(contato({status:"resolvida"}), abertas, agora), false);
  assert.equal(noPublico(contato({status:"resolvida"}), tudo, agora), true);
});

test("filtros de setor, perfil, etiqueta e dias", () => {
  const p = limparPublicoDisparo({ setores: ["comercial", "invasor"], perfis: ["proprietario"], etiquetas: ["#Rural"], sem_etiquetas: ["crm-antigo"], dias: 30 }, ["comercial"]);
  assert.deepEqual(p.setores, ["comercial"]);
  assert.equal(noPublico(contato(), { ...p, etiquetas: ["rural"] }, agora), true);
  assert.equal(noPublico(contato({ setor: null }), { ...p, etiquetas: ["rural"] }, agora), false);
  assert.equal(noPublico(contato({ setor: null }), { ...p, setores: ["central"], etiquetas: ["rural"] }, agora), true);
  assert.equal(noPublico(contato({ perfil_tipo: "corretor" }), { ...p, etiquetas: ["rural"] }, agora), false);
  assert.equal(noPublico(contato({ etiquetas: ["rural", "crm-antigo"] }), { ...p, etiquetas: ["rural"] }, agora), false);
  assert.equal(noPublico(contato({ ultima_entrada_em: "2026-09-01T00:00:00Z" }), { ...p, etiquetas: ["rural"] }, agora), false);
});

test("envio só em horário comercial de Brasília", () => {
  assert.equal(horarioDeDisparo(new Date("2026-11-30T15:00:00Z")), true);  // seg 12h
  assert.equal(horarioDeDisparo(new Date("2026-11-30T23:30:00Z")), false); // seg 20h30
  assert.equal(horarioDeDisparo(new Date("2026-12-05T13:00:00Z")), true);  // sáb 10h
  assert.equal(horarioDeDisparo(new Date("2026-12-05T17:00:00Z")), false); // sáb 14h
  assert.equal(horarioDeDisparo(new Date("2026-12-06T13:00:00Z")), false); // domingo
});

test("{nome} vira o primeiro nome, e sem nome some sem deixar espaço", () => {
  assert.equal(personalizar("Oi {nome}, tudo bem?", "Maria Souza"), "Oi Maria, tudo bem?");
  assert.equal(personalizar("Oi {nome}, tudo bem?", null), "Oi, tudo bem?");
});

test("PARAR CAMPANHAS e campanha do site", () => {
  for (const t of ["PARAR CAMPANHAS", "parar campanha", "Não quero mais receber.", "sair da lista"]) assert.ok(PEDE_PARAR_CAMPANHAS.test(t), t);
  for (const t of ["parar", "quero parar de pagar a campanha", "1"]) assert.ok(!PEDE_PARAR_CAMPANHAS.test(t), t);
  assert.deepEqual(limparPublicoSite({ url_contem: "/imoveis<script>", segundos: 9999 }), { url_contem: "/imoveisscript", segundos: 300 });
});
