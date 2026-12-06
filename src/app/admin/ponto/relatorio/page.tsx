import { notFound } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { CAMPO_COMPACTO, TABELA, TABELA_CAIXA, TBODY, TD, TH, THEAD, TR } from "@/components/admin/estilos";
import { exigirEquipe } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerEmLotes } from "@/lib/supabase/lotes";
import { equipeDosSetores, setoresGeridos } from "@/lib/ponto-gestor";
import { diaSP, diasAbonados, espelhoPorPeriodo, horaSP, JORNADA_PADRAO, minutosEmHoras, periodoPonto } from "@/lib/ponto";

export default async function RelatorioPonto({ searchParams }: PageProps<"/admin/ponto/relatorio">) {
  const usuario = await exigirEquipe();
  const sp = await searchParams;
  const alvo = typeof sp.user === "string" ? sp.user : usuario.id;
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(alvo)) notFound();
  if (alvo !== usuario.id && !usuario.setores.includes("diretoria") &&
      !(await equipeDosSetores(await setoresGeridos(usuario.id))).has(alvo)) notFound();
  const hoje = diaSP(new Date());
  const inicio = typeof sp.inicio === "string" ? sp.inicio : hoje.slice(0,7) + "-01";
  const fim = typeof sp.fim === "string" ? sp.fim : hoje;
  const form = <form className="flex flex-wrap items-end gap-3" method="get">
    <input type="hidden" name="user" value={alvo}/>
    <label>De<input type="date" required name="inicio" defaultValue={inicio} className={CAMPO_COMPACTO + " block"}/></label>
    <label>Até<input type="date" required name="fim" defaultValue={fim} className={CAMPO_COMPACTO + " block"}/></label>
    <button className="btn-contorno px-4 py-2">Consultar</button>
  </form>;
  if (!periodoPonto(inicio, fim)) return <div className="space-y-5"><CabecalhoPagina eyebrow="Ponto" titulo="Relatório por período"/>{form}<p role="alert">Escolha um intervalo válido de até 366 dias.</p></div>;
  const admin = supabaseAdmin();
  // Busca também as bordas UTC. A data civil de cada marcação é definida em São Paulo.
  const deUTC = inicio + "T00:00:00Z";
  const ateUTC = new Date(Date.parse(fim + "T00:00:00Z") + 2 * 86_400_000).toISOString();
  const [perfil, jornada, marcacoes, ajustes] = await Promise.all([
    admin.from("profiles").select("nome").eq("user_id", alvo).in("role", ["admin_central", "analista_arini"]).maybeSingle(),
    admin.from("ponto_jornadas").select("carga_diaria_min, intervalo_min, dias_semana, entrada_prevista, tolerancia_min").eq("user_id", alvo).maybeSingle(),
    lerEmLotes((de, ate) => admin.from("ponto_marcacoes").select("id, nsr, marcado_em, origem").eq("user_id", alvo)
      .gte("marcado_em", deUTC).lt("marcado_em", ateUTC).order("marcado_em").order("id").range(de, ate), { maximo: Infinity }),
    lerEmLotes((de, ate) => admin.from("ponto_ajustes").select("tipo, data, data_fim, marcacao_id").eq("user_id", alvo).eq("status", "aprovado")
      .order("id").range(de, ate), { maximo: Infinity }),
  ]);
  if (perfil.error || jornada.error || marcacoes.error || ajustes.error) return <p role="alert">Não foi possível carregar o relatório completo. Tente novamente.</p>;
  if (!perfil.data) notFound();
  const desconsideradas = new Set(ajustes.data.filter((a) => a.tipo === "desconsiderar").map((a) => String(a.marcacao_id)));
  const dias = espelhoPorPeriodo(inicio, fim, marcacoes.data, jornada.data ?? JORNADA_PADRAO, desconsideradas, diasAbonados(ajustes.data));
  const soma = (campo: "trabalhado" | "previsto" | "saldo") => minutosEmHoras(dias.reduce((total, dia) => total + dia[campo], 0));
  return <div className="space-y-6"><CabecalhoPagina eyebrow="Ponto" titulo="Relatório por período" subtitulo={perfil.data.nome || "Colaborador"}/>
    {form}
    <p>Trabalhado <strong>{soma("trabalhado")}</strong> · Previsto <strong>{soma("previsto")}</strong> · Saldo <strong>{soma("saldo")}</strong></p>
    <div className={TABELA_CAIXA}><table className={TABELA}>
      <thead className={THEAD}><tr>{["Dia","Marcações","Trabalhado","Previsto","Saldo","Observação"].map((titulo) => <th key={titulo} className={TH}>{titulo}</th>)}</tr></thead>
      <tbody className={TBODY}>{dias.map((d) => <tr key={d.data} className={TR}>
        <td className={TD}>{d.data.split("-").reverse().join("/")}</td><td className={TD}>{d.marcacoes.map((m) => horaSP(m.marcado_em)).join(" · ") || "—"}</td>
        <td className={TD}>{minutosEmHoras(d.trabalhado)}</td><td className={TD}>{minutosEmHoras(d.previsto)}</td><td className={TD}>{minutosEmHoras(d.saldo)}</td>
        <td className={TD}>{d.abonado ? "Dia abonado" : d.incompleto ? "Marcação incompleta" : "—"}</td></tr>)}
      {!dias.length && <tr><td colSpan={6} className={TD}>Nenhum dia concluído no período.</td></tr>}</tbody>
    </table></div>
  </div>;
}
