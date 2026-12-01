import { supabaseAdmin } from "@/lib/supabase/admin";
import { ETAPAS, ETAPA_LABEL, LEAD_ORIGEM_LABEL } from "@/lib/funil";
import { formatBRL } from "@/lib/format";
import { exigirSetor } from "@/lib/setores-servidor";
import {
  CircleDollarSign, Filter, Hourglass, Percent, Receipt, TrendingDown, TrendingUp, Wallet,
} from "lucide-react";
import { CabecalhoPagina, Estatistica } from "@/components/ui/Pagina";
import { Secao } from "@/components/admin/Painel";
import { lerEmLotes } from "@/lib/supabase/lotes";
import Link from "next/link";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { dataBR } from "@/components/admin/Painel";

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Relatório financeiro por período (tela "Relatórios" do CRM da Arini
 * Negócios): entradas e saídas pagas vêm dos lançamentos, despesas previstas
 * são as aprovadas ou pendentes que vencem no período, fechamentos são as
 * vendas registradas, e os gastos saem agrupados por centro de custo.
 */
async function lerPeriodo(de: string, ate: string) {
  const admin = supabaseAdmin();
  const [lanc, previstas, vendas] = await Promise.all([
    lerEmLotes<{ valor: number; natureza: string; centro: { nome: string } | null }>((i, f) =>
      admin.from("lancamentos_contabeis").select("valor, natureza, centro:centros_custo(nome)")
        .eq("estornado", false).gte("data", de).lte("data", ate).order("id").range(i, f) as never, { maximo: Infinity }),
    lerEmLotes<{ valor: number }>((i, f) =>
      admin.from("despesas").select("valor").in("status", ["pendente", "aprovada"])
        .gte("vencimento", de).lte("vencimento", ate).order("id").range(i, f) as never, { maximo: Infinity }),
    lerEmLotes<{ valor_final: number }>((i, f) =>
      admin.from("vendas_oficiais").select("valor_final").gte("data_venda", de).lte("data_venda", ate).order("id").range(i, f) as never, { maximo: Infinity }),
  ]);
  const erro = !!(lanc.error || previstas.error || vendas.error);
  let entradas = 0, saidas = 0;
  const porCentro = new Map<string, number>();
  for (const l of lanc.data) {
    const v = Number(l.valor ?? 0);
    if (l.natureza === "entrada") entradas += v;
    else if (l.natureza === "saida") {
      saidas += v;
      const nome = l.centro?.nome ?? "Sem centro de custo";
      porCentro.set(nome, (porCentro.get(nome) ?? 0) + v);
    }
  }
  return {
    erro, entradas, saidas, saldo: entradas - saidas,
    previstas: previstas.data.reduce((s, d) => s + Number(d.valor ?? 0), 0),
    fechamentos: vendas.data.length,
    volume: vendas.data.reduce((s, v) => s + Number(v.valor_final ?? 0), 0),
    porCentro: [...porCentro.entries()].sort((a, b) => b[1] - a[1]),
  };
}

type Kpis = {
  oportunidades_por_etapa: Record<string, number>;
  vendas_total: number;
  comissoes_por_status: Record<string, number>;
  faturas_por_status: Record<string, number>;
  leads_por_origem: Record<string, number>;
};

/**
 * Indicadores somados no banco (fn_relatorio_kpis, migration 0063). Sem a
 * função (migration não aplicada), lê as colunas em lotes e soma aqui — nunca
 * a tabela inteira num pedido só, que o PostgREST corta em 1000 linhas.
 */
