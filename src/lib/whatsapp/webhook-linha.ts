import "server-only";
import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { avisarEntradaExterna, crmAutomatico } from "@/lib/atendimento";
import { CorpoMuitoGrande, limitarFluxo } from "@/lib/seguranca/corpo-limitado";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { guardarMidiaRecebida, TIPOS_MIDIA } from "@/lib/whatsapp/midia";
import { idMensagemLinha, obterLinha } from "./linhas";

type Registro = Record<string, unknown>;
const obj = (v: unknown): Registro =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Registro) : {};
const lista = (v: unknown) => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const digito = (v: unknown) => {
  const s = str(v);
  return /^[1-9]\d{7,14}$/.test(s) ? s : "";
};
const igual = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
type Mensagem = {
  dispositivo?: boolean;
  numero: string;
  evento: string;
  tipo: string;
  texto: string;
  nome: string;
  instante: string | null;
  midia: string;
  mime: string;
  arquivo: string;
};
type Estado = { evento: string; status: string };
function dataEvento(v: unknown) {
  const sec = Number(obj(v).low ?? v);
  return Number.isFinite(sec) && sec > 0 && sec < 4e9 ? new Date(sec * 1000).toISOString() : null;
}
function mensagemCloud(m: Registro, contatos: Registro[]): Mensagem | null {
  const tipo = str(m.type),
    numero = digito(m.from),
    evento = str(m.id);
  if (!numero || !evento || !["text", "location", ...TIPOS_MIDIA].includes(tipo)) return null;
  const dados = obj(m[tipo]),
    nome = str(obj(contatos.find((c) => c.wa_id === numero)?.profile).name);
  const texto =
    tipo === "text"
      ? str(dados.body)
      : tipo === "location"
        ? [dados.latitude, dados.longitude].join(", ")
        : str(dados.caption) || str(dados.filename) || "[" + tipo + "]";
  return {
    numero,
    evento,
    tipo,
    texto,
    nome,
    instante: dataEvento(m.timestamp),
    midia: str(dados.id),
    mime: str(dados.mime_type),
    arquivo: str(dados.filename),
  };
}
function eventosCloud(p: Registro, id: string) {
  const mensagens: Mensagem[] = [],
    estados: Estado[] = [];
  let reconhecida = false;
  for (const e of lista(p.entry))
    for (const c of lista(e.changes)) {
      const v = obj(c.value);
      if (str(obj(v.metadata).phone_number_id) !== id) continue;
      reconhecida = true;
      for (const m of lista(v.messages)) {
        const n = mensagemCloud(m, lista(v.contacts));
        if (n) mensagens.push(n);
      }
      for (const x of lista(v.statuses))
        if (["sent", "delivered", "read", "failed"].includes(str(x.status)))
          estados.push({ evento: str(x.id), status: str(x.status) });
    }
  return { mensagens, estados, reconhecida };
}
const tiposEvolution: Record<string, string> = {
  conversation: "text",
  extendedTextMessage: "text",
  imageMessage: "image",
  audioMessage: "audio",
  videoMessage: "video",
  documentMessage: "document",
  stickerMessage: "sticker",
  locationMessage: "location",
};
function eventosEvolution(p: Registro, id: string) {
  const mensagens: Mensagem[] = [],
    estados: Estado[] = [];
  const reconhecida = p.instance === id;
  const evento = str(p.event).toLowerCase().replaceAll("_", ".");
  if (reconhecida)
    for (const m of Array.isArray(p.data) ? lista(p.data) : [obj(p.data)]) {
      const chave = obj(m.key);
      if (evento === "messages.update") {
        const valor = String(m.status ?? obj(m.update).status ?? "").toUpperCase();
        const status: Record<string, string> = {
          SERVER_ACK: "sent",
          "2": "sent",
          DELIVERY_ACK: "delivered",
          "3": "delivered",
          READ: "read",
          "4": "read",
          PLAYED: "read",
          "5": "read",
          ERROR: "failed",
        };
        if (status[valor])
          estados.push({ evento: str(m.keyId ?? m.messageId ?? chave.id), status: status[valor] });
        continue;
      }
      if (evento !== "messages.upsert") continue;
      const jid = str(chave.remoteJid);
      if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) continue;
      const alternativo = str(chave.remoteJidAlt) || str(chave.senderPn);
      const j = jid.endsWith("@lid") ? alternativo : jid;
      if (!/^\d{8,15}@s\.whatsapp\.net$/.test(j)) continue;
      let conteudo = obj(m.message);
      const envelopes = [
        "ephemeralMessage",
        "viewOnceMessage",
        "viewOnceMessageV2",
        "viewOnceMessageV2Extension",
        "documentWithCaptionMessage",
        "associatedChildMessage",
      ];
      for (let profundidade = 0; profundidade < 4; profundidade++) {
        const env = envelopes.find((k) => typeof obj(conteudo[k]).message === "object");
        if (!env) break;
        conteudo = obj(obj(conteudo[env]).message);
      }
      const k = Object.keys(conteudo).find((t) => Object.hasOwn(tiposEvolution, t));
      if (!k || !str(chave.id)) continue;
      const tipo = tiposEvolution[k],
        d = obj(conteudo[k]);
      const texto =
        tipo === "text"
          ? str(conteudo[k]) || str(d.text)
          : tipo === "location"
            ? [d.degreesLatitude, d.degreesLongitude].join(", ")
            : str(d.caption) || str(d.fileName) || "[" + tipo + "]";
      mensagens.push({
        dispositivo: chave.fromMe === true,
        numero: j.split("@")[0],
        evento: str(chave.id),
        tipo,
        texto,
        nome: str(m.pushName),
        instante: dataEvento(m.messageTimestamp),
        midia: "",
        mime: str(d.mimetype),
        arquivo: str(d.fileName),
      });
    }
  return { mensagens, estados, reconhecida };
}
export async function webhookLinha(req: Request, id: string) {
  const ctx = await obterLinha(id);
  if (!ctx) return Response.json({ error: "Linha indisponível." }, { status: 401 });
  const evol = ctx.linha.provedor === "evolution";
  if (req.method === "GET") {
    const p = new URL(req.url).searchParams;
    const challenge = p.get("hub.challenge") ?? "";
    if (
      !evol &&
      p.get("hub.mode") === "subscribe" &&
      challenge.length <= 512 &&
      igual(p.get("hub.verify_token") ?? "", ctx.segredo.verificacao)
    )
      return new Response(challenge);
    return Response.json({ error: "Verificação inválida." }, { status: 403 });
  }
  const negado = () => Response.json({ error: "Origem da mensagem não confirmada." }, { status: 401 });
  if (evol && !igual(req.headers.get("x-arini-token") || "", ctx.segredo.entrada)) return negado();
  if (!req.body) return Response.json({ error: "Corpo vazio." }, { status: 400 });
  let raw: Buffer;
  try {
    raw = Buffer.from(await new Response(limitarFluxo(req.body, 2 * 1024 * 1024)).arrayBuffer());
  } catch (e) {
    return Response.json({ error: "Corpo inválido." }, { status: e instanceof CorpoMuitoGrande ? 413 : 400 });
  }
  if (
    !evol &&
    !igual(
      req.headers.get("x-hub-signature-256") || "",
      "sha256=" + createHmac("sha256", ctx.segredo.entrada).update(raw).digest("hex"),
    )
  )
    return negado();
  let p: Registro;
  try {
    p = obj(JSON.parse(raw.toString("utf8")));
  } catch {
    return Response.json({ error: "JSON inválido." }, { status: 400 });
  }
  const entrada = evol
    ? eventosEvolution(p, ctx.linha.identificador)
    : eventosCloud(p, ctx.linha.identificador);
  if (!entrada.reconhecida) return Response.json({ error: "Evento de outra linha." }, { status: 403 });
  const db = supabaseAdmin();
  for (const m of entrada.mensagens) {
    if (m.dispositivo) {
      const { data: reserva, error } = await db.rpc("fn_guardar_eco_evolution", {
        p_linha: id,
        p_instancia: ctx.linha.identificador,
        p_numero: m.numero,
        p_evento: m.evento,
        p_tipo: m.tipo,
        p_texto: m.texto,
        p_instante: m.instante,
      });
      if (error) return Response.json({ error: "Falha ao reservar eco do dispositivo." }, { status: 503 });
      if (reserva && TIPOS_MIDIA.includes(m.tipo))
        after(() => guardarMidiaRecebida(reserva, idMensagemLinha(id, m.evento)).then(() => undefined));
      continue;
    }
    const { data: r, error } = await db.rpc("fn_entrada_linha_whatsapp", {
      p_linha: id,
      p_numero: m.numero,
      p_evento: m.evento,
      p_tipo: m.tipo,
      p_texto: m.texto,
      p_nome: m.nome,
      p_instante: m.instante,
      p_midia: m.midia || null,
      p_mime: m.mime || null,
      p_arquivo: m.arquivo || null,
    });
    if (error)
      return Response.json(
        { error: "Falha ao registrar mensagem." },
        { status: error.code === "22023" ? 409 : 503 },
      );
    if (r?.bloqueado || r?.duplicate) continue;
    await Promise.all([
      crmAutomatico(r.conversation_id),
      avisarEntradaExterna(r.conversation_id, idMensagemLinha(id, m.evento)),
    ]);
    if (TIPOS_MIDIA.includes(m.tipo))
      after(() => guardarMidiaRecebida(r.mensagem_id, idMensagemLinha(id, m.evento)).then(() => undefined));
  }
  for (const e of entrada.estados) {
    if (!e.evento) continue;
    if (evol) {
      const { error } = await db.rpc("fn_recibo_eco_evolution", {
        p_wa_id: idMensagemLinha(id, e.evento),
        p_status: e.status,
      });
      if (error) return Response.json({ error: "Falha ao guardar recibo." }, { status: 503 });
      continue;
    }
    const anteriores: Record<string, string[]> = {
      sent: ["preparando", "sent"],
      delivered: ["preparando", "sent"],
      read: ["preparando", "sent", "delivered"],
      failed: ["preparando", "sent"],
    };
    const { error } = await db
      .from("whatsapp_mensagens")
      .update({ status: e.status })
      .eq("wa_id", idMensagemLinha(id, e.evento))
      .eq("direcao", "saida")
      .in("status", anteriores[e.status]);
    if (error) return Response.json({ error: "Falha ao registrar recibo." }, { status: 503 });
  }
  return Response.json({ ok: true });
}
