import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { canalDoContatoRotulo, contatoRotulo, nomeSetor, PERFIL_LABEL, STATUS_LABEL } from "@/lib/atendimento-rotulos";
import { CANAIS, filtroContatos, lerContatos } from "@/lib/atendimento-contatos";
import NavAtendimento from "@/components/atendimento/NavAtendimento";
import DesbloquearContato from "@/components/atendimento/DesbloquearContato";
import { CAMPO_COMPACTO, TABELA, TABELA_CAIXA, TBODY, TD, TH, THEAD, TR } from "@/components/admin/estilos";

export const metadata = { title: "Contatos do atendimento" };

const FUSO = "America/Sao_Paulo";
/**
 * Contatos do atendimento (porte do CRM da Arini Negócios): uma linha por
 * pessoa que já falou com a empresa, juntando as conversas pelo telefone (ou
 * pela conta da rede social). Cada pessoa vê só os contatos das conversas que
 * já pode ver no atendimento.
 */
export default async function ContatosAtendimento({ searchParams }: PageProps<"/admin/atendimento/contatos">) {
  const { a, papel, triagem, diretoria } = await acessoAtendimento();
  const sp = await searchParams;
  const filtro = filtroContatos(sp);
  const { busca, canal, perfil } = filtro;
  const verBloqueados = sp.ver === "bloqueados" && triagem;
  const [{ contatos, error }, bloqueadosR] = await Promise.all([
    verBloqueados ? Promise.resolve({ contatos: [], error: null }) : lerContatos(a, papel, filtro),
    triagem ? supabaseAdmin().from("atendimento_bloqueados").select("telefone, nome, motivo, bloqueado_por, created_at").order("created_at", { ascending: false }).limit(500)
      : Promise.resolve({ data: null, error: null }),
  ]);
  const bloqueados = bloqueadosR.error ? null : bloqueadosR.data ?? [];
  const exportar = "/admin/atendimento/contatos/exportar?" + new URLSearchParams(Object.entries(filtro).filter(([, v]) => v) as [string, string][]).toString();
  const mostrados = contatos.slice(0, 300);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="lp-display text-2xl text-texto">Contatos</h1>
        <p className="text-sm text-texto-2">{contatos.length.toLocaleString("pt-BR")} contato(s){contatos.length > mostrados.length ? `, mostrando ${mostrados.length}` : ""}</p>
      </div>
      <NavAtendimento atual="contatos" triagem={triagem} diretoria={diretoria} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href="?" aria-current={!verBloqueados ? "page" : undefined}
          className={"rounded-full border px-4 py-1.5 " + (!verBloqueados ? "border-verde bg-verde/12 font-semibold" : "border-linha text-texto-2")}>Todos os contatos</Link>
        {triagem && (
          <Link href="?ver=bloqueados" aria-current={verBloqueados ? "page" : undefined}
            className={"rounded-full border px-4 py-1.5 " + (verBloqueados ? "border-verde bg-verde/12 font-semibold" : "border-linha text-texto-2")}>
            Bloqueados{bloqueados?.length ? ` (${bloqueados.length})` : ""}
          </Link>
        )}
        {!verBloqueados && <a href={exportar} className="btn-contorno ml-auto px-4 py-1.5">Exportar CSV</a>}
      </div>

      {verBloqueados ? (
        <div className={TABELA_CAIXA}>
          {bloqueados === null && <p className="p-4 text-sm text-ouro" role="alert">Falta rodar a migration 0185 no Supabase.</p>}
          <table className={TABELA}>
            <thead className={THEAD}><tr><th className={TH}>Contato</th><th className={TH}>Motivo</th><th className={TH}>Desde</th><th className={TH} /></tr></thead>
            <tbody className={TBODY}>
              {(bloqueados ?? []).map((b) => (
                <tr key={b.telefone} className={TR}>
                  <td className={TD}><span className="block font-medium">{b.nome || contatoRotulo(b.telefone)}</span><span className="text-xs text-texto-2">{canalDoContatoRotulo(b.telefone)} · {b.telefone}</span></td>
                  <td className={TD + " text-sm text-texto-2"}>{b.motivo ?? "—"}</td>
                  <td className={TD + " text-sm"}>{new Date(b.created_at).toLocaleDateString("pt-BR", { timeZone: FUSO })}</td>
                  <td className={TD + " text-right"}><DesbloquearContato telefone={b.telefone} /></td>
                </tr>
              ))}
              {bloqueados && !bloqueados.length && <tr><td colSpan={4} className="px-4 py-10 text-center text-texto-2">Nenhum contato bloqueado. Para bloquear, abra a conversa e use o painel do contato.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (<>

      <form className="cartao flex flex-wrap items-end gap-3 p-4 text-sm">
        <label className="min-w-56 flex-1 text-xs text-texto-2">Buscar
          <input name="q" defaultValue={busca} placeholder="Nome, telefone ou etiqueta…" className={CAMPO_COMPACTO + " mt-1 block w-full"} />
        </label>
        <label className="text-xs text-texto-2">Canal
          <select name="canal" defaultValue={canal} className={CAMPO_COMPACTO + " mt-1 block"}>
            <option value="">Todos</option>{CANAIS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs text-texto-2">Perfil
          <select name="perfil" defaultValue={perfil} className={CAMPO_COMPACTO + " mt-1 block"}>
            <option value="">Todos</option>
            {Object.entries(PERFIL_LABEL).filter(([k]) => !["analista_arini", "consulta"].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button className="btn-verde px-4 py-2">Filtrar</button>
        {(busca || canal || perfil) && <Link href="?" className="px-2 py-2 text-texto-2 hover:text-texto">Limpar</Link>}
      </form>

      {error && <p className="cartao p-4 text-sm text-alerta" role="alert">Falha ao carregar os contatos.</p>}

      <div className={TABELA_CAIXA}>
        <table className={TABELA}>
          <thead className={THEAD}>
            <tr><th className={TH}>Contato</th><th className={TH}>Perfil</th><th className={TH}>Etiquetas</th><th className={TH}>Última conversa</th><th className={TH + " text-right"}>Conversas</th><th className={TH} /></tr>
          </thead>
          <tbody className={TBODY}>
            {mostrados.map((c) => {
              const nome = c.nome || contatoRotulo(c.telefone);
              const u = c.ultima;
              return (
                <tr key={c.telefone} className={TR}>
                  <td className={TD}>
                    <span className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-verde/15 text-sm font-semibold text-verde">{nome.replace(/^\+/, "").trim()[0]?.toUpperCase() ?? "?"}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-texto">{nome}</span>
                        <span className="block text-xs text-texto-2">{canalDoContatoRotulo(c.telefone)}{canalDoContatoRotulo(c.telefone) === "WhatsApp" ? " · +" + c.telefone : ""}</span>
                      </span>
                    </span>
                  </td>
                  <td className={TD + " text-sm text-texto-2"}>{c.perfil_tipo ? PERFIL_LABEL[c.perfil_tipo] ?? c.perfil_tipo : "Cliente"}</td>
                  <td className={TD}><span className="flex flex-wrap gap-1">{c.etiquetas.slice(0, 4).map((e) => <span key={e} className="rounded-full bg-superficie-2 px-2 text-[11px]">#{e}</span>)}</span></td>
                  <td className={TD + " text-sm"}>
                    <span className="block text-texto">{new Date(u.ultima_mensagem_em).toLocaleString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                    <span className="block text-xs text-texto-2">{nomeSetor(u.setor)} · {STATUS_LABEL[u.status] ?? u.status}</span>
                  </td>
                  <td className={TD + " text-right tabular-nums"}>{c.conversas}{c.abertas ? <span className="block text-xs text-ouro">{c.abertas} aberta(s)</span> : null}</td>
                  <td className={TD + " text-right"}>
                    <Link href={`/admin/atendimento?${new URLSearchParams({ caixa: u.status === "resolvida" ? "resolvidas" : "todas", conversa: u.id })}`}
                      className="text-sm font-semibold text-verde hover:underline underline-offset-4">Abrir conversa</Link>
                  </td>
                </tr>
              );
            })}
            {!mostrados.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-texto-2">Nenhum contato encontrado.</td></tr>}
          </tbody>
        </table>
      </div>
      </>)}
    </div>
  );
}
