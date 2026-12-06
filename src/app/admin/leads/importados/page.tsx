import Link from "next/link";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { CAMPO_COMPACTO, TD, TH, TR } from "@/components/admin/estilos";
import { LEAD_STAGES } from "@/lib/crm2/tipos";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";

const POR_PAGINA = 40;

export default async function LeadsImportados({ searchParams }: PageProps<"/admin/leads/importados">) {
  const usuario = await exigirSetor("comercial", "administrativo", "recepcao");
  const params = await searchParams;
  const busca = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const etapa = LEAD_STAGES.find(s => s.key === params.etapa)?.key;
  const pagina = Math.min(100000, Math.max(1, parseInt(String(params.pagina), 10) || 1));
  let lista = supabaseAdmin().from("crm_antigo_registros")
    .select("id_antigo,dados,criado_em_antigo,crm_item_id,oportunidade_id", { count: "exact" }).eq("tabela", "leads");
  if (busca) {
    // ilike em campo individual mantém o texto digitado fora da sintaxe de or() do PostgREST.
    const campo = busca.includes("@") ? "email" : /^[+\d ()-]+$/.test(busca) ? "whatsapp" : "nome";
    const termo = busca.replace(/[\\%_]/g, "\\$&");
    if (campo === "whatsapp") {
      const numeros = busca.replace(/\D/g, "");
      if (numeros) {
        const padrao = `*${numeros.split("").join("*")}*`;
        lista = lista.or(`dados->>telefone.ilike.${padrao},dados->>whatsapp.ilike.${padrao}`);
      }
    } else lista = lista.ilike(`dados->>${campo}`, `%${termo}%`);
  }
  if (etapa) lista = lista.eq("dados->>stage", etapa);
  const { data, count, error } = await lista.order("criado_em_antigo", { ascending: false, nullsFirst: false })
    .order("id_antigo").range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);
  const href = (p: number) => `/admin/leads/importados?${new URLSearchParams({ q: busca, etapa: etapa ?? "", pagina: String(p) })}`;
  return <div className="space-y-5">
    <CabecalhoPagina eyebrow="Comercial" titulo="Leads importados" subtitulo="Consulte o histórico, acompanhe a qualificação e vincule o interessado a um imóvel." />
    <form className="flex flex-wrap gap-2" action="/admin/leads/importados">
      <input name="q" defaultValue={busca} aria-label="Buscar por nome, e-mail ou telefone" placeholder="Nome, e-mail ou telefone" className={CAMPO_COMPACTO} />
      <select aria-label="Etapa no CRM anterior" name="etapa" defaultValue={etapa ?? ""} className={CAMPO_COMPACTO}>
        <option value="">Todas as etapas anteriores</option>
        {LEAD_STAGES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      <button className="lp-btn lp-btn-verde">Buscar</button>
    </form>
    {error ? <p role="alert">Não foi possível consultar os leads importados.</p> : <>
      <p>{count ?? 0} registro(s) encontrado(s)</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr><th className={TH}>Interessado</th><th className={TH}>Contato</th><th className={TH}>Etapa anterior</th><th className={TH}>Acompanhamento</th></tr></thead>
        <tbody>{data?.map(r => <tr key={r.id_antigo} className={TR}>
          <td className={TD}><Link href={`/admin/leads/importados/${r.id_antigo}`} className="font-semibold text-verde underline">{r.dados?.nome || "Abrir ficha"}</Link></td>
          <td className={TD}>{r.dados?.whatsapp || r.dados?.telefone || r.dados?.email || "—"}</td>
          <td className={TD}>{LEAD_STAGES.find(s => s.key === r.dados?.stage)?.label || "—"}</td>
          <td className={TD}>{r.oportunidade_id ? <Link href={usuario.setores.includes("comercial") ? `/admin/oportunidades/${r.oportunidade_id}` : `/admin/leads/importados/${r.id_antigo}`} className="text-verde underline">Oportunidade</Link>
            : r.crm_item_id ? <Link href={`/admin/crm/item/${r.crm_item_id}`} className="text-verde underline">Qualificação</Link> : "A trabalhar"}</td>
        </tr>)}</tbody>
      </table></div>
      <nav aria-label="Paginação dos leads" className="flex gap-4">
        {pagina > 1 && <Link href={href(pagina - 1)} className="text-verde underline">Anterior</Link>}
        {pagina * POR_PAGINA < (count ?? 0) && <Link href={href(pagina + 1)} className="text-verde underline">Próxima</Link>}
      </nav>
    </>}
  </div>;
}
