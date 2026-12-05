import { createHash } from "node:crypto";
import type { supabaseAdmin } from "@/lib/supabase/admin";
import type { MidiaGuardada } from "./midia";

type Bucket = ReturnType<ReturnType<typeof supabaseAdmin>["storage"]["from"]>;
const PARTE = 8 * 1024 * 1024;
export const LIMITE_OBJETO_SIMPLES = 50 * 1024 * 1024;

type Indice = { versao: 1; sha256: string; tamanho: number; nome: string; mimetype: string };
const indiceEm = (id: string) => `whatsapp/midia-indices/${id}/v1.json`;
const parteEm = (id: string, sha: string, i: number) => `whatsapp/midia-partes/${id}/${sha}/${i}`;

function validarIndice(valor: unknown): Indice {
  const i = valor as Partial<Indice> | null;
  if (!i || i.versao !== 1 || typeof i.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(i.sha256)
    || typeof i.tamanho !== "number" || !Number.isSafeInteger(i.tamanho) || i.tamanho <= 0
    || typeof i.nome !== "string" || !i.nome || i.nome.length > 120 || /[\r\n]/.test(i.nome)
    || typeof i.mimetype !== "string" || !i.mimetype || i.mimetype.length > 255 || /[\r\n]/.test(i.mimetype)) {
    throw new Error("Índice de mídia inválido.");
  }
  return i as Indice;
}

async function gravarNovo(bucket: Bucket, caminho: string, dados: Buffer, contentType: string) {
  const { error } = await bucket.upload(caminho, dados, { contentType, upsert: false });
  if (!error) return true;
  if (error.status === 409 || error.statusCode === "409" || error.statusCode === "ResourceAlreadyExists"
    || ("code" in error && error.code === "ResourceAlreadyExists")) return false;
  throw error;
}

/** Objetos imutáveis; o índice publicado por último torna o conjunto visível. */
export async function guardarEmPartes(bucket: Bucket, id: string, arquivo: MidiaGuardada) {
  const sha256 = createHash("sha256").update(arquivo.dados).digest("hex");
  const indice = validarIndice({ versao: 1, sha256, tamanho: arquivo.dados.length, nome: arquivo.nome, mimetype: arquivo.mimetype });
  for (let pos = 0; pos < indice.tamanho; pos += PARTE) {
    await gravarNovo(bucket, parteEm(id, sha256, pos / PARTE), arquivo.dados.subarray(pos, pos + PARTE), "application/octet-stream");
  }
  const novo = await gravarNovo(bucket, indiceEm(id), Buffer.from(JSON.stringify(indice)), "application/json");
  if (!novo) {
    const anterior = await baixarIndice(bucket, id);
    if (anterior?.sha256 !== sha256 || anterior.tamanho !== indice.tamanho) throw new Error("Já existe outra mídia para esta mensagem.");
  }
}

async function baixarIndice(bucket: Bucket, id: string) {
  const { data, error } = await bucket.download(indiceEm(id));
  if (error || !data) return null;
  if (data.size > 4096) throw new Error("Índice de mídia inválido.");
  return validarIndice(JSON.parse(await data.text()));
}

export async function lerEmPartes(bucket: Bucket, id: string): Promise<MidiaGuardada | null> {
  const indice = await baixarIndice(bucket, id);
  if (!indice) return null;
  const partes: Buffer[] = [];
  const hash = createHash("sha256");
  for (let pos = 0; pos < indice.tamanho; pos += PARTE) {
    const { data, error } = await bucket.download(parteEm(id, indice.sha256, pos / PARTE));
    if (error || !data || data.size !== Math.min(PARTE, indice.tamanho - pos)) throw new Error("Parte de mídia ausente ou incompleta.");
    const bytes = Buffer.from(await data.arrayBuffer());
    hash.update(bytes);
    partes.push(bytes);
  }
  if (hash.digest("hex") !== indice.sha256) throw new Error("A mídia guardada diverge do arquivo recebido.");
  return { dados: Buffer.concat(partes, indice.tamanho), nome: indice.nome, mimetype: indice.mimetype };
}
