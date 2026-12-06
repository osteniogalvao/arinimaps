import Link from "next/link";
import { importadosEncaminhados } from "@/lib/qualificacao-encaminhada";
import { Plus, List } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2 } from "@/lib/crm2/sessao";
import { Button } from "@/components/crm2/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { LEAD_STAGES, ORIGENS_LEAD } from "@/lib/crm2/tipos";
import { LeadsKanban, type CartaoLead, type ColunaLeads } from "@/components/crm2/LeadsKanban";

type Contagem = { origem: string; coluna: string; quantidade: number };
const tamanhoPagina = 15;

export default async function LeadsCrm2({ searchParams }: PageProps<"/admin/leads/quadro">) {
  const perfil = await exigirCrm2(["comercial", "administrativo", "recepcao"]);
  const params = await searchParams;
  const origem = typeof params.origem === "string" ? params.origem : "";
  const arquivado = params.carteira === "arquivados";
  const db = supabaseAdmin();
  const { data, error } = await db.rpc("fn_quadro_leads_contagens", { p_arquivado: arquivado });
  if (error) throw new Error("Não foi possível contar os leads do quadro.");
  const contagens: Contagem[] = data ?? [];
  const atual = contagens.filter(c => !origem || c.origem === origem);
  const etapas = [...LEAD_STAGES, ...(atual.some(c => c.coluna === "sem_etapa")
    ? [{ key: "sem_etapa", label: "Sem etapa correspondente", color: "bg-slate-400" }] : [])];
  function link(filtro: string, arquivo: boolean, paginar?: { chave: string; numero: number }) {
    const q = new URLSearchParams();
    if (filtro) q.set("origem", filtro);
    if (arquivo) q.set("carteira", "arquivados");
    if (paginar) for (const etapa of etapas) {
      const n = etapa.key === paginar.chave ? paginar.numero : Number(params["p_" + etapa.key]);
      if (Number.isSafeInteger(n) && n > 1) q.set("p_" + etapa.key, String(n));
    }
    return "/admin/leads/quadro" + (q.size ? "?" + q : "");
  }
  const colunas: ColunaLeads[] = await Promise.all(etapas.map(async etapa => {
    const total = atual.filter(c => c.coluna === etapa.key).reduce((n,c) => n + Number(c.quantidade), 0);
    const ultima = Math.max(1, Math.ceil(total / tamanhoPagina));
    const numero = Number(params["p_" + etapa.key]);
    const pagina = Number.isSafeInteger(numero) ? Math.min(ultima, Math.max(1, numero)) : 1;
    let cartoes: CartaoLead[] = [];
    if (total) {
      let consulta = db.from("crm_quadro_leads").select("*").eq("coluna", etapa.key).eq("arquivado", arquivado);
      if (origem) consulta = consulta.eq("origem", origem);
      const r = await consulta.order("em", { ascending: false, nullsFirst: false }).order("tipo").order("id")
        .range((pagina - 1) * tamanhoPagina, pagina * tamanhoPagina - 1);
      if (r.error) throw new Error("Não foi possível consultar a coluna de leads.");
      cartoes = r.data as CartaoLead[];
    }
    return { ...etapa, total, cartoes,
      anterior: pagina > 1 ? link(origem, arquivado, { chave: etapa.key, numero: pagina - 1 }) : undefined,
      proxima: pagina < ultima ? link(origem, arquivado, { chave: etapa.key, numero: pagina + 1 }) : undefined };
  }));
  const importados = colunas.flatMap(c => c.cartoes.filter(card => card.tipo === "importado"));
  const encaminhados = await importadosEncaminhados(importados.map(c => c.id));
  for (const card of importados) card.encaminhado = encaminhados.has(card.id);
  const total = colunas.reduce((n,c) => n + c.total, 0);
  const fechados = colunas.find(c => c.key === "fechado")?.total ?? 0;
  const ativos = colunas.filter(c => !["fechado", "perdido", "pos_venda"].includes(c.key)).reduce((n,c) => n+c.total,0);
  const conversao = total ? ((fechados / total) * 100).toFixed(1) : "0";
  const porEtapa = colunas.filter(c => c.total).map(c => ({ nome: c.label, cor: c.color, n: c.total }));
  const origens: Record<string, number> = Object.create(null);
  for (const c of contagens) origens[c.origem] = (origens[c.origem] ?? 0) + Number(c.quantidade);
  const porOrigem = Object.entries(origens).sort((a,b) => b[1] - a[1]);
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

      <nav aria-label="Carteira" className="flex gap-3">
        <Link className="text-verde underline" aria-current={!arquivado ? "page" : undefined} href={link("", false)}>Carteira</Link>
        <Link className="text-verde underline" aria-current={arquivado ? "page" : undefined} href={link("", true)}>Arquivados</Link>
      </nav>
      <div className="flex flex-wrap gap-2">
        <Link href={link("", arquivado)} className={`px-3 py-1.5 rounded-md text-sm border ${!origem ? "bg-arini text-white border-arini" : "bg-white hover:bg-muted"}`}>Todas as origens</Link>
        {porOrigem.map(([o]) => (
          <Link key={o} href={link(o, arquivado)} className={`px-3 py-1.5 rounded-md text-sm border ${origem === o ? "bg-arini text-white border-arini" : "bg-white hover:bg-muted"}`}>{ORIGENS_LEAD[o] ?? o}</Link>
        ))}
      </div>

      <div className="grid md:grid-cols-4 gap-4">
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Total leads</div><div className="text-2xl text-arini font-semibold">{total}</div></CardContent></Card>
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
        <CardContent><LeadsKanban colunas={colunas} podeMover={!perfil.somenteLeitura} /></CardContent>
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
