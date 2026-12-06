import Link from "next/link";
import { exigirEquipe } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";

export default async function AvisosOrigem({ searchParams }: PageProps<"/admin/notificacoes/anteriores">) {
  const user = await exigirEquipe();
  const db = supabaseAdmin();
  const { data: identidade, error } = await db
    .from("crm_identidades_negocios_confirmadas")
    .select("origem_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error("Falha ao consultar o vínculo com a imobiliária.");
  const pag = Math.max(1, Math.floor(Number((await searchParams).pagina) || 1));
  const setores = user.setores.map((s) =>
    s === "diretoria" ? "admin_central" : s === "locacao" ? "aluguel" : s,
  );
  const filtros = [];
  if (identidade) filtros.push(`usuario_origem.eq.${identidade.origem_id}`);
  if (setores.length) filtros.push(`and(usuario_origem.is.null,setor.in.(${setores.join(",")}))`);
  const r = filtros.length
    ? await db
        .from("crm_avisos_negocios")
        .select("origem_id,titulo,mensagem,lida,ocorrido_em", { count: "exact" })
        .or(filtros.join(","))
        .order("ocorrido_em", { ascending: false })
        .order("origem_id")
        .range((pag - 1) * 30, pag * 30 - 1)
    : { data: [], count: 0, error: null };
  if (r.error) throw new Error("Falha ao consultar o histórico de avisos.");
  return (
    <div className="max-w-3xl space-y-4">
      <CabecalhoPagina eyebrow="Notificações" titulo="Avisos anteriores da imobiliária" />
      {!identidade && (
        <p>Os avisos pessoais aparecem após a confirmação do vínculo com sua conta anterior.</p>
      )}
      {!r.data?.length && <p>Nenhum aviso disponível nesta página.</p>}
      <ul className="divide-y">
        {r.data?.map((a) => (
          <li key={a.origem_id} className="py-3">
            <strong>{a.titulo}</strong> ·{" "}
            {new Date(a.ocorrido_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
            <p className="whitespace-pre-wrap">{a.mensagem}</p>
          </li>
        ))}
      </ul>
      <nav className="flex gap-4">
        {pag > 1 && <Link href={`?pagina=${pag - 1}`}>Anterior</Link>}
        {pag * 30 < (r.count ?? 0) && <Link href={`?pagina=${pag + 1}`}>Próxima</Link>}
      </nav>
    </div>
  );
}
