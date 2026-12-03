import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { evolutionMidiaRecebida } from "@/lib/whatsapp/evolution";

/**
 * Cópia própria da foto, áudio, vídeo ou documento que o cliente mandou pelo
 * WhatsApp, no bucket privado "docs" (whatsapp/midia/<mensagem>/<arquivo>).
 *
 * Antes a conversa pedia o arquivo à Evolution toda vez, e a Evolution estava
 * sem guardar as mensagens (DATABASE_SAVE_DATA_NEW_MESSAGE=false): toda foto
 * voltava "Message not found" (Stenio, 03/12/2026). Com a cópia, a mídia não
 * depende mais do banco da Evolution nem de o celular continuar com o arquivo.
 */
export const TIPOS_MIDIA = ["image", "audio", "video", "document", "sticker"];

const pasta = (mensagemId: string) => `whatsapp/midia/${mensagemId}`;
const nomeSeguro = (nome: string) => nome.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "arquivo";

export type MidiaGuardada = { dados: Buffer; mimetype: string; nome: string };

/** Busca na Evolution e guarda. Tenta de novo uma vez: a Evolution pode ainda estar gravando a mensagem. */
export async function guardarMidiaRecebida(mensagemId: string, waId: string, canal?: string): Promise<MidiaGuardada | null> {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const f = await evolutionMidiaRecebida(waId, canal);
      const nome = nomeSeguro(f.nome || `arquivo-${mensagemId.slice(0, 8)}${extensao(f.mimetype)}`);
      const { error } = await supabaseAdmin().storage.from("docs")
        .upload(`${pasta(mensagemId)}/${nome}`, f.dados, { contentType: f.mimetype, upsert: true });
      if (error) console.error("[whatsapp-midia] upload:", error.message);
      return { dados: f.dados, mimetype: f.mimetype, nome };
    } catch (e) {
      if (tentativa === 0) await new Promise((r) => setTimeout(r, 3_000));
      else console.error("[whatsapp-midia] Evolution:", e instanceof Error ? e.message : e);
    }
  }
  return null;
}

/** A cópia guardada, ou null se a mensagem ainda não tem. */
export async function lerMidiaGuardada(mensagemId: string): Promise<MidiaGuardada | null> {
  const docs = supabaseAdmin().storage.from("docs");
  const { data: lista } = await docs.list(pasta(mensagemId), { limit: 1 });
  const arq = lista?.find((a) => a.name && a.id);
  if (!arq) return null;
  const { data, error } = await docs.download(`${pasta(mensagemId)}/${arq.name}`);
  if (error || !data) return null;
  return { dados: Buffer.from(await data.arrayBuffer()), mimetype: data.type || "application/octet-stream", nome: arq.name };
}

function extensao(mimetype: string) {
  const sub = mimetype.split(";")[0].split("/")[1] ?? "";
  return { jpeg: ".jpg", png: ".png", webp: ".webp", gif: ".gif", mp4: ".mp4", ogg: ".ogg", mpeg: ".mp3", pdf: ".pdf" }[sub] ?? "";
}
