import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirEquipe } from "@/lib/setores-servidor";
import { setorPorId } from "@/lib/setores";
import { formatBRL, STATUS_LABEL } from "@/lib/format";
import { atorAtendimento } from "@/lib/atendimento";
import { SETORES_CATALOGO } from "@/lib/crm2/acesso-captacao";
import { contar, Indicadores, Secao } from "@/components/admin/Painel";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { lerEmLotes } from "@/lib/supabase/lotes";
import MetricasSistema from "@/components/admin/MetricasSistema";
import BaterPonto from "@/components/ponto/BaterPonto";
import { diaSP, horaSP } from "@/lib/ponto";
import { ArrowRight, Building2, CircleAlert, FileCheck2, TrendingUp, Users } from "lucide-react";
import { imoveisEsperandoSetor } from "@/lib/imoveis-setor-servidor";
import type { SetorId } from "@/lib/setores";

/**
 * Abas por setor no topo, como no Dashboard do antigo ("Todos os setores, Captação,
 * Marketing, Jurídico, Financeiro, Recepção / Leads"). Cada aba filtra os números e
 * mostra o que está esperando aquele setor.
 */
const ABAS_SETOR: { id: SetorId | ""; rotulo: string; status?: string[] }[] = [
  { id: "", rotulo: "Todos os setores" },
  { id: "captacao", rotulo: "Captação", status: ["rascunho", "pendente", "em_analise", "correcao"] },
  { id: "marketing", rotulo: "Marketing", status: ["em_analise", "aprovado", "publicado"] },
  { id: "juridico", rotulo: "Jurídico", status: ["pendente", "em_analise"] },
  { id: "financeiro", rotulo: "Financeiro", status: ["publicado", "em_negociacao", "vendido"] },
  { id: "recepcao", rotulo: "Recepção / Leads", status: ["publicado", "em_negociacao"] },
];

/**
 * Dashboard do CRM Arini Brasil, no desenho do Dashboard do CRM da Arini
 * Negócios: quatro números no topo (imóveis, leads ativos, aprovações
 * pendentes, contas vencidas), fechamentos do mês, atalhos e imóveis por
 * etapa. Cada número abre a tela correspondente, se o setor da pessoa tem
 * acesso a ela.
 */

const FECHADAS = "(fechado,pos_venda,perdido)";
// ordem das etapas do imóvel, do cadastro à venda
const ETAPAS = ["rascunho", "pendente", "em_analise", "correcao", "aprovado", "publicado", "em_negociacao", "vendido", "suspenso", "inativo", "reprovado"];

