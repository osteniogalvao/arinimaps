import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirCrm2, isDiretoria } from "@/lib/crm2/sessao";
import { lerImovel } from "@/lib/crm2/imoveis";
import { StatusBadge } from "@/components/crm2/StatusBadge";
import { DocumentosImovel } from "@/components/crm2/DocumentosImovel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { formatCurrencyBRL } from "@/lib/crm2/utils";
import { PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";

/** Análise jurídica de um imóvel: documentos, conferência e situação. */
export default async function AnaliseJuridicaCrm2({ params }: { params: Promise<{ id: string }> }) {
  const profile = await exigirCrm2(["juridico", "operacoes"]);
  const { id } = await params;
  const p = await lerImovel(id);
  if (!p) notFound();
  const pode = profile.setores.includes("juridico") || profile.setores.includes("operacoes") || isDiretoria(profile);
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <Link href="/crm2/juridico" className="text-xs text-muted-foreground hover:text-arini">← Jurídico</Link>
        <div className="text-xs text-muted-foreground font-mono mt-2">{p.codigo}</div>
        <h1 className="font-display text-3xl text-arini">{p.titulo || PROPERTY_TYPE_LABELS[p.tipoNegocios]}</h1>
        <div className="mt-2 flex gap-2 items-center"><StatusBadge status={p.etapa} /><Link href={`/crm2/captacao/${p.id}`} className="text-sm text-arini hover:text-gold-dark">Ficha do imóvel →</Link></div>
      </div>
      <Card>
        <CardHeader><CardTitle>Resumo</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <div><div className="text-xs uppercase text-muted-foreground">Valor</div>{formatCurrencyBRL(p.valor)}</div>
          <div><div className="text-xs uppercase text-muted-foreground">Cidade</div>{[p.cidade, p.uf].filter(Boolean).join("/") || "—"}</div>
          <div><div className="text-xs uppercase text-muted-foreground">Proprietário</div>{p.proprietario ?? "—"}</div>
          <div><div className="text-xs uppercase text-muted-foreground">Exclusividade</div>{p.exclusividade ? "Sim" : "Não"}</div>
        </CardContent>
      </Card>
      <DocumentosImovel propertyId={p.id} podeConferir={pode} podeEnviar={pode} />
      <p className="text-xs text-muted-foreground">Situação: com a matrícula conferida e todos os documentos conferidos, o imóvel fica &quot;Aprovado&quot; no Jurídico. A captação só pode ser aprovada com a matrícula conferida.</p>
    </div>
  );
}
