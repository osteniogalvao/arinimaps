import { soCaptacoesProprias } from "@/lib/crm2/acesso-captacao";
import Link from "next/link";
import { exigirCrm2 } from "@/lib/crm2/sessao";
import { listarImoveis } from "@/lib/crm2/imoveis";
import { Button } from "@/components/crm2/ui/button";
import { Card, CardContent } from "@/components/crm2/ui/card";
import { StatusBadge } from "@/components/crm2/StatusBadge";
import { formatCurrencyBRL, formatDateBR } from "@/lib/crm2/utils";
import { CATEGORY_LABELS, PROPERTY_TYPE_LABELS, STATUS_DA_ETAPA, STATUS_LABELS, type EtapaImovel } from "@/lib/crm2/tipos";
import { Plus, Search, Pencil } from "lucide-react";

export default async function CaptacaoListPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; type?: string; category?: string }> }) {
  const profile = await exigirCrm2(["operacoes", "administrativo", "captacao"]);
  const sp = await searchParams;
  const etapa = sp.status && sp.status in STATUS_LABELS ? (sp.status as EtapaImovel) : null;

  // no antigo o captador via só os seus; aqui, quem não é gestor vê os que captou/cadastrou
  const soMeus = soCaptacoesProprias(profile.setores) || (!profile.gestor && !profile.setores.includes("administrativo"));
  let list = await listarImoveis({
    status: etapa ? STATUS_DA_ETAPA[etapa] : undefined, q: sp.q, tipo: sp.type === "urbano" || sp.type === "rural" ? sp.type : undefined,
    captador: soMeus ? profile.id : undefined, limite: 300,
  });
  if (etapa) list = list.filter((p) => p.etapa === etapa);
  if (sp.type && sp.type !== "urbano" && sp.type !== "rural") list = list.filter((p) => p.tipoNegocios === sp.type);
  if (sp.category) list = list.filter((p) => p.categoria === sp.category);

  const stats = {
    total: list.length,
    rascunho: list.filter((p) => p.etapa === "rascunho").length,
    aguardando: list.filter((p) => p.etapa.startsWith("aguardando")).length,
    publicado: list.filter((p) => p.etapa === "publicado").length,
    fechado: list.filter((p) => p.etapa === "vendido").length,
  };

  return (
    <div className="crm2 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-arini">Captação</h1>
          <p className="text-muted-foreground mt-1">Imóveis captados e em fluxo de aprovação.</p>
        </div>
        <Button asChild variant="gold">
          <Link href="/admin/captacao/novo"><Plus size={16} /> Nova captação</Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Total</div><div className="text-2xl text-arini font-semibold">{stats.total}</div></CardContent></Card>
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Rascunho</div><div className="text-2xl text-muted-foreground font-semibold">{stats.rascunho}</div></CardContent></Card>
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Aguardando</div><div className="text-2xl text-amber-600 font-semibold">{stats.aguardando}</div></CardContent></Card>
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Publicados</div><div className="text-2xl text-emerald-600 font-semibold">{stats.publicado}</div></CardContent></Card>
        <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">Fechados</div><div className="text-2xl text-gold-gradient font-semibold">{stats.fechado}</div></CardContent></Card>
      </div>

      <form className="grid md:grid-cols-5 gap-3 p-4 bg-muted/40 rounded-lg border">
        <div className="md:col-span-2 relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input name="q" placeholder="Buscar código, título, bairro…" defaultValue={sp.q}
            className="w-full h-10 pl-9 pr-3 rounded-md border bg-white text-sm" />
        </div>
        <select name="status" defaultValue={sp.status ?? ""} className="h-10 px-3 rounded-md border bg-white text-sm">
          <option value="">Todos os status</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select name="type" defaultValue={sp.type ?? ""} className="h-10 px-3 rounded-md border bg-white text-sm">
          <option value="">Todos os tipos</option>
          {Object.entries(PROPERTY_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select name="category" defaultValue={sp.category ?? ""} className="h-10 px-3 rounded-md border bg-white text-sm">
          <option value="">Todas categorias</option>
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Button type="submit" variant="gold" className="md:col-span-5">Filtrar</Button>
      </form>

      <div className="rounded-lg border bg-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Código</th>
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">Categoria</th>
              <th className="px-4 py-3">Cidade / Bairro</th>
              <th className="px-4 py-3">Valor</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Entrada</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">Nenhum imóvel encontrado.</td></tr>
            )}
            {list.map((p) => (
              <tr key={p.id} className="border-t hover:bg-muted/30">
                <td className="px-4 py-3 font-mono text-arini">{p.codigo}</td>
                <td className="px-4 py-3">{PROPERTY_TYPE_LABELS[p.tipoNegocios] ?? p.tipoNegocios}</td>
                <td className="px-4 py-3">{CATEGORY_LABELS[p.categoria] ?? p.categoria}</td>
                <td className="px-4 py-3">{p.cidade ?? "—"} {p.bairro && `· ${p.bairro}`}</td>
                <td className="px-4 py-3">{formatCurrencyBRL(p.valor)}</td>
                <td className="px-4 py-3"><StatusBadge status={p.etapa} /></td>
                <td className="px-4 py-3">{formatDateBR(p.created_at)}</td>
                <td className="px-4 py-3 text-right">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admin/captacao/${p.id}`}><Pencil size={14} /> Abrir</Link>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
