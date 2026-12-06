import "server-only";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { limitarFluxo } from "@/lib/seguranca/corpo-limitado";

export type ProvedorLinha = "evolution" | "cloud_api" | "cloud_api_coexistence";
export type Linha = {
  id: string;
  nome: string;
  provedor: ProvedorLinha;
  identificador: string;
  caixa_id: string;
  setor: string;
  ativa: boolean;
};
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const telefoneLinha = (valor: string) => {
  const partes = valor.split(":");
  return partes.length === 3 &&
    partes[0] === "wa" &&
    UUID.test(partes[1]) &&
    /^[1-9]\d{7,14}$/.test(partes[2])
    ? { id: partes[1], numero: partes[2] }
    : null;
};
export function identificadorLinhaValido(provedor: ProvedorLinha, id: string) {
  const principais =
    provedor === "evolution"
      ? [process.env.EVOLUTION_INSTANCE, process.env.EVOLUTION_COTACOES_INSTANCE]
      : [process.env.WHATSAPP_PHONE_ID, process.env.WHATSAPP_COTACOES_PHONE_ID];
  return (
    !principais.includes(id) && (provedor === "evolution" ? /^[A-Za-z0-9._-]{1,100}$/ : /^\d{5,32}$/).test(id)
  );
}
export function segredoLinha(linha: Pick<Linha, "id" | "provedor" | "identificador">) {
  if (!UUID.test(linha.id) || !identificadorLinhaValido(linha.provedor, linha.identificador)) return null;
  try {
    const v = JSON.parse(
      process.env["ATENDIMENTO_WHATSAPP_" + linha.id.replaceAll("-", "").toUpperCase()] || "{}",
    );
    if (typeof v.entrada !== "string" || v.entrada.length < 24 || typeof v.envio !== "string" || !v.envio)
      return null;
    let origem = "https://graph.facebook.com/v23.0";
    if (linha.provedor === "evolution") {
      const url = new URL(v.base_url);
      if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) return null;
      origem = url.href.replace(/\/$/, "");
    } else if (typeof v.verificacao !== "string" || v.verificacao.length < 16) return null;
    return {
      entrada: String(v.entrada),
      envio: String(v.envio),
      verificacao: String(v.verificacao || ""),
      origem,
    };
  } catch {
    return null;
  }
}
export async function obterLinha(id: string) {
  if (!UUID.test(id)) return null;
  const { data, error } = await supabaseAdmin()
    .from("atendimento_linhas_whatsapp")
    .select(
      "id,nome,provedor,identificador,caixa_id,setor,ativa,caixa:atendimento_filas!inner(tipo,ativo,canal)",
    )
    .eq("id", id)
    .eq("ativa", true)
    .eq("caixa.tipo", "caixa")
    .eq("caixa.canal", "whatsapp")
    .eq("caixa.ativo", true)
    .maybeSingle();
  if (error || !data) return null;
  const linha = data as unknown as Linha;
  const segredo = segredoLinha(linha);
  return segredo ? { linha, segredo } : null;
}
export const idMensagemLinha = (id: string, evento: string) =>
  "waL:" + id + ":" + createHash("sha256").update(evento).digest("hex");
