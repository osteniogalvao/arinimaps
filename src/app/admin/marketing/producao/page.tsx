import Link from "next/link";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { FORMATOS } from "@/lib/producao-marketing";

export default async function Calendario({ searchParams }: PageProps<"/admin/marketing/producao">) {
  await exigirSetor("marketing", "administrativo", "operacoes");
  const { mes } = await searchParams;
  const filtro = typeof mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? mes : "";
  const admin = supabaseAdmin();
  const res = await admin
    .from("crm_mkt_pautas")
    .select("id,codigo_origem,prevista,situacao_origem,imovel:properties(codigo,titulo)")
    .order("prevista", { nullsFirst: false })
    .order("id");
  if (res.error) throw new Error("Não foi possível abrir as pautas.");
  const pag = Math.max(1, Number((await searchParams).pagina) || 1);
  let consulta = admin
    .from("crm_mkt_pecas")
    .select("id,pauta_id,dia,titulo,tipo,publicada", { count: "exact" })
    .eq("ocultada", false);
  if (filtro) {
    const [ano, numero] = filtro.split("-").map(Number);
    consulta = consulta
      .gte("dia", filtro + "-01")
      .lt("dia", new Date(Date.UTC(ano, numero, 1)).toISOString().slice(0, 10));
  }
  const pecas = await consulta
    .order("dia", { nullsFirst: false })
    .order("id")
    .range((pag - 1) * 50, pag * 50 - 1);
  if (pecas.error) throw new Error("Não foi possível abrir o calendário.");
  const pautas = res.data.map((row) => {
    const im = row.imovel as unknown as { codigo: string; titulo: string | null } | null;
    return { ...row, rotulo: im?.codigo ?? row.codigo_origem, titulo: im?.titulo };
  });
  const nomes = new Map(pautas.map((row) => [row.id, row.rotulo]));
  return (
    <div className="space-y-5">
      <CabecalhoPagina eyebrow="Marketing" titulo="Produção dos imóveis" />
      <section className="cartao space-y-3 p-5">
        <h2 className="font-semibold">Calendário de peças</h2>
        <form className="flex flex-wrap gap-3">
          <label>
            Mês <input type="month" name="mes" defaultValue={filtro} />
          </label>
          <button className="lp-btn lp-btn-verde">Filtrar</button>
          {filtro && <Link href="/admin/marketing/producao">Limpar filtro</Link>}
        </form>
        <ol className="divide-y">
          {pecas.data.map((p) => (
            <li key={p.id} className="py-2">
              <Link className="text-verde underline" href={`/admin/marketing/producao/${p.pauta_id}#pecas`}>
                {p.titulo || "Peça"} · {nomes.get(p.pauta_id)}
              </Link>
              <p className="text-sm">
                {p.dia || "Sem data"} · {FORMATOS[p.tipo as keyof typeof FORMATOS] ?? p.tipo} ·{" "}
                {p.publicada ? "Publicada" : "Planejada"}
              </p>
            </li>
          ))}
        </ol>
        {!pecas.data.length && <p>Nenhuma peça neste período.</p>}
        <nav className="flex gap-4">
          {pag > 1 && <Link href={`?mes=${filtro}&pagina=${pag - 1}`}>Anterior</Link>}
          {pag * 50 < (pecas.count ?? 0) && <Link href={`?mes=${filtro}&pagina=${pag + 1}`}>Próxima</Link>}
        </nav>
      </section>
      <section className="cartao space-y-3 p-5">
        <h2 className="font-semibold">Pautas por imóvel</h2>
        <ul className="divide-y">
          {pautas.map((p) => (
            <li key={p.id} className="py-2">
              <Link className="text-verde underline" href={`/admin/marketing/producao/${p.id}`}>
                {p.rotulo} {p.titulo}
              </Link>
              {p.prevista && <span> · {p.prevista}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