async function lerKpis(): Promise<Kpis> {
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("fn_relatorio_kpis");
  if (!error && data) return data as Kpis;

  const [opps, vendas, comissoes, faturas, leads] = await Promise.all([
    lerEmLotes<{ etapa: string }>((de, ate) => admin.from("oportunidades_oficiais").select("etapa").order("id").range(de, ate)),
    lerEmLotes<{ valor_final: number }>((de, ate) => admin.from("vendas_oficiais").select("valor_final").order("id").range(de, ate)),
    lerEmLotes<{ valor: number; status: string }>((de, ate) => admin.from("comissoes_oficiais").select("valor, status").order("id").range(de, ate)),
    lerEmLotes<{ valor: number; status: string }>((de, ate) => admin.from("invoices").select("valor, status").order("id").range(de, ate)),
    lerEmLotes<{ origem: string }>((de, ate) => admin.from("leads_oficiais").select("origem").order("id").range(de, ate)),
  ]);
  const contar = (linhas: Record<string, unknown>[], campo: string) => {
    const m: Record<string, number> = {};
    for (const l of linhas) { const k = String(l[campo] ?? "direto"); m[k] = (m[k] ?? 0) + 1; }
    return m;
  };
  const somar = (linhas: { valor: number; status: string }[]) => {
    const m: Record<string, number> = {};
    for (const l of linhas) m[l.status] = (m[l.status] ?? 0) + Number(l.valor);
    return m;
  };
  return {
    oportunidades_por_etapa: contar(opps.data, "etapa"),
    vendas_total: vendas.data.reduce((s, v) => s + Number(v.valor_final), 0),
    comissoes_por_status: somar(comissoes.data),
    faturas_por_status: somar(faturas.data),
    leads_por_origem: contar(leads.data, "origem"),
  };
}

