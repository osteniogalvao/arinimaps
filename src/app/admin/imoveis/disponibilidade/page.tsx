import Link from "next/link";
import { Search } from "lucide-react";
import { exigirCrm2 } from "@/lib/crm2/sessao";
import { listarImoveis } from "@/lib/crm2/imoveis";
import { StatusBadge } from "@/components/crm2/StatusBadge";
import { Button } from "@/components/crm2/ui/button";
import { formatCurrencyBRL, formatDateBR } from "@/lib/crm2/utils";
import { CATEGORY_LABELS, PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";

/** "Administrativo" do CRM antigo: visão completa de todos os imóveis. */
export default async function ImoveisCrm2({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await exigirCrm2(["operacoes", "administrativo"]);
  const q = ((await searchParams).q ?? "").trim();
  const list = await listarImoveis({ q, limite: 300 });
  return (
    <div className="crm2 space-y-6">
      <div>
        <h1 className="font-display text-3xl text-arini">Imóveis</h1>
        <p className="text-muted-foreground mt-1">Visão completa de todos os imóveis. Clique na linha para abrir a ficha; de lá dá para editar.</p>
      </div>
      <form className="flex gap-2 max-w-xl">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input name="q" defaultValue={q} placeholder="Buscar por código, imóvel ou bairro…" className="w-full h-10 pl-9 pr-3 rounded-md border bg-white text-sm" />
        </div>
        <Button type="submit" variant="gold">Buscar</Button>
      </form>
      <div className="rounded-lg border bg-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr><th className="px-4 py-3">Código</th><th className="px-4 py-3">Imóvel</th><th className="px-4 py-3 hidden md:table-cell">Categoria</th><th className="px-4 py-3">Valor</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 hidden md:table-cell">Entrada</th></tr>
          </thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">Sem imóveis.</td></tr>}
            {list.map((p) => (
              <tr key={p.id} className="border-t hover:bg-muted/30">
                <td className="px-4 py-3 font-mono whitespace-nowrap"><Link href={`/admin/captacao/${p.id}`} className="hover:text-gold-dark">{p.codigo}</Link></td>
                <td className="px-4 py-3">
                  <Link href={`/admin/captacao/${p.id}`} className="font-medium text-arini hover:text-gold-dark">{p.titulo || PROPERTY_TYPE_LABELS[p.tipoNegocios] || p.tipoNegocios}</Link>
                  <div className="text-xs text-muted-foreground">{[p.bairro, p.cidade].filter(Boolean).join(" · ")}</div>
                </td>
                <td className="px-4 py-3 hidden md:table-cell">{CATEGORY_LABELS[p.categoria] ?? p.categoria}</td>
                <td className="px-4 py-3 whitespace-nowrap">{formatCurrencyBRL(p.valor)}</td>
                <td className="px-4 py-3"><StatusBadge status={p.etapa} /></td>
                <td className="px-4 py-3 whitespace-nowrap hidden md:table-cell">{formatDateBR(p.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
