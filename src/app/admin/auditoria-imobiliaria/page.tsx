import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirEquipe } from "@/lib/setores-servidor";
import { atorAtendimento, papelAtendimento } from "@/lib/atendimento";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";

const FONTES = {
  imobiliaria: "Imobiliária anterior",
  central: "Operação no Brasil",
  atendimento: "Atendimento anterior",
  transferencia: "Transferências",
  bot: "Entregas de bot",
  webhook: "Entregas de webhook",
};
export default async function AuditoriaImobiliaria({
  searchParams,
}: PageProps<"/admin/auditoria-imobiliaria">) {
  const user = await exigirEquipe();
  const gerencia = user.setores.some((s) => ["administrativo", "diretoria", "seguranca"].includes(s));
  const ator = await atorAtendimento();
  const gestorCaixa = ator?.ehArini && (await papelAtendimento(ator)) === "administrador";
  const fontes = Object.entries(FONTES).filter(([k]) =>
    ["imobiliaria", "central"].includes(k) ? gerencia : gestorCaixa,
  );
  if (!fontes.length) redirect("/admin?sem_acesso=administrativo");
  const sp = await searchParams;
  const origem = fontes.find(([k]) => k === sp.origem)?.[0] || fontes[0][0];
  const pag = Math.max(1, Math.floor(Number(sp.pagina) || 1));
  const inicio = (pag - 1) * 50;
  const db = supabaseAdmin();
  const consulta =
    origem === "central"
      ? db
          .from("audit_log")
          .select("id,ocorrido_em:created_at,acao,entidade,entidade_id", { count: "exact" })
          .in("entidade", [
            "properties",
            "property_media",
            "property_documents",
            "property_revisions",
            "crm_mkt_pautas",
            "imovel_fluxo_eventos",
            "crm_clientes_equipe",
            "crm_proprietarios_equipe",
          ])
          .order("created_at", { ascending: false })
          .order("id")
      : db
          .from("crm_auditoria_negocios")
          .select("id:origem_id,ocorrido_em,acao,entidade,entidade_id,setor,estado", { count: "exact" })
          .eq("classe", origem)
          .order("ocorrido_em", { ascending: false })
          .order("origem_id");
  const { data, error, count } = await consulta.range(inicio, inicio + 49);
  if (error) throw new Error("Falha ao consultar os eventos da auditoria.");
  return (
    <div className="space-y-4">
      <CabecalhoPagina eyebrow="Controle" titulo="Auditoria imobiliária" />
      <nav className="flex flex-wrap gap-4">
        {fontes.map(([k, v]) => (
          <Link key={k} className={origem === k ? "font-bold" : "text-verde underline"} href={`?origem=${k}`}>
            {v}
          </Link>
        ))}
      </nav>
      <p>
        {count ?? 0} eventos · Página {pag}
      </p>
      <div className="cartao overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              {["Data", "Ação", "Entidade", "Identificador", "Setor ou retorno"].map((t) => (
                <th key={t} className="p-3">
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.id} className="border-t">
                <td className="p-3">
                  {new Date(row.ocorrido_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                </td>
                <td>{row.acao}</td>
                <td>{row.entidade}</td>
                <td className="font-mono">{String(row.entidade_id ?? "").slice(0, 12)}</td>
                <td>
                  {"setor" in row ? String(row.setor ?? ("estado" in row ? (row.estado ?? "") : "")) : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav className="flex gap-4">
        {pag > 1 && <Link href={`?origem=${origem}&pagina=${pag - 1}`}>Anterior</Link>}
        {inicio + 50 < (count ?? 0) && <Link href={`?origem=${origem}&pagina=${pag + 1}`}>Próxima</Link>}
      </nav>
    </div>
  );
}