export default async function AdminRelatorios({ searchParams }: PageProps<"/admin/relatorios">) {
  await exigirSetor("diretoria");
  const sp = await searchParams;
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const de = typeof sp.de === "string" && DATA.test(sp.de) ? sp.de : hoje.slice(0, 8) + "01";
  const ate = typeof sp.ate === "string" && DATA.test(sp.ate) ? sp.ate : hoje;
  const [kpis, per] = await Promise.all([lerKpis(), lerPeriodo(de, ate)]);

  const porEtapa = new Map<string, number>(Object.entries(kpis.oportunidades_por_etapa).map(([k, v]) => [k, Number(v)]));
  const totalOpps = [...porEtapa.values()].reduce((s, n) => s + n, 0);
  const fechadas = (porEtapa.get("fechado") ?? 0) + (porEtapa.get("pos_venda") ?? 0);
  const perdidas = porEtapa.get("perdido") ?? 0;
  const conversao = totalOpps ? ((fechadas / totalOpps) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "0";

  const somaVendas = Number(kpis.vendas_total ?? 0);
  const somaComissao = (st: string[]) => st.reduce((s, k) => s + Number(kpis.comissoes_por_status[k] ?? 0), 0);
  const somaFaturas = (st: string[]) => st.reduce((s, k) => s + Number(kpis.faturas_por_status[k] ?? 0), 0);

  const porOrigem = new Map<string, number>(Object.entries(kpis.leads_por_origem).map(([k, v]) => [k, Number(v)]));

  const maxEtapa = Math.max(1, ...[...porEtapa.values()]);

  return (
    <div className="space-y-10 md:space-y-12">
      <CabecalhoPagina eyebrow="Diretoria" titulo="Relatórios"
        subtitulo="Relatório financeiro por período e indicadores gerais da empresa: funil, vendas, comissões e mensalidades." />

      <Secao titulo="Relatório financeiro do período">
        <div className="space-y-4">
          <form className="cartao flex flex-wrap items-end gap-3 p-4 text-sm">
            <label className="text-xs text-texto-2">De<input type="date" name="de" defaultValue={de} className={CAMPO_COMPACTO + " mt-1 block"} /></label>
            <label className="text-xs text-texto-2">Até<input type="date" name="ate" defaultValue={ate} className={CAMPO_COMPACTO + " mt-1 block"} /></label>
            <button className="btn-verde px-4 py-2">Gerar relatório</button>
            <Link href="?" className="px-2 py-2 text-texto-2 hover:text-texto">Mês atual</Link>
            <span className="ml-auto text-texto-2">Período: <strong className="text-texto">{dataBR(de)} a {dataBR(ate)}</strong></span>
          </form>
          {per.erro && <p className="cartao p-4 text-sm text-alerta" role="alert">Parte dos dados do período não carregou. Tente de novo.</p>}
          <div className="grid gap-4 grid-cols-2 lg:grid-cols-5">
            {[
              { l: "Entradas", v: formatBRL(per.entradas), i: TrendingUp },
              { l: "Saídas (pagas)", v: formatBRL(per.saidas), i: TrendingDown },
              { l: "Saldo do período", v: formatBRL(per.saldo), i: Wallet },
              { l: "Despesas previstas", v: formatBRL(per.previstas), i: Hourglass },
              { l: `Fechamentos (${per.fechamentos})`, v: formatBRL(per.volume), i: CircleDollarSign },
            ].map((c) => (
              <Estatistica key={c.l} icone={c.i} valor={<span className="tabular-nums text-[1.4rem] md:text-2xl">{c.v}</span>} rotulo={c.l} />
            ))}
          </div>
          <div className="cartao p-6 text-[0.95rem]">
            <p className="mb-2 font-semibold text-texto">Gastos por tipo (centro de custo)</p>
            {per.porCentro.map(([nome, v]) => (
              <p key={nome} className="flex justify-between gap-3 border-b border-linha py-2.5 last:border-0">
                <span className="text-texto-2">{nome}</span>
                <span className="font-semibold tabular-nums text-texto">{formatBRL(v)}</span>
              </p>
            ))}
            {!per.porCentro.length && <p className="py-4 text-center text-texto-2">Sem gastos pagos no período.</p>}
          </div>
        </div>
      </Secao>

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        {[
          { l: "Oportunidades", v: String(totalOpps), i: Filter },
          { l: "Conversão em venda", v: `${conversao}%`, i: Percent },
          { l: "Volume vendido (VGV)", v: formatBRL(somaVendas), i: TrendingUp },
          { l: "Comissão recebida", v: formatBRL(somaComissao(["paga", "conciliada"])), i: CircleDollarSign },
          { l: "Comissão a receber", v: formatBRL(somaComissao(["registrada", "cobrada"])), i: Wallet },
          { l: "Mensalidades recebidas", v: formatBRL(somaFaturas(["paga"])), i: Receipt },
          { l: "Mensalidades em aberto", v: formatBRL(somaFaturas(["aberta", "vencida"])), i: Hourglass },
          { l: "Oportunidades perdidas", v: String(perdidas), i: TrendingDown },
        ].map((c) => (
          <Estatistica key={c.l} icone={c.i} valor={<span className="tabular-nums text-[1.6rem] md:text-3xl">{c.v}</span>} rotulo={c.l} />
        ))}
      </div>

      <div className="grid gap-10 lg:gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Secao titulo="Funil por etapa">
          <div className="cartao p-6 space-y-3">
            {[...ETAPAS, "perdido"].map((e) => {
              const n = porEtapa.get(e) ?? 0;
              return (
                <div key={e} className="grid grid-cols-[8rem_1fr_2.5rem] sm:grid-cols-[11rem_1fr_3rem] items-center gap-4 text-[0.95rem]">
                  <span className="truncate text-texto-2">{ETAPA_LABEL[e]}</span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-superficie-2">
                    <div className={`h-full rounded-full ${e === "perdido" ? "bg-critico/70" : "bg-verde"}`}
                      style={{ width: `${(n / maxEtapa) * 100}%` }} />
                  </div>
                  <span className="lp-display text-right text-lg leading-none tabular-nums text-texto">{n}</span>
                </div>
              );
            })}
          </div>
        </Secao>

        <Secao titulo="Leads por origem">
          <div className="cartao p-6 text-[0.95rem]">
            {[...porOrigem.entries()].map(([origem, n]) => (
              <p key={origem} className="flex justify-between gap-3 border-b border-linha py-2.5 last:border-0">
                <span className="text-texto-2">{LEAD_ORIGEM_LABEL[origem] ?? origem}</span>
                <span className="font-semibold tabular-nums text-texto">{n}</span>
              </p>
            ))}
            {!porOrigem.size && <p className="py-4 text-center text-texto-2">Sem leads ainda.</p>}
          </div>
        </Secao>
      </div>
    </div>
  );
}