type Contexto = NonNullable<Awaited<ReturnType<typeof obterLinha>>>;
type Arquivo = {
  tipo: "image" | "audio" | "video" | "document";
  dados: Buffer;
  nome: string;
  mime: string;
  legenda?: string;
};
async function requisicao(ctx: Contexto, url: string, body?: BodyInit, metodo = "POST", json = true) {
  const headers: Record<string, string> =
    ctx.linha.provedor === "evolution"
      ? { apikey: ctx.segredo.envio }
      : { Authorization: "Bearer " + ctx.segredo.envio };
  if (body && json) headers["Content-Type"] = "application/json";
  const r = await fetch(url, {
    method: metodo,
    headers,
    body,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(40_000),
  });
  if (!r.ok || !r.body) throw new Error("O provedor da linha não aceitou a operação.");
  return r.body;
}
async function api(ctx: Contexto, rota: string, body?: BodyInit, metodo = "POST", json = true) {
  const stream = await requisicao(ctx, ctx.segredo.origem + rota, body, metodo, json);
  return new Response(limitarFluxo(stream, 24 * 1024 * 1024)).json();
}
async function contextoSaida(telefone: string) {
  const alvo = telefoneLinha(telefone);
  if (!alvo) throw new Error("Contato da linha inválido.");
  const [ctx, bloqueio] = await Promise.all([
    obterLinha(alvo.id),
    supabaseAdmin().from("atendimento_bloqueados").select("telefone").eq("telefone", telefone).maybeSingle(),
  ]);
  if (!ctx || bloqueio.error || bloqueio.data) throw new Error("Linha indisponível para o contato.");
  return { ctx, numero: alvo.numero };
}
export async function enviarNaLinha(telefone: string, texto: string, arquivo?: Arquivo) {
  const { ctx, numero } = await contextoSaida(telefone),
    id = encodeURIComponent(ctx.linha.identificador);
  let evento: unknown;
  if (ctx.linha.provedor === "evolution") {
    let rota = "sendText";
    let dados: Record<string, unknown> = { number: numero, text: texto.slice(0, 4096) };
    if (arquivo) {
      const base64 = arquivo.dados.toString("base64");
      if (arquivo.tipo === "audio") {
        rota = "sendWhatsAppAudio";
        dados = { number: numero, audio: base64 };
      } else {
        rota = "sendMedia";
        dados = {
          number: numero,
          mediatype: arquivo.tipo,
          mimetype: arquivo.mime,
          media: base64,
          fileName: arquivo.nome,
          caption: arquivo.legenda || "",
        };
      }
    }
    evento = (await api(ctx, "/message/" + rota + "/" + id, JSON.stringify(dados))).key?.id;
  } else {
    let dados: Record<string, unknown> = { type: "text", text: { body: texto.slice(0, 4096) } };
    if (arquivo) {
      const form = new FormData();
      form.set("messaging_product", "whatsapp");
      form.set("type", arquivo.mime);
      form.set("file", new Blob([new Uint8Array(arquivo.dados)], { type: arquivo.mime }), arquivo.nome);
      const { id: mediaId } = await api(ctx, "/" + id + "/media", form, "POST", false);
      if (typeof mediaId !== "string" || !/^\d+$/.test(mediaId)) throw new Error("Mídia não confirmada.");
      dados = {
        type: arquivo.tipo,
        [arquivo.tipo]: {
          id: mediaId,
          ...(arquivo.tipo === "document" ? { filename: arquivo.nome } : {}),
          ...(arquivo.tipo !== "audio" && arquivo.legenda ? { caption: arquivo.legenda } : {}),
        },
      };
    }
    evento = (
      await api(
        ctx,
        "/" + id + "/messages",
        JSON.stringify({ messaging_product: "whatsapp", to: numero, ...dados }),
      )
    ).messages?.[0]?.id;
  }
  if (typeof evento !== "string" || !evento || evento.length > 512)
    throw new Error("O provedor não confirmou a mensagem.");
  return idMensagemLinha(ctx.linha.id, evento);
}
export async function midiaDaLinha(mensagemId: string) {
  const db = supabaseAdmin();
  const origem = await db
    .from("atendimento_referencias_whatsapp")
    .select("linha_id,evento,midia_id,mime,nome")
    .eq("mensagem_id", mensagemId)
    .maybeSingle();
  let ref = origem.data;
  let numeroDispositivo: string | undefined;
  if (!origem.error && !ref) {
    const eco = await db
      .from("atendimento_ecos_whatsapp")
      .select("linha_id,evento,telefone")
      .eq("id", mensagemId)
      .maybeSingle();
    if (eco.data?.linha_id) {
      ref = { ...eco.data, midia_id: null, mime: null, nome: null };
      numeroDispositivo = telefoneLinha(eco.data.telefone)?.numero;
    }
  }
  const ctx = !origem.error && ref && (await obterLinha(ref.linha_id));
  if (!ctx || !ref) throw new Error("Mídia indisponível nesta linha.");
  if (ctx.linha.provedor === "evolution") {
    const f = await api(
      ctx,
      "/chat/getBase64FromMediaMessage/" + encodeURIComponent(ctx.linha.identificador),
      JSON.stringify({
        message: {
          key: {
            id: ref.evento,
            ...(numeroDispositivo ? { fromMe: true, remoteJid: numeroDispositivo + "@s.whatsapp.net" } : {}),
          },
        },
        convertToMp4: false,
      }),
    );
    if (typeof f.base64 !== "string" || !f.base64.length) throw new Error("Mídia indisponível.");
    return {
      dados: Buffer.from(f.base64, "base64"),
      mimetype: f.mimetype || ref.mime || "application/octet-stream",
      nome: ref.nome || f.fileName || null,
    };
  }
  if (!/^\d+$/.test(ref.midia_id || "")) throw new Error("Mídia indisponível.");
  const m = await api(
    ctx,
    "/" + ref.midia_id + "?phone_number_id=" + encodeURIComponent(ctx.linha.identificador),
    undefined,
    "GET",
  );
  const url = new URL(m.url);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !["lookaside.fbsbx.com", "lookaside.facebook.com"].includes(url.hostname)
  )
    throw new Error("Endereço de mídia não reconhecido.");
  const dados = Buffer.from(
    await new Response(
      limitarFluxo(await requisicao(ctx, url.href, undefined, "GET"), 16 * 1024 * 1024),
    ).arrayBuffer(),
  );
  if (!dados.length) throw new Error("Mídia vazia.");
  return { dados, mimetype: ref.mime || m.mime_type || "application/octet-stream", nome: ref.nome || null };
}
