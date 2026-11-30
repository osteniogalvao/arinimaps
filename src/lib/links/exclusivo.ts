/**
 * Link exclusivo do Tour 3D (áudio do Carlos, 18/11/2026, 9h25): "liberar o
 * link para encaminhar para uma pessoa apenas (...) para a outra pessoa não tem
 * como encaminhar". O link /x/<token> fica com o primeiro aparelho que o abre
 * (tabela links_exclusivos, migration 0152). Esse aparelho recebe um passe
 * assinado, num cookie só dele, que abre o tour daquele imóvel sem conta.
 * Repassar o endereço do tour não adianta: sem o cookie, pede login.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const COOKIE_APARELHO = "arini_aparelho";
export const cookiePasse = (codigo: string) => `arini_ex_${codigo.replace(/[^\w-]/g, "")}`;

function segredo() {
  return process.env.LINK_EXCLUSIVO_SEGREDO || process.env.SAUDE_TOKEN || "";
}

const mac = (codigo: string, token: string, exp: number) =>
  createHmac("sha256", segredo()).update(`exclusivo:${codigo}:${token}:${exp}`).digest("hex");

/** Passe do aparelho: token.validade.assinatura */
export function assinarPasse(codigo: string, token: string, exp: number): string | null {
  if (!segredo()) return null;
  return `${token}.${exp}.${mac(codigo, token, exp)}`;
}

/** Confere o passe do cookie; devolve o token do link quando vale. */
export function conferirPasse(codigo: string, valor: string | undefined | null): string | null {
  if (!valor || !segredo()) return null;
  const [token, expTxt, assinatura] = valor.split(".");
  const exp = Number(expTxt);
  if (!/^[0-9a-f-]{36}$/.test(token ?? "") || !/^\d{13}$/.test(expTxt ?? "") || exp < Date.now()) return null;
  if (!/^[a-f0-9]{64}$/.test(assinatura ?? "")) return null;
  const esperado = mac(codigo, token, exp);
  return timingSafeEqual(Buffer.from(assinatura), Buffer.from(esperado)) ? token : null;
}

/**
 * Tour 3D de QUALQUER área, não só de imóvel à venda (áudio do Carlos,
 * 29/11/2026, 12h16): "essa opção de encaminhar o link de Tour 3D, aquele
 * acesso único, tinha que ficar liberada para os planos maiores e de todas
 * as áreas". O link guarda o alvo no lugar do código do imóvel:
 * `consulta:car:<cod>`, `consulta:lote:<uuid>` ou `consulta:area:<sha1>`.
 */
export type AlvoConsulta = { tipo: "car" | "lote" | "area"; chave: string };

export function alvoDaConsulta(codigo: string | null | undefined): AlvoConsulta | null {
  const m = /^consulta:(car|lote|area):(.+)$/.exec(codigo ?? "");
  if (!m) return null;
  const [, tipo, chave] = m;
  if (tipo === "car" && /^[A-Z]{2}-\d{7}-[A-F0-9]{32}$/.test(chave)) return { tipo, chave };
  if (tipo === "lote" && /^[0-9a-f-]{36}$/.test(chave)) return { tipo, chave };
  if (tipo === "area" && /^[0-9a-f]{40}$/.test(chave)) return { tipo, chave };
  return null;
}

export const codigoDaConsulta = (a: AlvoConsulta) => `consulta:${a.tipo}:${a.chave}`;

/** Planos maiores: a equipe da Matriz e quem tem o relatório territorial completo. */
export const linkDeTodasAsAreas = (acesso: { equipe: boolean; recursos: Set<string> }) =>
  acesso.equipe || acesso.recursos.has("relatorio_territorial");
