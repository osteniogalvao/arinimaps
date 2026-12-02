"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Search, ChevronDown, LogOut, Settings, ArrowLeftRight } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatDateTimeBR } from "@/lib/crm2/utils";

interface Notificacao { id: string; titulo: string; texto: string | null; link: string | null; lida_em: string | null; created_at: string }

/** Barra do topo do CRM antigo: busca, sino de notificações e menu do usuário. */
export function TopBar({ profile }: { profile: { id: string; nome: string; email: string; setor: string } }) {
  const router = useRouter();
  const [openNotif, setOpenNotif] = useState(false);
  const [openMenu, setOpenMenu] = useState(false);
  const [search, setSearch] = useState("");
  const [notifications, setNotifications] = useState<Notificacao[]>([]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      const r = await fetch("/api/notificacoes", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (mounted && r) setNotifications((r.itens ?? []) as Notificacao[]);
    }
    load();
    const interval = setInterval(load, 30000); // polling 30s
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  const unread = notifications.filter((n) => !n.lida_em).length;
  const lidaAgora = new Date().toISOString();

  async function markAsRead(id: string) {
    await fetch("/api/notificacoes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => undefined);
    setNotifications((n) => n.map((x) => (x.id === id ? { ...x, lida_em: lidaAgora } : x)));
  }

  async function markAllRead() {
    await fetch("/api/notificacoes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => undefined);
    setNotifications((n) => n.map((x) => ({ ...x, lida_em: x.lida_em ?? lidaAgora })));
  }

  function onSearch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (search.trim()) router.push(`/crm2/buscar?q=${encodeURIComponent(search.trim())}`);
  }

  async function logout() {
    await fetch("/api/auth/evento", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ evento: "logout" }) }).catch(() => undefined);
    await supabaseBrowser().auth.signOut().catch(() => undefined);
    router.push("/entrar");
    router.refresh();
  }

  const iniciais = profile.nome.split(" ").filter(Boolean).map((s) => s[0]).slice(0, 2).join("").toUpperCase() || "?";

  return (
    <header className="sticky top-0 z-30 h-16 bg-white border-b flex items-center pl-16 pr-4 md:px-6 gap-4">
      <form onSubmit={onSearch} className="flex-1 max-w-md relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar imóvel, lead, código…"
          className="w-full h-10 pl-9 pr-4 rounded-md border border-input bg-muted/50 text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:bg-white" />
      </form>

      <div className="flex items-center gap-2">
        <div className="relative">
          <button onClick={() => { setOpenNotif((v) => !v); setOpenMenu(false); }}
            className="relative w-10 h-10 rounded-full hover:bg-muted flex items-center justify-center text-arini" aria-label="Notificações">
            <Bell size={18} />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gold-gradient text-arini text-[10px] font-bold flex items-center justify-center">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
          {openNotif && (
            <div className="absolute right-0 top-full mt-2 w-[min(24rem,90vw)] max-h-[500px] bg-white border rounded-lg shadow-xl overflow-hidden z-50">
              <div className="flex items-center justify-between px-4 py-3 border-b">
                <h3 className="font-semibold text-arini text-sm">Notificações</h3>
                {unread > 0 && <button onClick={markAllRead} className="text-xs text-gold-dark hover:underline">Marcar todas como lidas</button>}
              </div>
              <div className="overflow-y-auto max-h-[420px]">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center text-sm text-muted-foreground">Nada por aqui ainda.</div>
                ) : notifications.map((n) => {
                  const conteudo = (
                    <div onClick={() => markAsRead(n.id)} className={`px-4 py-3 border-b cursor-pointer hover:bg-muted/40 transition-colors ${!n.lida_em ? "bg-gold/5" : ""}`}>
                      <div className="flex items-start gap-3">
                        {!n.lida_em && <span className="w-2 h-2 rounded-full bg-gold-gradient mt-2 shrink-0" />}
                        <div className={`flex-1 min-w-0 ${n.lida_em ? "ml-5" : ""}`}>
                          <div className="text-sm font-medium text-arini">{n.titulo}</div>
                          {n.texto && <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.texto}</div>}
                          <div className="text-[10px] text-muted-foreground mt-1">{formatDateTimeBR(n.created_at)}</div>
                        </div>
                      </div>
                    </div>
                  );
                  return n.link ? <Link key={n.id} href={n.link}>{conteudo}</Link> : <div key={n.id}>{conteudo}</div>;
                })}
              </div>
              <div className="border-t p-2 text-center">
                <Link href="/crm2/notificacoes" className="text-xs text-arini hover:text-gold-dark">Ver todas →</Link>
              </div>
            </div>
          )}
        </div>

        <div className="relative">
          <button onClick={() => { setOpenMenu((v) => !v); setOpenNotif(false); }} className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted text-sm">
            <div className="w-8 h-8 rounded-full bg-gold-gradient text-arini font-semibold flex items-center justify-center text-xs">{iniciais}</div>
            <div className="hidden md:block text-left leading-tight">
              <div className="text-arini font-medium">{profile.nome}</div>
              <div className="text-xs text-muted-foreground">{profile.setor}</div>
            </div>
            <ChevronDown size={14} className="text-muted-foreground" />
          </button>
          {openMenu && (
            <div className="absolute right-0 top-full mt-2 w-60 bg-white border rounded-lg shadow-xl overflow-hidden z-50">
              <div className="px-4 py-3 border-b">
                <div className="text-sm font-medium text-arini truncate">{profile.email}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{profile.setor}</div>
              </div>
              <div className="py-1">
                <Link href="/admin/escolher" className="flex items-center gap-2 px-4 py-2 text-sm text-arini hover:bg-muted"><ArrowLeftRight size={14} /> Trocar para a versão 1</Link>
                <Link href="/conta" className="flex items-center gap-2 px-4 py-2 text-sm text-arini hover:bg-muted"><Settings size={14} /> Minha conta</Link>
                <button onClick={logout} className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50"><LogOut size={14} /> Sair</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
