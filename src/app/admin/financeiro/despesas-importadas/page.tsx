import Link from "next/link";
import { CabecalhoPagina, Vazio } from "@/components/ui/Pagina";
import { Receipt } from "lucide-react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { formatBRLFinanceiro } from "@/lib/format";
import { somenteLeituraEquipe } from "@/lib/seguranca/equipe";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerEmLotes } from "@/lib/supabase/lotes";
import { conciliarDespesa } from "./acoes";

const AVISOS: Record<string, string> = {
  salva: "Conciliação registrada.", codigo: "Informe o código da despesa, por exemplo DP-000123.",
  vinculada: "Esta despesa do Brasil já foi vinculada a outro registro.",
  conferir: "Confira a situação na origem, o valor e o código. Se já existe uma despesa equivalente, vincule seu código.",
  invalida: "Seleção inválida.", falha: "Não foi possível concluir a conciliação. Atualize a página e tente novamente.",
};

export default async function DespesasImportadas({ searchParams }: PageProps<"/admin/financeiro/despesas-importadas">) {
  const user = await exigirSetor("financeiro", "administrativo");
  const podeCriar = !somenteLeituraEquipe(user);
  const podeConciliar = podeCriar && user.setores.includes("financeiro");
  const { aviso } = await searchParams;
  const admin = supabaseAdmin();
  const antigas = await lerEmLotes((de, ate) => admin.from("crm_antigo_registros")
    .select("id_antigo, dados, trazido_em, despesa:despesas(codigo,conta_bancaria_id)").eq("tabela", "expenses")
    .order("criado_em_antigo", { ascending: false }).order("id_antigo").range(de, ate), { maximo: Infinity });
  return <div className="space-y-5">
    <CabecalhoPagina eyebrow="Financeiro" titulo="Despesas importadas" subtitulo="Confira os registros da Arini Negócios. Vincule uma despesa já cadastrada, registre a conferência de um pagamento antigo ou encaminhe uma despesa em aberto para aprovação."
      acoes={<Link className="btn-contorno px-4 py-2" href="/admin/registros/despesas">Despesas do Brasil</Link>} />
    {typeof aviso === "string" && AVISOS[aviso] && <p role="status" className="cartao p-3 text-sm">{AVISOS[aviso]}</p>}
    {antigas.error ? <Vazio icone={Receipt} titulo="Não foi possível consultar as despesas importadas" texto="Verifique a conexão e a atualização do banco." /> :
      !antigas.data.length ? <p>Nenhuma despesa importada.</p> : <ul className="divide-y divide-linha rounded-xl border border-linha">
        {antigas.data.map((r) => {
          const d = r.dados as Record<string, unknown>;
          const paga = ["pago","paga"].includes(String(d.status)) || !!d.pago_em;
          const conta = r.despesa as unknown as { codigo: string; conta_bancaria_id: string | null } | null;
          const data = typeof d.vencimento === "string" ? d.vencimento.slice(0,10).split("-").reverse().join("/") : "sem vencimento";
          return <li key={r.id_antigo} className="space-y-2 p-4">
            <div className="flex flex-wrap justify-between gap-2"><strong>{String(d.descricao || d.fornecedor || "Despesa")}</strong><span>{formatBRLFinanceiro(Number(d.valor))}</span></div>
            <p className="text-sm text-texto-2">{[d.fornecedor, data, d.status, d.recorrencia === "mensal" ? "Mensal na origem" : null].filter(Boolean).map(String).join(" · ")}</p>
            {conta && !paga && d.conta_id && !conta.conta_bancaria_id ? <p className="text-sm">O registro antigo indica uma conta. Confira a conta brasileira antes de pagar.</p> : null}
            {r.trazido_em ? <p className="text-sm font-semibold">{conta ? "Vinculada a " + conta.codigo : "Pagamento antigo conferido"}</p> :
              <div className="flex flex-wrap gap-3">
                {(paga ? podeConciliar : podeCriar) && <form action={conciliarDespesa}><input type="hidden" name="id" value={r.id_antigo}/><button className="btn-contorno px-3 py-2 text-sm" name="acao" value={paga ? "conferir" : "criar"}>{paga ? "Conferir pagamento antigo" : "Criar despesa pendente"}</button></form>}
                {podeConciliar && <form action={conciliarDespesa} className="flex flex-wrap gap-1"><input type="hidden" name="id" value={r.id_antigo}/><input name="codigo" required placeholder="DP-000123" aria-label="Código da despesa existente" className={CAMPO_COMPACTO}/><button className="btn-contorno px-3 py-2 text-sm" name="acao" value="vincular">Vincular existente</button></form>}
              </div>}
          </li>;
        })}
      </ul>}
  </div>;
}
