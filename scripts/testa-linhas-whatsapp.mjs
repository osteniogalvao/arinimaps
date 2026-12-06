import test from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";
function modulo(path, dep, fetchFn) {
  const x = readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  const js = ts.transpileModule(x, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exp = {};
  compileFunction(js, ["require", "exports", "fetch"])(
    (name) => {
      assert.ok(Object.hasOwn(dep, name), name);
      return dep[name];
    },
    exp,
    fetchFn,
  );
  return exp;
}
test("Evolution e Cloud em coexistência enviam e recuperam áudio pela credencial correta; webhooks verificam o número e o segredo", async (t) => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()],
    numero = "5511987654321",
    caixas = ids.map(() => crypto.randomUUID());
  const [evo, cloud] = ids.map((id, i) => ({
    id,
    caixa_id: caixas[i],
    nome: "Fixture",
    setor: "suporte",
    identificador: i ? "123456789" : "instancia-fixture",
    provedor: i ? "cloud_api_coexistence" : "evolution",
    ativa: true,
    caixa: { tipo: "caixa", ativo: true, canal: "whatsapp" },
  }));
  for (const [i, l] of [evo, cloud].entries()) {
    const k = "ATENDIMENTO_WHATSAPP_" + l.id.replaceAll("-", "").toUpperCase();
    process.env[k] = JSON.stringify({
      entrada: "segredo-ficticio-linha-credencial-" + i,
      envio: "somente-teste-saida-" + i,
      base_url: "https://evo.example.test",
      verificacao: "teste-de-verificacao-cloud",
    });
    t.after(() => delete process.env[k]);
  }
  let bloqueado = false,
    ref;
  const recebidas = [],
    envios = [],
    avisos = [];
  const db = {
    from(tabela) {
      let dados =
        tabela === "atendimento_linhas_whatsapp"
          ? [evo, cloud]
          : tabela === "atendimento_bloqueados"
            ? bloqueado
              ? [{ telefone: "wa:" + evo.id + ":" + numero }]
              : []
            : tabela === "atendimento_referencias_whatsapp"
              ? [ref]
              : [];
      return {
        select() {
          return this;
        },
        eq(k, v) {
          dados = dados.filter((x) => k.split(".").reduce((a, f) => a?.[f], x) === v);
          return this;
        },
        maybeSingle: async () => ({ data: dados[0] ?? null }),
      };
    },
    rpc: async (n, p) => {
      assert.equal(n, "fn_entrada_linha_whatsapp");
      recebidas.push(p);
      return { data: { conversation_id: "c1", mensagem_id: "m1", duplicate: false } };
    },
  };
  const rede = async (url, opt) => {
    envios.push({ url, opt });
    if (url.includes("getBase64FromMedia")) return Response.json({ base64: "YWJj", mimetype: "audio/ogg" });
    if (url === "https://lookaside.fbsbx.com/arquivo") return new Response("abc");
    if (url.includes("?phone_number_id="))
      return Response.json({ url: "https://lookaside.fbsbx.com/arquivo", mime_type: "audio/ogg" });
    if (url.endsWith("/media")) return Response.json({ id: "349123" });
    return Response.json(
      url.startsWith("https://evo.")
        ? { key: { id: "evento-comum" } }
        : { messages: [{ id: "evento-comum" }] },
    );
  };
  const limite = modulo("lib/seguranca/corpo-limitado.ts", {}),
    base = {
      "server-only": {},
      "node:crypto": crypto,
      "@/lib/supabase/admin": { supabaseAdmin: () => db },
      "@/lib/seguranca/corpo-limitado": limite,
    };
  const linha = modulo("lib/whatsapp/linhas.ts", base, rede);
  const web = modulo("lib/whatsapp/webhook-linha.ts", {
    ...base,
    "./linhas": linha,
    "next/server": { after: () => {} },
    "@/lib/atendimento": {
      crmAutomatico: async () => {},
      avisarEntradaExterna: async (id) => avisos.push(id),
    },
    "@/lib/whatsapp/midia": { TIPOS_MIDIA: ["audio"], guardarMidiaRecebida: async () => {} },
  });
  const ta = "wa:" + evo.id + ":" + numero,
    tb = "wa:" + cloud.id + ":" + numero;
  assert.equal(await linha.enviarNaLinha(ta, "um"), linha.idMensagemLinha(evo.id, "evento-comum"));
  assert.equal(envios[0].opt.headers.apikey, "somente-teste-saida-0");
  const arq = { tipo: "audio", dados: Buffer.from("abc"), nome: "arquivo.ogg", mime: "audio/ogg" };
  assert.equal(await linha.enviarNaLinha(tb, "", arq), linha.idMensagemLinha(cloud.id, "evento-comum"));
  assert.ok(envios[1].opt.body instanceof FormData);
  assert.deepEqual(JSON.parse(envios[2].opt.body).audio, { id: "349123" });
  assert.equal(envios[2].opt.headers.Authorization, "Bearer somente-teste-saida-1");
  assert.ok(envios[2].url.endsWith("/123456789/messages"));
  assert.notEqual(
    linha.idMensagemLinha(evo.id, "evento-comum"),
    linha.idMensagemLinha(cloud.id, "evento-comum"),
  );
  ref = { mensagem_id: "m1", linha_id: evo.id, evento: "evento-fonte" };
  assert.equal((await linha.midiaDaLinha("m1")).dados.toString(), "abc");
  ref = { mensagem_id: "m1", linha_id: cloud.id, evento: "evento-fonte", midia_id: "123" };
  assert.equal((await linha.midiaDaLinha("m1")).dados.toString(), "abc");
  assert.equal(envios.at(-1).opt.headers.Authorization, "Bearer somente-teste-saida-1");
  bloqueado = true;
  await assert.rejects(linha.enviarNaLinha(ta, "bloqueio"));
  bloqueado = false;
  const dados = {
    event: "messages.upsert",
    instance: evo.identificador,
    data: {
      key: { id: "evento", remoteJid: numero + "@s.whatsapp.net", fromMe: false },
      message: { audioMessage: { mimetype: "audio/ogg" } },
    },
  };
  const rq = (raw, headers = {}) =>
    new Request("https://app.example.test/eventos", { method: "POST", headers, body: raw });
  assert.equal((await web.webhookLinha(rq(JSON.stringify(dados)), evo.id)).status, 401);
  const h = { "x-arini-token": "segredo-ficticio-linha-credencial-0" };
  assert.equal(
    (await web.webhookLinha(rq(JSON.stringify({ ...dados, instance: "outra" }), h), evo.id)).status,
    403,
  );
  assert.equal((await web.webhookLinha(rq(JSON.stringify(dados), h), evo.id)).status, 200);
  assert.equal(recebidas.at(-1).p_linha, evo.id);
  const cloudRaw = JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: cloud.identificador },
              messages: [
                { from: numero, id: "evento", type: "audio", audio: { id: "123", mime_type: "audio/ogg" } },
              ],
            },
          },
        ],
      },
    ],
  });
  const assinatura = crypto
    .createHmac("sha256", "segredo-ficticio-linha-credencial-1")
    .update(cloudRaw)
    .digest("hex");
  assert.equal((await web.webhookLinha(rq(cloudRaw, h), cloud.id)).status, 401);
  assert.equal(
    (await web.webhookLinha(rq(cloudRaw, { "x-hub-signature-256": "sha256=" + assinatura }), cloud.id))
      .status,
    200,
  );
  assert.equal(recebidas.at(-1).p_midia, "123");
  assert.equal(recebidas.at(-1).p_linha, cloud.id);
  assert.equal(avisos.length, 2);
});
test("Transportes usados pelo bot e pela equipe conservam a identidade da linha nos arquivos e no texto", async () => {
  const ligacoes = [],
    armazenados = [],
    linhaId = crypto.randomUUID(),
    contato = "wa:" + linhaId + ":5511987654321",
    rawId = "waL:" + linhaId + ":a1";
  const extra = {
    enviarNaLinha: async (t, txt, anexo) => {
      ligacoes.push([t, txt, anexo?.tipo ?? null]);
      return rawId;
    },
    midiaDaLinha: async (id) => {
      ligacoes.push([id, "baixar"]);
      return { dados: Buffer.from("arquivo"), mimetype: "audio/ogg", nome: "teste.ogg" };
    },
  };
  const principal = () => {
    throw Error("O transporte padrão foi usado para uma linha adicional");
  };
  const dep = {
    "server-only": {},
    "@/lib/meta": { enviarWhatsapp: principal, enviarArquivoWhatsapp: principal },
    "@/lib/whatsapp/linhas": extra,
  };
  const central = modulo("lib/meta-mensagens.ts", dep);
  assert.equal(central.canalDoContato(contato), "whatsapp");
  assert.equal(await central.enviarPeloCanal(contato, "resposta"), rawId);
  const db = {
    from: () => ({
      insert: async () => ({ error: null }),
      update: () => ({
        eq() {
          return this;
        },
        select() {
          return this;
        },
        maybeSingle: async () => ({ data: { id: 1 } }),
      }),
    }),
    storage: {
      from: () => ({
        upload: async (path, data) => {
          armazenados.push([path, data.length]);
          return { error: null };
        },
      }),
    },
  };
  const banco = { "@/lib/supabase/admin": { supabaseAdmin: () => db } };
  const saida = modulo("lib/whatsapp/midia-saida.ts", { ...dep, ...banco, "node:crypto": crypto });
  await saida.enviarMidiaNaConversa({
    id: "s1",
    conversa: "c1",
    telefone: contato,
    autor: null,
    dados: Buffer.from("audio"),
    mime: "audio/ogg",
    tipo: "audio",
    nome: "teste.ogg",
    legenda: "",
  });
  const midia = modulo("lib/whatsapp/midia.ts", {
    ...dep,
    ...banco,
    "@/lib/whatsapp/evolution": { evolutionMidiaRecebida: principal },
    "./midia-partes": { LIMITE_OBJETO_SIMPLES: 20 * 1024 * 1024 },
  });
  assert.equal((await midia.guardarMidiaRecebida("m1", rawId)).dados.toString(), "arquivo");
  assert.deepEqual(ligacoes, [
    [contato, "resposta", null],
    [contato, "", "audio"],
    ["m1", "baixar"],
  ]);
  assert.deepEqual(armazenados, [
    ["whatsapp/midia/s1/teste.ogg", 5],
    ["whatsapp/midia/m1/teste.ogg", 7],
  ]);
});
test("Evento do aparelho entra na fila de conciliação de cada instância e não percorre o fluxo de cliente ou de cotações", async (t) => {
  const anterior = process.env.EVOLUTION_INSTANCE,
    cot = process.env.EVOLUTION_COTACOES_INSTANCE;
  process.env.EVOLUTION_INSTANCE = "fixture-principal";
  process.env.EVOLUTION_COTACOES_INSTANCE = "fixture-cotacoes";
  t.after(() => {
    if (anterior === undefined) delete process.env.EVOLUTION_INSTANCE;
    else process.env.EVOLUTION_INSTANCE = anterior;
    if (cot === undefined) delete process.env.EVOLUTION_COTACOES_INSTANCE;
    else process.env.EVOLUTION_COTACOES_INSTANCE = cot;
  });
  const grave = [],
    trabalhos = [],
    fonte = [],
    recebidas = [];
  const db = {
    rpc: async (fn, args) => {
      grave.push([fn, args]);
      return { data: fn === "fn_guardar_eco_evolution" ? "reserva-fixture" : null, error: null };
    },
  };
  const limite = modulo("lib/seguranca/corpo-limitado.ts", {}),
    persistir = async (...a) => {
      fonte.push(a);
      return null;
    };
  const base = {
    "server-only": {},
    "node:crypto": crypto,
    "next/server": {
      NextResponse: Response,
      after: (fn) => {
        trabalhos.push(fn);
      },
    },
    "@/lib/supabase/admin": { supabaseAdmin: () => db },
    "@/lib/seguranca/corpo-limitado": limite,
    "@/lib/whatsapp/midia": { TIPOS_MIDIA: ["audio"], guardarMidiaRecebida: persistir },
  };
  const deps = {
    ...base,
    "@/lib/audit": { logAudit: async () => {} },
    "@/lib/meta": { provedorWhatsapp: () => "evolution" },
    "@/lib/whatsapp/evolution": {
      tokenWebhookEvolutionOk: () => true,
      statusEvolution: () => "read",
      telefoneDoJid: (k) => k.remoteJid.split("@")[0],
    },
    "@/lib/whatsapp/receber": {
      processarValorWhatsapp: async (v) => {
        recebidas.push(v);
        return true;
      },
    },
  };
  const oficial = modulo("app/api/webhooks/whatsapp/evolution/route.ts", deps);
  const envio = {
    event: "messages.upsert",
    instance: "fixture-principal",
    data: {
      key: { fromMe: true, id: "audio-no-celular", remoteJid: "5511987654321@s.whatsapp.net" },
      messageType: "ephemeralMessage",
      message: { ephemeralMessage: { message: { audioMessage: { mimetype: "audio/ogg" } } } },
    },
  };
  const rq = (d) =>
    new Request("https://example.test/linha", {
      method: "POST",
      body: JSON.stringify(d),
      headers: { "x-arini-token": "segredo-fixture-extra-de-validacao" },
    });
  assert.equal((await oficial.POST(rq(envio))).status, 200);
  assert.equal(grave.length, 1);
  assert.equal(grave[0][1].p_linha, null);
  assert.equal(grave[0][1].p_tipo, "audio");
  assert.equal(trabalhos.length, 1);
  await trabalhos.shift()();
  assert.deepEqual(fonte[0], ["reserva-fixture", "audio-no-celular", "fixture-principal", "5511987654321"]);
  await oficial.POST(rq({ ...envio, instance: "fixture-cotacoes" }));
  assert.equal(grave.length, 1);
  assert.equal(recebidas.length, 0);
  await oficial.POST(
    rq({
      instance: "fixture-principal",
      event: "messages.update",
      data: { keyId: "audio-no-celular", status: "READ" },
    }),
  );
  assert.equal(grave[1][0], "fn_recibo_eco_evolution");
  const id = crypto.randomUUID();
  const extra = modulo("lib/whatsapp/webhook-linha.ts", {
    ...base,
    "./linhas": {
      idMensagemLinha: (_id, e) => "linha:" + e,
      obterLinha: async () => ({
        linha: { provedor: "evolution", identificador: "extra" },
        segredo: { entrada: "segredo-fixture-extra-de-validacao" },
      }),
    },
    "@/lib/atendimento": { crmAutomatico: () => assert.fail(), avisarEntradaExterna: () => assert.fail() },
  });
  assert.equal((await extra.webhookLinha(rq({ ...envio, instance: "extra" }), id)).status, 200);
  assert.equal(grave[2][1].p_linha, id);
  assert.equal(grave[2][1].p_numero, "5511987654321");
  assert.equal(trabalhos.length, 1);
  await trabalhos.shift()();
  assert.deepEqual(fonte.at(-1), ["reserva-fixture", "linha:audio-no-celular"]);
});
