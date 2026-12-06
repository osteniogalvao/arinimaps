import { redirecionarImovelAntigo } from "@/lib/imovel/origem-negocios";
import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2, isDiretoria } from "@/lib/crm2/sessao";
import { lerImovel } from "@/lib/crm2/imoveis";
import { StatusBadge } from "@/components/crm2/StatusBadge";
import { DocumentosImovel } from "@/components/crm2/DocumentosImovel";
import { DadosParecer } from "@/components/crm/DadosImobiliarios";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { formatCurrencyBRL } from "@/lib/crm2/utils";
import { PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";

/** Análise jurídica de um imóvel: documentos, conferência e situação. */
export default async function AnaliseJuridicaCrm2({ params }: { params: Promise<{ id: string }> }) {
  const profile = await exigirCrm2(["juridico", "operacoes", "administrativo"]);
  const { id } = await params;
  const p = await lerImovel(id);
  if (!p) return redirecionarImovelAntigo(id, profile, "juridico");
  const contratos = await supabaseAdmin().from("contratos_gerais").select("id,codigo,tipo,status").eq("property_id", id).order("created_at", {ascending:false});
  const pode = profile.setores.includes("juridico") || profile.setores.includes("operacoes") || isDiretoria(profile);
  return (
    <div className="crm2 space-y-6 max-w-4xl">
      <div>
        <Link href="/admin/juridico/imoveis" className="text-xs text-muted-foreground hover:text-arini">← Jurídico</Link>
        <div className="text-xs text-muted-foreground font-mono mt-2">{p.codigo}</div>
        <h1 className="font-display text-3xl text-arini">{p.titulo || PROPERTY_TYPE_LABELS[p.tipoNegocios]}</h1>
        <div className="mt-2 flex gap-2 items-center"><StatusBadge status={p.etapa} /><Link href={`/admin/captacao/${p.id}`} className="text-sm text-arini hover:text-gold-dark">Ficha do imóvel →</Link></div>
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
      <DadosParecer id={id} editar={!profile.somenteLeitura && (isDiretoria(profile) || profile.setores.includes("juridico"))} />
      <DocumentosImovel propertyId={p.id} podeConferir={pode && !profile.somenteLeitura} podeEnviar={pode && !profile.somenteLeitura} />
      <Card><CardHeader><CardTitle>Contratos deste imóvel</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
        {contratos.error ? <p role="alert">Falha ao ler os contratos.</p> : contratos.data?.length
          ? contratos.data.map((c)=><p key={c.id}><Link className="text-verde underline" href={`/admin/juridico/contratos/${c.id}`}>{c.codigo}</Link> · {c.tipo} · {c.status}</p>)
          : <p>Nenhum contrato vinculado.</p>}
      </CardContent></Card>
      <p className="text-xs text-muted-foreground">Conferência documental: com a matrícula conferida e todos os documentos conferidos, o imóvel fica &quot;Aprovado&quot; no Jurídico. A captação só pode ser aprovada com a matrícula conferida.</p>
    </div>
  );
}
