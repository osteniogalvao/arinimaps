import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { evolutionMidiaRecebida } from "@/lib/whatsapp/evolution";
import { guardarEmPartes, lerEmPartes, LIMITE_OBJETO_SIMPLES } from "./midia-partes";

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

/** Em falha temporária, repete a etapa pendente e reaproveita o arquivo já recebido. */
export async function guardarMidiaRecebida(mensagemId: string, waId: string, canal?: string, numeroDispositivo?: string): Promise<MidiaGuardada | null> {
  let arquivo: MidiaGuardada | null = null;
  let emPartes = false;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      if (!arquivo) {
        const f = waId.startsWith("waL:")
          ? await (await import("@/lib/whatsapp/linhas")).midiaDaLinha(mensagemId)
          : await evolutionMidiaRecebida(waId, canal, numeroDispositivo);
        if (!f.dados.length) throw new Error("Arquivo vazio na Evolution.");
        const nome = nomeSeguro(f.nome || `arquivo-${mensagemId.slice(0, 8)}${extensao(f.mimetype)}`);
        arquivo = { dados: f.dados, mimetype: f.mimetype, nome };
      }
      const bucket = supabaseAdmin().storage.from("docs");
      if (arquivo.dados.length > LIMITE_OBJETO_SIMPLES) emPartes = true;
      if (!emPartes) {
        const { error } = await bucket.upload(`${pasta(mensagemId)}/${arquivo.nome}`, arquivo.dados, { contentType: arquivo.mimetype, upsert: true });
        if (!error) return arquivo;
        if (error.status !== 413 && error.statusCode !== "413") throw error;
        emPartes = true;
      }
      await guardarEmPartes(bucket, mensagemId, arquivo);
      return arquivo;
    } catch (e) {
      if (tentativa === 0) await new Promise((r) => setTimeout(r, 3_000));
      else console.error(arquivo ? "[whatsapp-midia] upload:" : "[whatsapp-midia] Evolution:", e instanceof Error ? e.message : e);
    }
  }
  // Mesmo sem cópia no Storage, a conversa ainda pode mostrar os bytes recebidos.
  return arquivo;
}

/** A cópia guardada, ou null se a mensagem ainda não tem. */
export async function lerMidiaGuardada(mensagemId: string): Promise<MidiaGuardada | null> {
  const docs = supabaseAdmin().storage.from("docs");
  const { data: lista } = await docs.list(pasta(mensagemId), { limit: 1 });
  const arq = lista?.find((a) => a.name && a.id);
  if (!arq) return lerEmPartes(docs, mensagemId);
  const { data, error } = await docs.download(`${pasta(mensagemId)}/${arq.name}`);
  if (error || !data) return null;
  return { dados: Buffer.from(await data.arrayBuffer()), mimetype: data.type || "application/octet-stream", nome: arq.name };
}

function extensao(mimetype: string) {
  const sub = mimetype.split(";")[0].split("/")[1] ?? "";
  return { jpeg: ".jpg", png: ".png", webp: ".webp", gif: ".gif", mp4: ".mp4", ogg: ".ogg", mpeg: ".mp3", pdf: ".pdf" }[sub] ?? "";
}