export default async function PainelCrm({ searchParams }: PageProps<"/admin/painel-crm">) {
  const user = await exigirEquipe();
  const sp = await searchParams;
  const tem = (...setores: SetorId[]) => setores.some((s) => user.setores.includes(s));
  const podeFiltrar = tem("diretoria", "operacoes", "administrativo");
  const solicitado = sp.setor === "operacoes" ? "captacao" : sp.setor === "comercial" ? "recepcao" : sp.setor;
  const aba = ABAS_SETOR.find((a) => a.id === solicitado && podeFiltrar) ?? ABAS_SETOR[0];
  const fila = aba.id ? await imoveisEsperandoSetor(aba.id === "captacao" ? "operacoes" : aba.id) : null;
  const veLeads = tem("comercial", "administrativo", "recepcao");
  const veAprovacoes = tem("operacoes", "administrativo");
  const veFinanceiro = tem("financeiro", "administrativo");
  const consultaCatalogo = tem(...SETORES_CATALOGO);
  const admin = supabaseAdmin();

  const agora = new Date();
  const hoje = diaSP(agora);
  const mes = hoje.slice(0, 7) + "-01";
  const verMetricas = tem("diretoria", "seguranca");
  const verFechamentos = tem("financeiro", "comercial", "administrativo");

  // Ponto no Dashboard (áudio do Carlos, 28/11/2026: "o ponto não tá aí"): bater o ponto sem procurar no menu
  const desde = new Date(agora.getTime() - 36 * 3600_000).toISOString();
  const pontoHoje = await admin.from("ponto_marcacoes").select("marcado_em").eq("user_id", user.id).gte("marcado_em", desde).order("marcado_em")
    .then(({ data, error }) => error ? null : (data ?? []).filter((m) => diaSP(m.marcado_em) === hoje));

  const [imoveis, leads, analise, marketing, faturasVencidas, despesasVencidas, porEtapa, vendas, acessoCaixa] = await Promise.all([
    contar("properties", (q) => {
      const reais = q.eq("demonstracao", false);
      return (aba.id === "captacao" || aba.id === "marketing") && aba.status
        ? reais.in("status", aba.status) : reais.neq("status", "rascunho");
    }),
    contar("oportunidades_oficiais", (q) => q.not("etapa", "in", FECHADAS)),
    aba.id === "marketing" ? 0 : contar("properties", (q) => q.eq("demonstracao", false).in("status", ["pendente", "em_analise"])),
    aba.id === "captacao" ? 0 : contar("properties", (q) => q.eq("demonstracao", false).eq("marketing_status", "aguardando_aprovacao")),
    user.setores.includes("financeiro") ? contar("invoices", (q) => q.eq("status", "vencida")) : 0,
    veFinanceiro ? contar("despesas", (q) => q.in("status", ["pendente", "aprovada"]).lt("vencimento", hoje)) : 0,
    Promise.all(ETAPAS.map((st) => contar("properties", (q) => q.eq("demonstracao", false).eq("status", st)).then((n) => [st, n] as const))),
    verFechamentos
      ? lerEmLotes<{ valor_final: number }>((de, ate) =>
          admin.from("vendas_oficiais").select("valor_final").gte("data_venda", mes).order("id").range(de, ate))
      : Promise.resolve({ data: [] as { valor_final: number }[], error: null }),
    atorAtendimento(),
  ]);

  const etapas = porEtapa.filter(([st, n]) => n > 0 && (!aba.status || aba.status.includes(st)));
  const maior = Math.max(1, ...etapas.map(([, n]) => n));
  const fechadoMes = vendas.data.reduce((s, v) => s + Number(v.valor_final ?? 0), 0);
  const nomesSetores = user.role === "admin_central" ? "Diretoria (todos os setores)"
    : user.setores.map((s) => setorPorId(s)?.nome ?? s).join(", ") || "sem setor";

  const atalhos = [
    { href: "/admin/captacao/novo", rotulo: "Nova captação", ok: user.equipe_acesso !== "leitura" && tem("operacoes", "comercial", "administrativo", "captacao") },
    { href: "/admin/leads/quadro", rotulo: "Funil de leads", ok: veLeads },
    { href: "/admin/aprovacoes/imoveis", rotulo: "Aprovações de imóveis", ok: veAprovacoes },
    { href: "/admin/financeiro/empresarial", rotulo: "Financeiro empresarial", ok: veFinanceiro },
    { href: "/admin/consulta-imoveis/catalogo", rotulo: "Consultar imóveis", ok: consultaCatalogo },
    { href: "/admin/atendimento", rotulo: "Atendimento", ok: !!acessoCaixa },
  ].filter((a) => a.ok);

  return (
    <div className="space-y-10">
      <CabecalhoPagina eyebrow="CRM Arini Brasil" titulo="Dashboard"
        subtitulo={<>Olá, {(user.nome ?? "").split(" ")[0] || "equipe"}. Setor: <span className="text-ouro">{nomesSetores}</span></>} />

      {podeFiltrar && (
        <nav aria-label="Filtrar por setor" className="flex flex-wrap gap-2">
          {ABAS_SETOR.map((a) => (
            <Link key={a.id || "todos"} href={a.id ? `/admin/painel-crm?setor=${a.id}` : "/admin/painel-crm"}
              aria-current={a.id === aba.id ? "page" : undefined}
              className={"rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors " +
                (a.id === aba.id ? "border-verde bg-verde text-white" : "border-linha-forte text-texto-2 hover:border-verde hover:text-texto")}>
              {a.rotulo}
            </Link>
          ))}
        </nav>
      )}

      {fila && (
        <Secao titulo={`Esperando ${aba.rotulo === "Captação" ? "a aprovação" : "o " + aba.rotulo} (${fila.length})`}>
          {fila.length === 0 ? <p className="cartao p-6 text-texto-2">Nada esperando este setor.</p> : (
            <ul className="cartao divide-y divide-linha overflow-hidden">
              {fila.slice(0, 10).map((i) => (
                <li key={i.id}>
                  <Link href={tem("operacoes") ? `/admin/imoveis/${i.id}${aba.id === "juridico" ? "#documentos" : aba.id === "marketing" ? "#divulgacao" : "#decisao"}` : `/admin/captacao/${i.id}`}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-superficie-2">
                    <span className="min-w-0 flex-1 truncate font-medium text-texto">{i.titulo}</span>
                    <span className="text-xs text-texto-2">{i.codigo}</span>
                    <span className={"text-xs font-semibold " + (i.docsOk ? "text-verde" : "text-texto-2")}>{i.docsOk ? "Documento conferido" : "Documento a conferir"}</span>
                    <span className="text-xs text-texto-2">{i.fotos} foto(s)</span>
                    <ArrowRight className="size-4 text-verde" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Secao>
      )}

      {pontoHoje && <section className="cartao flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="text-sm text-texto-2">Meu ponto hoje</p>
          <p className="lp-display mt-1 text-xl text-texto">{pontoHoje.length ? pontoHoje.map((m) => horaSP(m.marcado_em)).join(" · ") : "Nenhuma marcação"}</p>
          <Link href="/admin/ponto" className="mt-1 inline-block text-sm text-verde underline">Espelho do mês e ajustes</Link>
        </div>
        <BaterPonto userId={user.id} proxima={pontoHoje.length % 2 === 0 ? "entrada" : "saída"} />
      </section>}

      <Indicadores itens={[
        // "Imóveis" contava todos os cadastrados (41) e abria a Consulta, que só lista os disponíveis (4):
        // o Carlos entendeu que eram 41 para aprovar (vídeo de 02/12/2026). Agora o rótulo diz o que é e abre a lista completa.
        { rotulo: "Imóveis cadastrados", valor: imoveis, icone: Building2, href: tem("operacoes") ? "/admin/imoveis" : tem("administrativo") ? "/admin/captacao" : undefined,
          nota: `${porEtapa.filter(([st]) => ["aprovado", "publicado", "em_negociacao"].includes(st) && (!(aba.id === "captacao" || aba.id === "marketing") || aba.status?.includes(st))).reduce((n, [, q]) => n + q, 0)} disponíveis para venda` },
        { rotulo: "Leads ativos", valor: leads, icone: Users, href: veLeads ? "/admin/leads/quadro" : undefined },
        { rotulo: "Aprovações pendentes", valor: analise + marketing, icone: FileCheck2, destaque: analise + marketing > 0,
          href: veAprovacoes ? "/admin/aprovacoes/imoveis" : undefined, nota: `${analise} anúncio(s) · ${marketing} no marketing` },
        ...(veFinanceiro ? [{ rotulo: "Despesas vencidas", valor: despesasVencidas, icone: CircleAlert, destaque: despesasVencidas > 0, href: "/admin/financeiro/empresarial?despesas=vencidas" }] : []),
        ...(tem("financeiro") ? [{ rotulo: "Faturas vencidas", valor: faturasVencidas, icone: CircleAlert, destaque: faturasVencidas > 0, href: "/admin/mensalidades" }] : []),
      ]} />

      <div className="grid gap-5 lg:grid-cols-2">
        {verFechamentos && (
          <section className="cartao p-6">
            <h2 className="flex items-center gap-2 font-semibold text-texto"><TrendingUp className="size-5 text-verde" /> Fechamentos este mês</h2>
            <p className="lp-display mt-4 text-4xl text-ouro tabular-nums">{formatBRL(fechadoMes)}</p>
            <p className="mt-1 text-sm text-texto-2">Soma das vendas registradas desde o dia 1º.</p>
          </section>
        )}
        <section className="cartao p-6">
          <h2 className="font-semibold text-texto">Atalhos</h2>
          <ul className="mt-3 space-y-2">
            {atalhos.map((a) => (
              <li key={a.href}>
                <Link href={a.href} className="inline-flex items-center gap-2 text-texto hover:text-ouro">
                  <ArrowRight className="size-4 text-verde" /> {a.rotulo}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <Secao titulo="Imóveis por etapa">
        <div className="cartao space-y-3 p-6">
          {etapas.length === 0 && <p className="text-texto-2">Nenhum imóvel cadastrado ainda.</p>}
          {etapas.map(([st, n]) => (
            <div key={st} className="grid grid-cols-[minmax(8rem,12rem)_1fr_3rem] items-center gap-4 text-sm">
              <span className="text-texto-2">{STATUS_LABEL[st] ?? st}</span>
              <span className="h-2 rounded-full bg-texto/10">
                <span className="block h-2 rounded-full bg-ouro" style={{ width: `${Math.max(3, (n / maior) * 100)}%` }} />
              </span>
              <span className="text-right font-semibold tabular-nums text-texto">{n}</span>
            </div>
          ))}
        </div>
      </Secao>

      {verMetricas && <MetricasSistema agora={agora.getTime()} />}
    </div>
  );
}
