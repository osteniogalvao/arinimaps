import Link from "next/link";
import { Search, MapPin, Bed, Bath, Car, Maximize2, Pencil, ExternalLink } from "lucide-react";
import { exigirCrm2, isDiretoria } from "@/lib/crm2/sessao";
import { listarImoveis } from "@/lib/crm2/imoveis";
import { Card, CardContent } from "@/components/crm2/ui/card";
import { Badge } from "@/components/crm2/ui/badge";
import { Button } from "@/components/crm2/ui/button";
import { formatArea, formatCurrencyBRL } from "@/lib/crm2/utils";
import { CATEGORY_LABELS, PROPERTY_TYPE_LABELS, type EtapaImovel } from "@/lib/crm2/tipos";

// Disponibilidade mostrada no atendimento (sem expor o fluxo interno).
const DISPONIBILIDADE: Partial<Record<EtapaImovel, { label: string; className: string }>> = {
  publicado: { label: "Disponível", className: "bg-emerald-500 text-white" },
  reservado: { label: "Reservado", className: "bg-amber-500 text-white" },
  vendido: { label: "Vendido", className: "bg-rose-500 text-white" },
  aprovado_captacao: { label: "Em preparação", className: "bg-muted text-muted-foreground" },
  em_marketing: { label: "Em preparação", className: "bg-muted text-muted-foreground" },
  aguardando_aprovacao_marketing: { label: "Em preparação", className: "bg-muted text-muted-foreground" },
};

/** Consulta de imóveis do CRM antigo (balcão/telefone): só dados não sensíveis. */
export default async function ConsultaCrm2({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const profile = await exigirCrm2(["comercial", "marketing", "operacoes", "juridico", "financeiro", "administrativo", "recepcao"]);
  const q = ((await searchParams).q ?? "").trim();
  const podeEditar = isDiretoria(profile) || profile.setores.includes("operacoes");
  const list = (await listarImoveis({ q, status: ["aprovado", "publicado", "em_negociacao", "vendido"], limite: 100 }))
    .filter((p) => DISPONIBILIDADE[p.etapa]);

  return (
    <div className="crm2 space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-3xl text-arini">Consulta de imóveis</h1>
        <p className="text-muted-foreground mt-1">Informações básicas para atendimento: disponibilidade, tipo e região. Dados do proprietário e endereço completo não aparecem aqui.</p>
      </div>
      <form className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input name="q" placeholder="Buscar por código ou bairro…" defaultValue={q} className="w-full h-10 pl-9 pr-3 rounded-md border bg-white text-sm" />
        </div>
        <Button type="submit" variant="gold">Buscar</Button>
      </form>
      {list.length === 0 ? (
        <Card><CardContent className="py-16 text-center text-muted-foreground">{q ? "Nenhum imóvel encontrado para essa busca." : "Nenhum imóvel disponível."}</CardContent></Card>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {list.map((p) => {
            const disp = DISPONIBILIDADE[p.etapa]!;
            return (
              <Card key={p.id}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{p.codigo}</span>
                    <Badge className={`${disp.className} border-0`}>{disp.label}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{PROPERTY_TYPE_LABELS[p.tipoNegocios] ?? p.tipoNegocios}</Badge>
                    <Badge variant="gold">{CATEGORY_LABELS[p.categoria] ?? p.categoria}</Badge>
                  </div>
                  <div className="text-xl text-gold-gradient font-semibold">{formatCurrencyBRL(p.valor)}</div>
                  <div className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin size={14} className="text-gold-dark" />
                    {[p.bairro, p.cidade && `${p.cidade}${p.uf ? `/${p.uf}` : ""}`].filter(Boolean).join(" — ") || "Região não informada"}
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground pt-1">
                    {p.quartos != null && <span className="inline-flex items-center gap-1"><Bed size={13} /> {p.quartos}</span>}
                    {p.banheiros != null && <span className="inline-flex items-center gap-1"><Bath size={13} /> {p.banheiros}</span>}
                    {p.vagas != null && <span className="inline-flex items-center gap-1"><Car size={13} /> {p.vagas}</span>}
                    {p.area != null && <span className="inline-flex items-center gap-1"><Maximize2 size={13} /> {formatArea(p.area, p.tipo)}</span>}
                  </div>
                  <div className="flex gap-2 pt-2 border-t mt-2">
                    {p.etapa === "publicado" && <Button asChild variant="ghost" size="sm"><Link href={`/imovel/${p.codigo}`} target="_blank"><ExternalLink size={13} /> Ver no site</Link></Button>}
                    {podeEditar && <Button asChild variant="ghost" size="sm"><Link href={`/admin/captacao/${p.id}`}>Abrir</Link></Button>}
                    {podeEditar && <Button asChild variant="gold" size="sm"><Link href={`/admin/captacao/${p.id}/editar`}><Pencil size={13} /> Editar</Link></Button>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
