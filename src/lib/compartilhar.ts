/**
 * Compartilhamento (segunda etapa do cliente, item 6): links do WhatsApp e a
 * prévia (OpenGraph) que o WhatsApp mostra quando alguém cola um link nosso.
 *
 * Funções puras: valem no servidor (metadata das páginas) e no navegador
 * (botão "Enviar pelo WhatsApp").
 */

/** Imagem padrão da prévia (1600×900, ~250 KB: o WhatsApp mostra até ~300 KB). */
export const OG_IMAGEM_PADRAO = "/img/hero-fazenda.jpg";
export const OG_NOME_SITE = "ARINI";

/**
 * Endereço público do site (base dos links compartilhados, das imagens OG e dos
 * links que vão por WhatsApp e e-mail).
 *
 * Revisão de 01/12/2026: em produção o NEXT_PUBLIC_SITE_URL não chegou ao
 * build (o sitemap e o robots saíam com "http://localhost:3000" e os avisos
 * saíam com link "/admin/..." sem domínio). SITE_URL é lido na hora (o worker
 * já usa esse nome) e, sem nenhum dos dois, vale o domínio oficial.
 */
export function urlDoSite() {
  const doAmbiente = typeof process === "undefined" ? "" : (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "");
  return (doAmbiente || "https://arinibrasil.com.br").replace(/\/+$/, "");
}

/**
 * Telefone do perfil → número no formato do wa.me (só dígitos, com DDI).
 * O perfil guarda como a pessoa digitou ("(34) 99999-0000"); sem DDI, vale o 55.
 */
export function numeroWhatsApp(telefone: string | null | undefined): string | null {
  const d = String(telefone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if (d.length >= 12 && d.length <= 15) return d;
  return null;
}

/** Link do wa.me com o texto pronto; sem número, o WhatsApp pergunta para quem enviar. */
export function linkWhatsApp(texto: string, numero?: string | null) {
  return `https://wa.me/${numero ?? ""}?text=${encodeURIComponent(texto)}`;
}
