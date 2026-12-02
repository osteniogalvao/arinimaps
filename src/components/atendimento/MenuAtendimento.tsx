"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BarChart3, Bot, CalendarDays, ChevronDown, ChevronRight, Inbox, LifeBuoy, Megaphone, MessageSquare,
  ArrowLeftRight, Handshake, MessageCircle, PanelLeftClose, PanelLeftOpen, Radio, Settings, UserCheck, Users, Zap,
} from "lucide-react";
import type { Caixa } from "@/lib/atendimento-caixas";

type Item = { id: string; href: string; rotulo: string; icone: typeof Inbox; total?: number; naoLidas?: number };

/**
 * Menu lateral do Atendimento, na mesma ordem do atendimento da Arini
 * Negócios (pedido do Stenio, 01/12/2026): Caixa central, Minhas conversas,
 * Conversas (com as filas), Canais, Contatos, Agenda, Relatórios, Campanhas,
 * Macros, Agentes IA, Central de Ajuda e Configurações. É o menu do painel
 * "Atendimento" (área só de atendimento, separada do CRM completo).
 */
export default function MenuAtendimento({ caixas, triagem, diretoria }: { caixas: Caixa[]; triagem: boolean; diretoria: boolean }) {
  const caminho = usePathname();
  const busca = useSearchParams();
  const naInbox = caminho === "/admin/atendimento";
  const caixaAtual = naInbox ? busca.get("caixa") : null;
  const filas = caixas.filter((c) => c.id !== "central" && c.id !== "minhas");
  const emFila = naInbox && !!caixaAtual && filas.some((c) => c.id === caixaAtual);
  const [abrirFilas, setAbrirFilas] = useState(true);
  const [recolhido, setRecolhido] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem("atendimento:menu-recolhido") === "1") setRecolhido(true); } catch { /* sem armazenamento */ }
  }, []);
  const recolher = (v: boolean) => {
    setRecolhido(v);
    try { localStorage.setItem("atendimento:menu-recolhido", v ? "1" : "0"); } catch { /* sem armazenamento */ }
  };

  const caixa = (id: string) => caixas.find((c) => c.id === id);
  const topo: Item[] = [
    ...(triagem ? [{ id: "central", href: "/admin/atendimento?caixa=central", rotulo: "Caixa central", icone: Inbox, total: caixa("central")?.total, naoLidas: caixa("central")?.naoLidas }] : []),
    { id: "minhas", href: "/admin/atendimento?caixa=minhas", rotulo: "Minhas conversas", icone: UserCheck, total: caixa("minhas")?.total, naoLidas: caixa("minhas")?.naoLidas },
  ];
  const resto: Item[] = [
    { id: "chat", href: "/admin/atendimento/chat", rotulo: "Chat da equipe", icone: MessageCircle },
    ...(diretoria ? [{ id: "canais", href: "/admin/comercial/whatsapp/conexao", rotulo: "Canais", icone: Radio }] : []),
    { id: "contatos", href: "/admin/atendimento/contatos", rotulo: "Contatos", icone: Users },
    { id: "agenda", href: "/admin/agenda-setores", rotulo: "Agenda", icone: CalendarDays },
    ...(triagem ? [{ id: "relatorios", href: "/admin/atendimento/relatorios", rotulo: "Relatórios", icone: BarChart3 }] : []),
    { id: "campanhas", href: "/admin/atendimento/campanhas", rotulo: "Campanhas", icone: Megaphone },
    { id: "macros", href: "/admin/atendimento/macros", rotulo: "Macros", icone: Zap },
    ...(diretoria ? [{ id: "agentes", href: "/admin/atendimento/agentes-ia", rotulo: "Agentes IA", icone: Bot }] : []),
    { id: "ajuda", href: "/admin/atendimento/ajuda", rotulo: "Central de Ajuda", icone: LifeBuoy },
    ...(diretoria ? [{ id: "configurar", href: "/admin/atendimento/configurar", rotulo: "Configurações", icone: Settings }] : []),
  ];
  const ativo = (i: Item) => i.id === "central" || i.id === "minhas"
    ? naInbox && caixaAtual === i.id
    : caminho === i.href.split("?")[0] || caminho.startsWith(i.href + "/");

  const linha = (i: Item, destaque = false) => {
    const on = ativo(i);
    return (
      <Link key={i.id} href={i.href} aria-current={on ? "page" : undefined} title={recolhido ? i.rotulo : undefined}
        className={"flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors "
          + (on ? "bg-verde text-white font-semibold" : destaque ? "border border-linha font-semibold text-texto hover:bg-superficie-2" : "text-texto-2 hover:bg-superficie-2 hover:text-texto")}>
        <i.icone className="size-4 shrink-0" />
        {!recolhido && <span className="flex-1 truncate">{i.rotulo}</span>}
        {!recolhido && i.total !== undefined && (
          <span className="flex items-center gap-1">
            {!!i.naoLidas && <span className="rounded-full bg-ouro px-1.5 text-[11px] font-bold text-fundo">{i.naoLidas}</span>}
            <span className={"text-xs tabular-nums " + (on ? "text-white/80" : "")}>{i.total}</span>
          </span>
        )}
      </Link>
    );
  };

  return (
    <nav aria-label="Atendimento"
      className={"cartao flex gap-1 overflow-x-auto !p-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:flex-col lg:overflow-y-auto lg:overflow-x-visible "
        + (recolhido ? "lg:w-14" : "lg:w-56")}>
      <div className="hidden items-center justify-between px-2 pb-1 lg:flex">
        {!recolhido && <span className="lp-display text-lg text-texto">Atendimento</span>}
        <button type="button" onClick={() => recolher(!recolhido)} aria-label={recolhido ? "Abrir menu" : "Recolher menu"}
          className="rounded-md p-1 text-texto-2 hover:bg-superficie-2 hover:text-texto">
          {recolhido ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </button>
      </div>
      {!recolhido && (
        <div className="hidden space-y-1 pb-2 lg:block">
          {/* colaborador não escolhe painel: volta para o setor dele (Carlos, 02/12/2026) */}
          {diretoria ? <>
            <Link href="/admin/escolher" className="flex items-center gap-2 rounded-lg border border-ouro/50 px-3 py-1.5 text-xs font-semibold text-ouro hover:bg-ouro/10">
              <ArrowLeftRight className="size-3.5" /> Trocar painel
            </Link>
            <Link href="/admin/painel-crm" className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold text-texto-2 hover:bg-superficie-2 hover:text-texto">
              <Handshake className="size-3.5" /> Ir para o CRM
            </Link>
          </> : (
            <Link href="/admin/escolher" className="flex items-center gap-2 rounded-lg border border-ouro/50 px-3 py-1.5 text-xs font-semibold text-ouro hover:bg-ouro/10">
              <ArrowLeftRight className="size-3.5" /> Voltar ao meu setor
            </Link>
          )}
        </div>
      )}
      {topo.map((i) => linha(i, true))}
      <div className="flex shrink-0 flex-col">
        <div className={"flex items-center rounded-lg text-sm " + (emFila ? "bg-verde/15 font-semibold text-texto" : "text-texto-2 hover:bg-superficie-2 hover:text-texto")}>
          <Link href={"/admin/atendimento?caixa=" + (triagem ? "todas" : filas[0]?.id ?? "resolvidas")} title={recolhido ? "Conversas" : undefined}
            className="flex flex-1 items-center gap-2.5 px-3 py-2">
            <MessageSquare className="size-4 shrink-0" />{!recolhido && <span className="flex-1">Conversas</span>}
          </Link>
          {!recolhido && (
            <button type="button" onClick={() => setAbrirFilas(!abrirFilas)} aria-expanded={abrirFilas} aria-label="Mostrar as filas"
              className="hidden px-2 py-2 lg:block">
              {abrirFilas ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
          )}
        </div>
        {abrirFilas && !recolhido && (
          <ul className="ml-5 hidden border-l border-linha pl-2 lg:block">
            {filas.map((c) => {
              const on = naInbox && caixaAtual === c.id;
              return (
                <li key={c.id}>
                  <Link href={"/admin/atendimento?" + new URLSearchParams({ caixa: c.id }).toString()} aria-current={on ? "page" : undefined}
                    className={"flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[13px] " + (on ? "bg-verde text-white font-semibold" : "text-texto-2 hover:bg-superficie-2 hover:text-texto")}>
                    <span className="truncate">{c.rotulo}</span>
                    {c.total !== undefined && (
                      <span className="flex items-center gap-1">
                        {!!c.naoLidas && <span className="rounded-full bg-ouro px-1.5 text-[10px] font-bold text-fundo">{c.naoLidas}</span>}
                        <span className={"text-[11px] tabular-nums " + (on ? "text-white/80" : "")}>{c.total}</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {resto.map((i) => linha(i))}
    </nav>
  );
}
