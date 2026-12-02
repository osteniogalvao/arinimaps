import Link from "next/link";
import { Building2, Users, FileCheck2, AlertTriangle, TrendingUp, Banknote } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2, isDiretoria } from "@/lib/crm2/sessao";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { formatCurrencyBRL, hojeBR } from "@/lib/crm2/utils";
import { etapaDoImovel, STATUS_LABELS, SETOR_LABEL, type EtapaImovel } from "@/lib/crm2/tipos";

/** Etapas do antigo que cada filtro de setor mostra. */
const ETAPAS_DO_SETOR: Record<string, EtapaImovel[]> = {
  operacoes: ["rascunho", "aguardando_aprovacao_captacao", "corrigir", "aprovado_captacao"],
  marketing: ["em_marketing", "aguardando_aprovacao_marketing", "publicado"],
};
const FILTROS = ["", "operacoes", "marketing", "juridico", "financeiro", "comercial"] as const;

/** Dashboard do CRM da Arini Negócios, com os números do Arini Brasil. */
export default async function DashboardCrm2({ searchParams }: { searchParams: Promise<{ error?: string; setor?: string }> }) {
  const profile = await exigirCrm2();
  const sp = await searchParams;
  const podeFiltrar = isDiretoria(profile) || profile.setores.includes("operacoes");
  const setor = (podeFiltrar && sp.setor) || "";
  const admin = supabaseAdmin();

  const [{ data: props }, { count: leadsAtivos }, { count: vencidas }, { data: vendas }] = await Promise.all([
    admin.from("properties").select("status, marketing_status").eq("demonstracao", false).limit(5000),
    admin.from("oportunidades_oficiais").select("id", { count: "exact", head: true }).not("etapa", "in", "(fechado,perdido,pos_venda)"),
    admin.from("despesas").select("id", { count: "exact", head: true }).in("status", ["pendente", "aprovada"]).lt("vencimento", hojeBR()),
    admin.from("vendas_oficiais").select("valor_final").gte("data_venda", hojeBR().slice(0, 8) + "01"),
  ]);

  const etapas = (props ?? []).map((p) => etapaDoImovel(p.status as string, p.marketing_status as string | null));
  const filtradas = ETAPAS_DO_SETOR[setor] ? etapas.filter((e) => ETAPAS_DO_SETOR[setor].includes(e)) : etapas;
  const esperando = etapas.filter((e) =>
    setor === "operacoes" ? e === "aguardando_aprovacao_captacao"
      : setor === "marketing" ? e === "aguardando_aprovacao_marketing"
        : e === "aguardando_aprovacao_captacao" || e === "aguardando_aprovacao_marketing").length;
  const receitaMes = (vendas ?? []).reduce((s, r) => s + Number(r.valor_final || 0), 0);
  const contagem: Partial<Record<EtapaImovel, number>> = {};
  for (const e of etapas) contagem[e] = (contagem[e] ?? 0) + 1;
  const max = Math.max(1, ...Object.values(contagem).map(Number));
  const nomeSetor = profile.is_admin_central ? "Administração Central" : profile.setores.map((s) => SETOR_LABEL[s] ?? s).join(", ") || "Equipe";

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl text-arini">Dashboard</h1>
        <p className="text-muted-foreground mt-1">Olá, {profile.nome}. Setor: <span className="text-gold-dark font-medium">{nomeSetor}</span></p>
      </div>

      {sp.error === "forbidden" && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-900 text-sm">Você não tem permissão para acessar essa área.</div>
      )}

      {podeFiltrar && (
        <div className="flex flex-wrap gap-2">
          {FILTROS.map((s) => (
            <Link key={s} href={s ? `/crm2?setor=${s}` : "/crm2"}
              className={`px-3 py-1.5 rounded-md text-sm border ${setor === s ? "bg-arini text-white border-arini" : "bg-white hover:bg-muted"}`}>
              {s ? SETOR_LABEL[s] ?? s : "Todos os setores"}
            </Link>
          ))}
        </div>
      )}

      <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat icon={<Building2 />} label="Imóveis" value={filtradas.length} href="/crm2/captacao" />
        <Stat icon={<Users />} label="Leads ativos" value={leadsAtivos ?? 0} href="/crm2/leads" />
        <Stat icon={<FileCheck2 />} label="Aprovações pendentes" value={esperando} href="/crm2/aprovacoes" />
        <Stat icon={<AlertTriangle />} label="Contas vencidas" value={vencidas ?? 0} href="/crm2/financeiro-empresarial" />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><TrendingUp size={18} /> Fechamentos este mês</CardTitle></CardHeader>
          <CardContent>
            <div className="text-3xl font-semibold text-gold-gradient">{formatCurrencyBRL(receitaMes)}</div>
            <p className="text-sm text-muted-foreground mt-1">Soma das vendas registradas no mês corrente.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Banknote size={18} /> Atalhos</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Link href="/crm2/captacao/novo" className="block text-sm text-arini hover:text-gold-dark">→ Nova captação</Link>
            <Link href="/crm2/leads" className="block text-sm text-arini hover:text-gold-dark">→ Funil de leads</Link>
            <Link href="/crm2/aprovacoes" className="block text-sm text-arini hover:text-gold-dark">→ Inbox de aprovações</Link>
            <Link href="/crm2/financeiro-empresarial" className="block text-sm text-arini hover:text-gold-dark">→ Financeiro empresarial</Link>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Imóveis por etapa</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {etapas.length === 0 && <p className="text-sm text-muted-foreground">Sem imóveis cadastrados.</p>}
          {(Object.entries(contagem) as [EtapaImovel, number][]).map(([e, n]) => (
            <div key={e} className="flex items-center gap-3 text-sm">
              <div className="w-56 shrink-0 text-muted-foreground">{STATUS_LABELS[e]}</div>
              <div className="flex-1 bg-muted rounded-full h-3 overflow-hidden"><div className="bg-gold-dark h-3 rounded-full" style={{ width: `${(n / max) * 100}%` }} /></div>
              <div className="w-8 text-right font-medium">{n}</div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: number; href: string }) {
  return (
    <Link href={href} className="block rounded-lg border bg-card p-5 hover:shadow-md transition-all">
      <div className="text-gold-dark mb-3">{icon}</div>
      <div className="text-3xl font-display text-arini">{value}</div>
      <div className="text-xs uppercase tracking-wider text-muted-foreground mt-1">{label}</div>
    </Link>
  );
}
