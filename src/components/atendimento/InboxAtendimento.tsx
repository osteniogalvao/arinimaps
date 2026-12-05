import Link from "next/link";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import ConversaAtendimento from "@/components/atendimento/ConversaAtendimento";
import ListaConversas from "@/components/atendimento/ListaConversas";
import MeuPerfilAtendimento from "@/components/atendimento/MeuPerfilAtendimento";
import type { Conversa } from "@/lib/atendimento";

export type Caixa = { id: string; rotulo: string; total?: number; naoLidas?: number };

/**
 * Caixa de entrada do Atendimento no desenho do atendimento da Arini Negócios
 * (estilo Chatwoot): caixas à esquerda, lista de conversas no meio e a
 * conversa aberta à direita, tudo num só cartão.
 */
export type Filtros = { situacao: string; prioridade: string; etiqueta: string; naoLidas: boolean; ordem: string };

export default function InboxAtendimento({ papel, triagem, diretoria, caixas, caixa, busca, filtros, etiquetas, conversas, nomes, aberta, perfil, pagina, paginas, total }: {
  papel: string; triagem: boolean; diretoria: boolean; caixas: Caixa[]; caixa: string; busca: string;
  filtros: Filtros; etiquetas: string[]; conversas: Conversa[]; nomes: Record<string, string>; aberta: string | null;
  pagina: number; paginas: number; total: number;
  /** undefined = migration 0185 ainda não rodada */
  perfil: { disponibilidade: string; assinatura: string | null; assinar: boolean } | null | undefined;
}) {
  // o link da conversa e o "voltar" guardam a caixa, a busca e os filtros
  const base: Record<string, string> = Object.fromEntries(Object.entries({
    caixa, q: busca, situacao: filtros.situacao, prioridade: filtros.prioridade, etiqueta: filtros.etiqueta,
    nao_lidas: filtros.naoLidas ? "1" : "", ordem: filtros.ordem === "recentes" ? "" : filtros.ordem,
    pagina: pagina > 1 ? String(pagina) : "",
  }).filter(([, v]) => v));
  const link = (extra: Record<string, string>) => "?" + new URLSearchParams({ ...base, ...extra }).toString();
  const caixaAtual = caixas.find((c) => c.id === caixa);
  const filtrando = !!(filtros.situacao || filtros.prioridade || filtros.etiqueta || filtros.naoLidas || filtros.ordem !== "recentes");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1 className="lp-display text-2xl text-texto">Atendimento</h1>
        <div className="flex items-center gap-3">
          <p className="text-sm text-texto-2">Você atua como <strong className="text-texto">{papel === "administrador" ? "administrador" : papel === "recepcao" ? "recepção" : "atendente"}</strong></p>
          <MeuPerfilAtendimento atual={perfil} />
        </div>
      </div>
      <div className="cartao grid min-h-[78vh] overflow-hidden !p-0 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* lista */}
        <aside className={"flex flex-col border-linha lg:border-r " + (aberta ? "hidden lg:flex" : "")}>
          <div className="space-y-2 border-b border-linha p-3">
            <p className="flex items-center justify-between font-semibold text-texto">
              <span className="truncate">{caixaAtual?.rotulo ?? "Conversas"}</span>
              <span className="rounded-full bg-superficie-2 px-2 text-xs tabular-nums text-texto-2">{total}</span>
            </p>
            <form className="space-y-2">
              <input type="hidden" name="caixa" value={caixa} />
              <input name="q" defaultValue={busca} placeholder="Buscar por nome, telefone ou código…" className={CAMPO_COMPACTO + " w-full"} aria-label="Buscar conversa" />
              <details open={filtrando} className="text-xs">
                <summary className="cursor-pointer font-semibold text-texto-2">Filtros e ordenar{filtrando ? " (ativos)" : ""}</summary>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {caixa !== "resolvidas" && (
                    <select name="situacao" defaultValue={filtros.situacao} aria-label="Situação" className={CAMPO_COMPACTO}>
                      <option value="">Toda situação</option><option value="aberta">Abertas</option><option value="pendente">Aguardando cliente</option>
                    </select>
                  )}
                  <select name="prioridade" defaultValue={filtros.prioridade} aria-label="Prioridade" className={CAMPO_COMPACTO}>
                    <option value="">Toda prioridade</option><option value="urgente">Urgente</option><option value="alta">Alta</option>
                    <option value="normal">Normal</option><option value="baixa">Baixa</option>
                  </select>
                  <select name="etiqueta" defaultValue={filtros.etiqueta} aria-label="Etiqueta" className={CAMPO_COMPACTO}>
                    <option value="">Toda etiqueta</option>
                    {etiquetas.map((e) => <option key={e} value={e}>{e}</option>)}
                  </select>
                  <select name="ordem" defaultValue={filtros.ordem} aria-label="Ordenar" className={CAMPO_COMPACTO}>
                    <option value="recentes">Mais recentes</option><option value="antigas">Mais antigas</option>
                    <option value="prioridade">Prioridade</option><option value="nao_lidas">Não lidas primeiro</option>
                  </select>
                  <label className="col-span-2 flex items-center gap-1.5 text-texto-2">
                    <input type="checkbox" name="nao_lidas" value="1" defaultChecked={filtros.naoLidas} /> Só com mensagem não lida
                  </label>
                  <button type="submit" className="rounded-md bg-verde px-2 py-1 font-semibold text-white">Aplicar</button>
                  {filtrando && <Link href={"?" + new URLSearchParams({ caixa }).toString()} className="self-center text-center text-texto-2 underline">Limpar</Link>}
                </div>
              </details>
            </form>
          </div>
          <ListaConversas key={JSON.stringify(base)} conversas={conversas} nomes={nomes} aberta={aberta} link={base} />
          {paginas > 1 && (
            <nav aria-label="Páginas de conversas" className="flex items-center justify-between gap-2 border-t border-linha p-3 text-xs">
              {pagina > 1 && <Link href={link({ pagina: String(pagina - 1) })} className="font-semibold text-verde">Anterior</Link>}
              <span className="mx-auto text-texto-2">Página {pagina} de {paginas}</span>
              {pagina < paginas && <Link href={link({ pagina: String(pagina + 1) })} className="font-semibold text-verde">Próxima</Link>}
            </nav>
          )}
        </aside>

        {/* conversa */}
        <section className={aberta ? "" : "hidden lg:flex"}>
          {aberta
            ? <ConversaAtendimento key={aberta} id={aberta} voltar={link({})} />
            : <p className="m-auto px-5 py-16 text-center text-sm text-texto-2">Escolha uma conversa à esquerda.</p>}
        </section>
      </div>
    </div>
  );
}
