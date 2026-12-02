"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Algumas telas da versão 2 reaproveitam a tela da versão 1 (mesmas regras).
 * Os links dessas telas apontam para /admin/…; este componente troca o destino
 * pelo equivalente em /crm2/… para a pessoa continuar na versão 2.
 */
const MAPA: { de: string; para: string; exato?: boolean }[] = [
  { de: "/admin", para: "/crm2", exato: true },
  { de: "/admin/proprietarios", para: "/crm2/proprietarios" },
  { de: "/admin/corretores", para: "/crm2/corretores" },
  { de: "/admin/clientes", para: "/crm2/clientes" },
  { de: "/admin/agenda-setores", para: "/crm2/agenda" },
  { de: "/admin/financeiro", para: "/crm2/financeiro-empresarial", exato: true },
  { de: "/admin/financeiro/imovel", para: "/crm2/financeiro-imovel" },
  { de: "/admin/financeiro/caixa", para: "/crm2/caixa" },
  { de: "/admin/financeiro/resultado", para: "/crm2/resultado" },
  { de: "/admin/financeiro/alugueis", para: "/crm2/alugueis" },
  { de: "/admin/comissoes", para: "/crm2/comissoes" },
  { de: "/admin/relatorios", para: "/crm2/relatorios" },
  { de: "/admin/chat", para: "/crm2/chat" },
  { de: "/admin/ponto", para: "/crm2/ponto", exato: true },
  { de: "/admin/movimentacoes", para: "/crm2/movimentacoes" },
  { de: "/admin/notificacoes", para: "/crm2/notificacoes" },
  { de: "/admin/marketing/tags", para: "/crm2/integracoes" },
  { de: "/admin/usuarios", para: "/crm2/usuarios", exato: true },
  { de: "/admin/auditoria", para: "/crm2/auditoria" },
  { de: "/admin/busca", para: "/crm2/buscar" },
  { de: "/admin/registros", para: "/crm2/r" },
  { de: "/admin/leads", para: "/crm2/leads/lista", exato: true },
  { de: "/admin/leads/novo", para: "/crm2/leads/novo" },
  { de: "/admin/oportunidades", para: "/crm2/leads" },
  { de: "/admin/aprovacoes", para: "/crm2/aprovacoes" },
  { de: "/admin/consulta-imoveis", para: "/crm2/consulta-imoveis" },
  { de: "/admin/juridico", para: "/crm2/juridico" },
  { de: "/admin/ponto/ausencias", para: "/crm2/ponto/ausencias" },
];

export function paraVersao2(href: string): string | null {
  let url: URL;
  try { url = new URL(href, window.location.origin); } catch { return null; }
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/admin")) return null;
  const caminho = url.pathname.replace(/\/$/, "") || "/";
  // o mais específico primeiro
  for (const m of [...MAPA].sort((a, b) => b.de.length - a.de.length)) {
    if (caminho === m.de) return m.para + url.search + url.hash;
    if (!m.exato && caminho.startsWith(m.de + "/")) return m.para + caminho.slice(m.de.length) + url.search + url.hash;
  }
  return null;
}

export function ManterNaVersao2() {
  const router = useRouter();
  useEffect(() => {
    function clique(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const novo = paraVersao2(a.getAttribute("href") ?? "");
      if (!novo) return;
      e.preventDefault();
      e.stopPropagation();
      router.push(novo);
    }
    document.addEventListener("click", clique, true);
    return () => document.removeEventListener("click", clique, true);
  }, [router]);
  return null;
}
