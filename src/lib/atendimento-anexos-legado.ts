import "server-only";
import { createHash } from "node:crypto";

// SHA-256 do hostname do armazenamento do CRM anterior, usado só para ocultar endereços no histórico.
const origemPadrao = "d27601b731f273fe4ee746aeeecc939df325b19fda14f640d14ffc5605085ce8";
const configurada = process.env.ATENDIMENTO_MIDIA_LEGADO_HOST_SHA256?.trim().toLowerCase();
const hashDaOrigem = configurada && /^[a-f0-9]{64}$/.test(configurada) ? configurada : origemPadrao;

export function textoSemEnderecoDoAnexo(texto: string | null): string | null {
  if (!texto) return texto;
  const limpo = texto.replace(/https?:\/\/[^\s<>"']+/gi, (trecho) => {
    if (!URL.canParse(trecho)) return trecho;
    const url = new URL(trecho);
    const hash = createHash("sha256").update(url.hostname).digest("hex");
    return hash === hashDaOrigem ? "" : trecho;
  });
  return limpo === texto ? texto : limpo.replace(/[ \t]+$/gm, "").trim() || null;
}
