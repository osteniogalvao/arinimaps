// Copia os materiais internos entre instalações autorizadas e verifica a cópia por SHA-256.
// O manifesto privado permite retomar interrupções sem publicar nomes, URLs ou mensagens.
import fs from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";

const [arquivoOrigem, arquivoManifesto] = process.argv.slice(2);
if (
  !arquivoOrigem ||
  !arquivoManifesto ||
  path.resolve(arquivoManifesto).startsWith(process.cwd() + path.sep)
) {
  throw new Error("Informe o ambiente de origem e um manifesto privado fora do repositório.");
}
const env = parseEnv(await fs.readFile(arquivoOrigem, "utf8"));
if (env.NEXT_PUBLIC_SUPABASE_URL === process.env.NEXT_PUBLIC_SUPABASE_URL)
  throw new Error("Origem e destino coincidem.");
const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const origem = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opcoes);
const destino = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  opcoes,
);
const { data: bucket, error: erroBucket } = await destino.storage.getBucket("docs");
if (erroBucket || !bucket || bucket.public)
  throw new Error("O destino precisa ser o bucket privado de documentos.");
const arquivos = destino.storage.from("docs");
const storageR2 = new S3Client({
  region: "auto",
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
});
const origemPublica = new URL(env.R2_PUBLIC_URL).origin;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const lista = [];
for (let de = 0; ; de += 500) {
  const r = await origem
    .from("marketing_media")
    .select("id,url,storage_path")
    .order("id")
    .range(de, de + 499);
  if (r.error) throw new Error("Falha ao inventariar a origem.");
  lista.push(...r.data);
  if (r.data.length < 500) break;
}
let manifesto = {};
try {
  manifesto = JSON.parse(await fs.readFile(arquivoManifesto, "utf8"));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const limite = 50 * 1024 * 1024;
async function original(m) {
  const url = m.url ? new URL(m.url) : null;
  if (url && url.origin !== origemPublica) throw new Error("origem_nao_confirmada");
  const chaves = [
    ...new Set([url && decodeURIComponent(url.pathname.slice(1)), m.storage_path].filter(Boolean)),
  ];
  for (const Key of chaves) {
    try {
      const obj = await storageR2.send(new GetObjectCommand({ Bucket: env.R2_BUCKET, Key }));
      if (!obj.ContentLength || obj.ContentLength > limite) continue;
      const bytes = Buffer.from(await obj.Body.transformToByteArray());
      return { bytes, mime: obj.ContentType || "application/octet-stream" };
    } catch {
      /* Outra chave do mesmo registro pode existir. */
    }
  }
  if (url) {
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
    if (res.ok && Number(res.headers.get("content-length") || 0) <= limite) {
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length && bytes.length <= limite)
        return { bytes, mime: res.headers.get("content-type")?.split(";")[0] || "application/octet-stream" };
    }
  }
  throw new Error("original_indisponivel");
}
async function copiar(m) {
  const { bytes, mime } = await original(m);
  const digest = sha(bytes);
  const chave = `marketing-imobiliario/${m.id}/${digest}`;
  const enviado = await arquivos.upload(chave, bytes, { contentType: mime, upsert: false });
  if (enviado.error && !/already exists|duplicate/i.test(enviado.error.message))
    throw new Error("gravacao_recusada");
  const volta = await arquivos.download(chave);
  if (
    volta.error ||
    !volta.data ||
    volta.data.size !== bytes.length ||
    sha(Buffer.from(await volta.data.arrayBuffer())) !== digest
  )
    throw new Error("copia_divergente");
  return { caminho: chave, sha256: digest, tamanho: bytes.length, mime };
}
for (let i = 0; i < lista.length; i += 8) {
  await Promise.all(
    lista.slice(i, i + 8).map(async (m) => {
      // Revalida a cópia já registrada, inclusive em uma segunda execução.
      const salvo = manifesto[m.id];
      if (salvo?.caminho) {
        const volta = await arquivos.download(salvo.caminho);
        if (
          !volta.error &&
          volta.data?.size === salvo.tamanho &&
          sha(Buffer.from(await volta.data.arrayBuffer())) === salvo.sha256
        )
          return;
      }
      try {
        manifesto[m.id] = await copiar(m);
      } catch (e) {
        manifesto[m.id] = {
          pendente: ["origem_nao_confirmada", "copia_divergente", "gravacao_recusada"].includes(e.message)
            ? e.message
            : "original_indisponivel",
        };
      }
    }),
  );
  await fs.writeFile(arquivoManifesto + ".tmp", JSON.stringify(manifesto));
  await fs.rename(arquivoManifesto + ".tmp", arquivoManifesto);
  if (i % 64 === 0) console.log("Materiais processados", Math.min(i + 8, lista.length), "/", lista.length);
}
const validados = lista.map((m) => manifesto[m.id]).filter((m) => m.caminho);
console.log(
  JSON.stringify({
    inventario: lista.length,
    validados: validados.length,
    bytes: validados.reduce((s, m) => s + m.tamanho, 0),
    pendencias: lista.length - validados.length,
  }),
);
