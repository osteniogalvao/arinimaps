import Link from "next/link";
import { Plus, List } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2 } from "@/lib/crm2/sessao";
import { Button } from "@/components/crm2/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { LEAD_STAGES, ORIGENS_LEAD, colunaDaEtapa } from "@/lib/crm2/tipos";
import { LeadsKanban, type CartaoLead } from "@/components/crm2/LeadsKanban";

type Bruto = {
  id: string; codigo: string; etapa: string; created_at: string; updated_at: string;
  lead: { nome: string | null; telefone: string | null; email: string | null; origem: string | null } | null;
  property: { codigo: string | null; titulo: string | null } | null;
};

/** Leads do CRM antigo (funil + kanban) sobre as oportunidades do Arini Brasil. */
export default async function LeadsCrm2({ searchParams }: { searchParams: Promise<{ origem?: string }> }) {
  const perfil = await exigirCrm2(["comercial", "administrativo", "recepcao"]);
  const origem = (await searchParams).origem ?? "";
  const { data } = await supabaseAdmin().from("oportunidades_oficiais")
    .select("id, codigo, etapa, created_at, updated_at, lead:leads(nome, telefone, email, origem), property:properties(codigo, titulo)")
    .order("updated_at", { ascending: false }).limit(800);
  const todos = (data ?? []) as unknown as Bruto[];
  const lista = origem ? todos.filter((o) => (o.lead?.origem ?? "outros") === origem) : todos;
  const cartoes: CartaoLead[] = lista.map((o) => ({
    id: o.id, coluna: colunaDaEtapa(o.etapa), etapa: o.etapa, nome: o.lead?.nome ?? "—", origem: ORIGENS_LEAD[o.lead?.origem ?? ""] ?? o.lead?.origem ?? "—",
    telefone: o.lead?.telefone ?? null, email: o.lead?.email ?? null, imovel: o.property?.codigo ?? null, em: o.updated_at,
  }));
  const fechados = cartoes.filter((c) => c.coluna === "fechado").length;
  const ativos = cartoes.filter((c) => !["fechado", "perdido", "pos_venda"].includes(c.coluna)).length;
  const conversao = cartoes.length ? ((fechados / cartoes.length) * 100).toFixed(1) : "0";
  const porEtapa = LEAD_STAGES.map((s) => ({ nome: s.label, cor: s.color, n: cartoes.filter((c) => c.coluna === s.key).length })).filter((x) => x.n);
  const origens: Record<string, number> = {};
  for (const o of todos) { const k = o.lead?.origem ?? "outros"; origens[k] = (origens[k] ?? 0) + 1; }
  const porOrigem = Object.entries(origens).sort((a, b) => b[1] - a[1]);
  const max1 = Math.max(1, ...porEtapa.map((x) => x.n));
  const max2 = Math.max(1, ...porOrigem.map((x) => x[1]));

  return (
    <div className="crm2 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-arini">Leads</h1>
          <p className="text-muted-foreground mt-1">Funil de atendimento e prospecção.</p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline"><Link href="/admin/leads"><List size={16} /> Lista com filtros</Link></Button>
          {!perfil.somenteLeitura && <Button asChild variant="gold"><Link href="/admin/leads/novo"><Plus size={16} /> Novo lead</Link></Button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/admin/leads/quadro" className={`px-3 py-1.5 rounded-md text-sm border ${!origem ? "bg-arini text-white border-arini" : "bg-white hover:bg-muted"}`}>Todas as origens</Link>
        {porOrigem.map(([o]) => (
          <Link key={o} href={`/admin/leads/quadro?origem=${o}`} className={`px-3 py-1.5 rounded-md text-sm border ${origem === o ? "bg-arini text-white border-arini" : "bg-white hover:bg-muted"}`}>{ORIGENS_LEAD[o] ?? o}</Link>
        ))}
      </div>

      <div className="grid md:grid-cols-4 gap-4">
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Total leads</div><div className="text-2xl text-arini font-semibold">{cartoes.length}</div></CardContent></Card>
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Em atendimento</div><div className="text-2xl text-blue-600 font-semibold">{ativos}</div></CardContent></Card>
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Fechados</div><div className="text-2xl text-emerald-600 font-semibold">{fechados}</div></CardContent></Card>
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Conversão</div><div className="text-2xl text-gold-gradient font-semibold">{conversao}%</div></CardContent></Card>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle>Distribuição no funil</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {porEtapa.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">Sem dados.</p>}
            {porEtapa.map((x) => <Barra key={x.nome} nome={x.nome} n={x.n} max={max1} cor={x.cor} />)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Origem dos leads</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {porOrigem.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">Sem dados.</p>}
            {porOrigem.map(([o, n]) => <Barra key={o} nome={ORIGENS_LEAD[o] ?? o} n={n} max={max2} cor="bg-gold-dark" />)}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Kanban</CardTitle></CardHeader>
        <CardContent><LeadsKanban inicial={cartoes} podeMover={!perfil.somenteLeitura} /></CardContent>
      </Card>
    </div>
  );
}

function Barra({ nome, n, max, cor }: { nome: string; n: number; max: number; cor: string }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <div className="w-36 shrink-0 text-muted-foreground truncate">{nome}</div>
      <div className="flex-1 bg-muted rounded-full h-3 overflow-hidden"><div className={`${cor} h-3 rounded-full`} style={{ width: `${(n / max) * 100}%` }} /></div>
      <div className="w-10 text-right font-medium">{n}</div>
    </div>
  );
}
