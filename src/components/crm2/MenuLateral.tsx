"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu, X, ArrowLeftRight } from "lucide-react";
import MarcaArini from "@/components/marca/MarcaArini";

/** Menu lateral verde do CRM da Arini Negócios (lista simples de telas). */
export function MenuLateral({ itens, rodape }: { itens: { href: string; label: string }[]; rodape: string }) {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  const ativo = (href: string) => (href === "/crm2" ? caminho === "/crm2" : caminho === href || caminho.startsWith(href + "/"));
  const conteudo = (
    <>
      <div className="p-6 border-b border-white/10">
        <Link href="/crm2" className="flex items-center gap-3 text-white">
          <MarcaArini variante="simbolo" className="h-10 w-10" titulo="Arini" />
          <span className="leading-tight">
            <span className="block font-semibold">CRM Arini</span>
            <span className="block text-[11px] uppercase tracking-wider text-[#F8BF32]">Versão 2</span>
          </span>
        </Link>
      </div>
      <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
        {itens.map((item) => (
          <Link key={item.href} href={item.href} onClick={() => setAberto(false)}
            className={`block px-3 py-2 rounded-md text-sm transition-colors ${ativo(item.href) ? "bg-white/15 text-white font-medium" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="p-4 border-t border-white/10 text-xs space-y-3">
        <Link href="/admin/escolher" className="flex items-center gap-2 rounded-md border border-white/20 px-3 py-2 text-white/90 hover:bg-white/10">
          <ArrowLeftRight size={14} /> Trocar para a versão 1
        </Link>
        <div className="text-white/40">{rodape}</div>
      </div>
    </>
  );
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} aria-label="Abrir menu"
        className="md:hidden fixed left-3 top-3 z-40 grid h-10 w-10 place-items-center rounded-md bg-arini text-white shadow">
        <Menu size={18} />
      </button>
      <aside className="hidden md:flex w-64 shrink-0 bg-arini text-white flex-col sticky top-0 h-screen">{conteudo}</aside>
      {aberto && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <aside className="w-64 bg-arini text-white flex flex-col h-full">{conteudo}</aside>
          <button type="button" aria-label="Fechar menu" onClick={() => setAberto(false)} className="flex-1 bg-black/40">
            <X className="ml-auto mr-4 mt-4 text-white" />
          </button>
        </div>
      )}
    </>
  );
}
