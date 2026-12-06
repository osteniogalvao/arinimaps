import Link from "next/link";
import { exigirCrm2 } from "@/lib/crm2/sessao";
import { listarImoveis } from "@/lib/crm2/imoveis";
import { StatusBadge } from "@/components/crm2/StatusBadge";
import { Badge } from "@/components/crm2/ui/badge";
import { formatCurrencyBRL, formatDateBR } from "@/lib/crm2/utils";
import { CATEGORY_LABELS, PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";
import { FLUXO_STATUS } from "@/lib/fluxo-imovel";
import { AlertTriangle } from "lucide-react";

/**
 * Marketing do CRM antigo: o Marketing só "recebe" os imóveis que a captação
 * enviou (no Arini Brasil, marketing_status preenchido) e os publicados.
 */
export default async function MarketingListPage() {
  await exigirCrm2(["marketing", "operacoes", "administrativo"]);
  const todos = await listarImoveis({ status: ["aprovado", "publicado", "em_negociacao", "suspenso"], limite: 400 });
  const list = todos.filter((p) => p.marketing_status || p.status === "publicado");
  // "atrasado": enviado ao Marketing há mais de 7 dias e ainda sem material aprovado
  const limite = Date.now() - 7 * 86_400_000;
  const enviadoEm = (p: (typeof list)[number]) => (p.caracteristicas.__marketing_enviado_em as string | undefined) ?? p.updated_at;
  const atrasado = (p: (typeof list)[number]) => !!p.marketing_status && !["aprovado", "aguardando_aprovacao"].includes(p.marketing_status) && new Date(enviadoEm(p)).getTime() < limite;

  return (
    <div className="crm2 space-y-6">
      <div>
        <h1 className="font-display text-3xl text-arini">Marketing</h1>
        <Link href="/admin/marketing/producao" className="text-verde underline">Calendário, pautas e arquivos de produção</Link>
        <p className="text-muted-foreground mt-1">Imóveis disponíveis para configurar divulgação.</p>
      </div>
      <div className="rounded-lg border bg-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Código</th>
              <th className="px-4 py-3">Imóvel</th>
              <th className="px-4 py-3">Valor</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">Nenhum imóvel aprovado para marketing ainda.</td></tr>
            )}
            {list.map((p) => {
              const late = atrasado(p);
              return (
                <tr key={p.id} className={`border-t hover:bg-muted/30 ${late ? "bg-red-50" : ""}`}>
                  <td className="px-4 py-3 font-mono">{p.codigo}</td>
                  <td className="px-4 py-3">
                    {p.titulo || `${PROPERTY_TYPE_LABELS[p.tipoNegocios]} em ${p.cidade ?? "—"}`}
                    <div className="text-xs text-muted-foreground">{PROPERTY_TYPE_LABELS[p.tipoNegocios] ?? p.tipoNegocios} · {CATEGORY_LABELS[p.categoria] ?? p.categoria}</div>
                    <div className="text-xs text-muted-foreground">{[p.endereco, p.bairro, p.cidade, p.uf].filter(Boolean).join(", ") || "—"}</div>
                  </td>
                  <td className="px-4 py-3">{formatCurrencyBRL(p.valor)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={p.etapa} />
                      {p.marketing_status && <Badge variant="muted">{FLUXO_STATUS[p.marketing_status] ?? p.marketing_status}</Badge>}
                      {late && <Badge variant="danger" className="inline-flex items-center gap-1"><AlertTriangle size={12} /> Atrasado · desde {formatDateBR(enviadoEm(p))}</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/admin/marketing/imoveis/${p.id}`} className="text-arini hover:text-gold-dark text-xs font-semibold">Configurar →</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
