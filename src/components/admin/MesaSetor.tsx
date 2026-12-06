import Link from "next/link";
import { ArrowRight, Bell, Building2, CalendarDays, CalendarPlus, CircleCheck, CircleDashed, Kanban, ListChecks, MessagesSquare, Users } from "lucide-react";
import type { ImovelEsperando } from "@/lib/imoveis-setor-servidor";
import type { LucideIcon } from "lucide-react";
import type { Setor, SetorId } from "@/lib/setores";
import type { CompromissoSetor } from "@/lib/agenda-setores";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";

const TZ = "America/Sao_Paulo";
const diaMes = (iso: string) => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");
const quando = (iso: string) => {
  const d = new Date(iso);
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: TZ }) === d.toLocaleDateString("pt-BR", { timeZone: TZ });
  return d.toLocaleString("pt-BR", hoje ? { timeZone: TZ, timeStyle: "short" } : { timeZone: TZ, day: "2-digit", month: "2-digit" });
};

export type Faixa = { rotulo: string; n: number; atrasados?: number };
export type Funil = { id: string; nome: string; href: string; faixas: Faixa[]; abertos: number; atrasados: number };
export type ConversaMesa = { id: string; codigo: string; nome: string | null; telefone: string; responsavel: string | null; nao_lidas: number; ultimo_texto: string | null; ultima_mensagem_em: string };
export type AvisoMesa = { id: string; nivel: string | null; titulo: string; texto: string | null; link: string | null; created_at: string };
export type ObservacaoMesa = { id: string; setor: string; texto: string; created_at: string; property: { id: string; codigo: string; titulo: string } | null };
export type TarefaMesa = { id: string; titulo: string; prazo: string | null; prioridade: string | null; status: string };

/** Desenho da visão geral do setor (dados vêm de app/admin/setor/[id]). */
/** O que a fila de imóveis pede a cada setor, em português simples. */
const FILA_IMOVEIS: Partial<Record<SetorId, { titulo: string; texto: string; vazio: string; acao: string; ancora: string }>> = {
  juridico: {
    titulo: "Documentos para conferir", ancora: "#documentos", acao: "Conferir documentos",
    texto: "Imóveis enviados para análise com a matrícula (ou edital) ainda não conferida. Abra, confira o documento e clique em \"marcar como conferido\".",
    vazio: "Nenhum documento esperando o Jurídico.",
  },
  marketing: {
    titulo: "Fotos e vídeos para cuidar", ancora: "#divulgacao", acao: "Ver fotos e vídeos",
    texto: "Imóveis com fotos ou vídeos cuja divulgação ainda não foi aprovada.",
    vazio: "Nenhum imóvel esperando o Marketing.",
  },
  operacoes: {
    titulo: "Imóveis para aprovar", ancora: "#decisao", acao: "Abrir e decidir",
    texto: "Tudo o que foi enviado para análise. Veja se o Jurídico já conferiu os documentos e se há fotos; depois aprove e publique.",
    vazio: "Nenhum imóvel esperando aprovação.",
  },
  diretoria: {
    titulo: "Imóveis para a Matriz aprovar", ancora: "#decisao", acao: "Abrir e decidir",
    texto: "Tudo o que foi enviado para análise. Veja se o Jurídico já conferiu os documentos e se há fotos; depois aprove e publique.",
    vazio: "Nenhum imóvel esperando aprovação.",
  },
};

export default function MesaSetor({ setor, hoje, caixa: resumo, funis, agenda, tarefas, tarefasErro, imoveis = null, avisos = [], observacoes = [] }: {
  setor: Setor; hoje: string;
  caixa: { data: ConversaMesa[]; total: number; semResponsavel: number; naoLidas: number; error: boolean } | null;
  funis: Funil[];
  agenda: { itens: CompromissoSetor[]; falhas: string[] };
  tarefas: TarefaMesa[]; tarefasErro: boolean;
  imoveis?: ImovelEsperando[] | null; avisos?: AvisoMesa[]; observacoes?: ObservacaoMesa[];
}) {
  const fila = FILA_IMOVEIS[setor.id];
  const id: SetorId = setor.id;
  const diretoria = id === "diretoria";
  const temCaixa = resumo !== null;
  const listaConversas = resumo?.data ?? [];
  const totalConversas = resumo?.total ?? 0;
  const semDono = resumo?.semResponsavel ?? 0;
  const naoLidas = resumo?.naoLidas ?? 0;
  const caixa = diretoria ? "central" : `setor:${id}`;
  const listaTarefas = tarefas;
  const tarefasAtrasadas = listaTarefas.filter((t) => t.prazo && t.prazo.slice(0, 10) < hoje).length;
  const rTarefas = { error: tarefasErro };

  return (
    <div className="space-y-8">
      <CabecalhoPagina eyebrow="Setor" titulo={setor.nome} subtitulo={setor.descricao}
        acoes={<>
          {temCaixa && <Link href={`/admin/atendimento?caixa=${encodeURIComponent(caixa)}`} className="btn-verde inline-flex items-center gap-2 px-4 py-2 text-sm">
            <MessagesSquare className="size-4" /> Atender
          </Link>}
          <Link href={`/admin/agenda-setores?setor=${id}&agendar=1#reuniao`} className="btn-contorno inline-flex items-center gap-2 px-4 py-2 text-sm">
            <CalendarPlus className="size-4" /> Agendar
          </Link>
          {!diretoria && (
            <Link href={`/admin/setor/${id}/equipe`} className="btn-contorno inline-flex items-center gap-2 px-4 py-2 text-sm">
              <Users className="size-4" /> Equipe do setor
            </Link>
          )}
        </>} />

      {/* imóveis que esperam este setor: cada setor faz a sua parte e a Matriz aprova */}
      {fila && imoveis && (
        <section id="imoveis" className="cartao scroll-mt-24 space-y-4 border-l-4 border-l-ouro p-5">
          <header className="flex flex-wrap items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ouro/15 text-ouro"><Building2 className="size-[18px]" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="lp-display text-xl text-texto">{fila.titulo} <span className="tabular-nums text-ouro">({imoveis.length})</span></h2>
              <p className="text-sm text-texto-2">{fila.texto}</p>
            </div>
          </header>
          <Lista vazio={fila.vazio}>
            {imoveis.slice(0, 12).map((i) => (
              <li key={i.id}>
                <Link href={`/admin/imoveis/${i.id}${fila.ancora}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-superficie-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-texto">{i.titulo}</span>
                    <span className="block text-xs text-texto-2">{i.codigo} · {i.tipo === "rural" ? "Rural" : "Urbano"}</span>
                  </span>
                  <Marca ok={i.docsOk} texto={i.docsOk ? "Documento conferido" : i.temDoc ? "Documento a conferir" : "Sem documento"} />
                  <Marca ok={i.fotos > 0} texto={`${i.fotos} foto${i.fotos === 1 ? "" : "s"}${i.videos ? ` · ${i.videos} vídeo${i.videos === 1 ? "" : "s"}` : ""}`} />
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-verde">{fila.acao} <ArrowRight className="size-4" /></span>
                </Link>
              </li>
            ))}
          </Lista>
          {imoveis.length > 12 && (
            <Link href="/admin/imoveis?filtro=analise" className="inline-flex items-center gap-1 text-sm font-semibold text-verde hover:underline">
              Ver todos os {imoveis.length} <ArrowRight className="size-4" />
            </Link>
          )}
        </section>
      )}

      {/* o caminho do trabalho, na ordem em que ele acontece */}
      <ol className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Etapas do trabalho no setor">
        {[
          ...(temCaixa ? [["Atender", resumo.error ? "Fila indisponível" : `${totalConversas} conversa${totalConversas === 1 ? "" : "s"}`, "#atendimento"]] : []),
          ["Conduzir no funil", `${funis.reduce((s, f) => s + f.abertos, 0)} em aberto`, "#funil"],
          ["Agendar", `${agenda.itens.length} nos próximos 14 dias`, "#agenda"],
          ["Cumprir tarefas", `${listaTarefas.length} aberta${listaTarefas.length === 1 ? "" : "s"}`, "#tarefas"],
        ].map(([t, sub, href], k) => (
          <li key={t}>
            <a href={href} className="cartao cartao-link flex h-full items-center gap-3 p-3 sm:p-4">
              <span className="lp-display grid size-9 shrink-0 place-items-center rounded-full bg-verde/12 text-verde">{k + 1}</span>
              <span className="min-w-0">
                <span className="block font-semibold text-texto">{t}</span>
                <span className="block truncate text-sm text-texto-2">{sub}</span>
              </span>
            </a>
          </li>
        ))}
      </ol>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* 1. atendimento */}
        {temCaixa && <Bloco id="atendimento" numero={1} icone={MessagesSquare} titulo={diretoria ? "Caixa central" : "Atendimento do setor"}
          acao={{ href: `/admin/atendimento?caixa=${encodeURIComponent(caixa)}`, rotulo: "Abrir atendimento" }}>
          {resumo.error ? <p className="text-sm text-texto-2">Atendimento indisponível no momento.</p> : <>
            <div className="flex flex-wrap gap-2">
              <Etiqueta tom="verde">{totalConversas} em aberto</Etiqueta>
              {semDono > 0 && <Etiqueta tom="ouro">{semDono} sem responsável</Etiqueta>}
              {naoLidas > 0 && <Etiqueta tom="alerta">{naoLidas} com mensagem nova</Etiqueta>}
            </div>
            <Lista vazio="Nenhuma conversa esperando o setor.">
              {listaConversas.slice(0, 5).map((c) => (
                <li key={c.id}>
                  <Link href={`/admin/atendimento?caixa=${encodeURIComponent(caixa)}&conversa=${c.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-superficie-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-texto">{c.nome || c.telefone}</span>
                      {c.ultimo_texto && <span className="block truncate text-sm text-texto-2">{c.ultimo_texto}</span>}
                    </span>
                    {c.nao_lidas > 0 && <span className="size-2 shrink-0 rounded-full bg-ouro" aria-label="Mensagem nova" />}
                    <time className="shrink-0 text-xs text-texto-2" dateTime={c.ultima_mensagem_em}>{quando(c.ultima_mensagem_em)}</time>
                  </Link>
                </li>
              ))}
            </Lista>
          </>}
        </Bloco>}

        {/* 2. funil (pipeline), etapa por etapa */}
        <Bloco id="funil" numero={2} icone={Kanban} titulo="CRM do setor"
          acao={funis.length === 1 ? { href: funis[0].href, rotulo: "Abrir o funil" } : { href: "/admin/crm", rotulo: "Todos os funis" }}>
          {!funis.length && <p className="text-sm text-texto-2">O setor ainda não tem funil. A Diretoria cria em Todos os funis.</p>}
          {funis.map((f) => (
            <div key={f.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={f.href} className="font-semibold text-texto hover:text-verde">{f.nome}</Link>
                <Etiqueta tom="verde">{f.abertos} em aberto</Etiqueta>
                {f.atrasados > 0 && <Etiqueta tom="critico">{f.atrasados} com prazo vencido</Etiqueta>}
              </div>
              <ol className="flex gap-1.5 overflow-x-auto pb-1">
                {f.faixas.map((e, k) => (
                  <li key={e.rotulo + k} className="shrink-0">
                    <Link href={f.href} title={`${e.rotulo}: ${e.n}`}
                      className={`block min-w-[6.5rem] rounded-xl border px-3 py-2 text-center transition-colors hover:border-verde ${e.n ? "border-linha-forte bg-superficie-2" : "border-linha text-texto-2"}`}>
                      <span className="lp-display block text-xl leading-none tabular-nums">{e.n}</span>
                      <span className="mt-1 block truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-texto-2">{e.rotulo}</span>
                      {!!e.atrasados && <span className="mt-0.5 block text-[11px] font-semibold text-critico">{e.atrasados} vencido{e.atrasados === 1 ? "" : "s"}</span>}
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </Bloco>

        {/* 3. agenda e agendamento */}
        <Bloco id="agenda" numero={3} icone={CalendarDays} titulo="Agenda do setor"
          acao={{ href: `/admin/agenda-setores?setor=${id}`, rotulo: "Agenda compartilhada" }}>
          {!!agenda.falhas.length && <p className="text-sm text-alerta">Não foi possível consultar: {agenda.falhas.join(", ")}.</p>}
          <Lista vazio="Nada marcado nos próximos 14 dias.">
            {agenda.itens.slice(0, 6).map((i) => (
              <li key={`${i.tipo}:${i.id}`}>
                <Link href={i.href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-superficie-2">
                  <time className={`w-12 shrink-0 text-sm tabular-nums ${i.data.slice(0, 10) <= hoje ? "font-semibold text-ouro" : "text-texto-2"}`} dateTime={i.data}>{diaMes(i.data)}</time>
                  <span className="min-w-0 flex-1 truncate font-medium text-texto">{i.titulo}</span>
                  <span className="shrink-0 text-xs text-texto-2">{i.tipo}</span>
                </Link>
              </li>
            ))}
          </Lista>
          <div className="flex flex-wrap gap-2 text-sm">
            <Link href={`/admin/agenda-setores?setor=${id}&agendar=1#reuniao`} className="btn-contorno inline-flex items-center gap-1.5 px-3 py-1.5"><CalendarPlus className="size-4" /> Agendar reunião</Link>
            {id === "comercial" && <Link href="/admin/agenda" className="btn-contorno px-3 py-1.5">Visitas e próximos contatos</Link>}
          </div>
        </Bloco>

        {/* 4. tarefas */}
        <Bloco id="tarefas" numero={4} icone={ListChecks} titulo="Tarefas do setor"
          acao={{ href: `/admin/tarefas?setor=${id}`, rotulo: "Abrir tarefas" }}>
          {rTarefas.error ? <p className="text-sm text-texto-2">Tarefas indisponíveis no momento.</p> : <>
            <div className="flex flex-wrap gap-2">
              <Etiqueta tom="verde">{listaTarefas.length} aberta{listaTarefas.length === 1 ? "" : "s"}</Etiqueta>
              {tarefasAtrasadas > 0 && <Etiqueta tom="critico">{tarefasAtrasadas} atrasada{tarefasAtrasadas === 1 ? "" : "s"}</Etiqueta>}
            </div>
            <Lista vazio="Nenhuma tarefa aberta no setor.">
              {listaTarefas.slice(0, 6).map((t) => (
                <li key={t.id}>
                  <Link href={`/admin/tarefas/${t.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-superficie-2">
                    <time className={`w-12 shrink-0 text-sm tabular-nums ${t.prazo && t.prazo.slice(0, 10) < hoje ? "font-semibold text-critico" : "text-texto-2"}`}>{t.prazo ? diaMes(t.prazo) : "—"}</time>
                    <span className="min-w-0 flex-1 truncate font-medium text-texto">{t.titulo}</span>
                    {t.prioridade === "alta" && <Etiqueta tom="ouro">Alta</Etiqueta>}
                  </Link>
                </li>
              ))}
            </Lista>
          </>}
        </Bloco>

        {/* 5. meus avisos e as observações dos setores */}
        <Bloco id="avisos" numero={5} icone={Bell} titulo={diretoria ? "Avisos e observações de todos os setores" : "Avisos e observações do setor"}
          acao={{ href: "/admin/notificacoes", rotulo: "Todos os avisos" }}>
          <Lista vazio="Nenhum aviso novo.">
            {avisos.map((a) => (
              <li key={a.id}>
                <Link href={a.link || "/admin/notificacoes"} className="flex items-start gap-3 px-4 py-2.5 hover:bg-superficie-2">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.nivel === "critico" ? "bg-critico" : "bg-ouro"}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-texto">{a.titulo}</span>
                    {a.texto && <span className="block truncate text-sm text-texto-2">{a.texto}</span>}
                  </span>
                  <time className="shrink-0 text-xs text-texto-2" dateTime={a.created_at}>{quando(a.created_at)}</time>
                </Link>
              </li>
            ))}
          </Lista>
          {observacoes.length > 0 && <>
            <p className="pt-1 text-[11px] font-bold uppercase tracking-[0.22em] text-texto-2">Observações nos imóveis</p>
            <Lista vazio="">
              {observacoes.map((o) => (
                <li key={o.id}>
                  <Link href={o.property ? `/admin/imoveis/${o.property.id}#observacoes` : "#"} className="block px-4 py-2.5 hover:bg-superficie-2">
                    <span className="block truncate text-sm text-texto">{o.texto}</span>
                    <span className="block truncate text-xs text-texto-2">{o.property ? `${o.property.codigo} · ` : ""}{quando(o.created_at)}</span>
                  </Link>
                </li>
              ))}
            </Lista>
          </>}
        </Bloco>
      </div>

    </div>
  );
}

function Marca({ ok, texto }: { ok: boolean; texto: string }) {
  const Icone = ok ? CircleCheck : CircleDashed;
  return <span className={`inline-flex items-center gap-1 text-xs font-semibold ${ok ? "text-verde" : "text-texto-2"}`}><Icone className="size-3.5" /> {texto}</span>;
}

function Bloco({ id, numero, icone: Icone, titulo, acao, children }: {
  id: string; numero: number; icone: LucideIcon; titulo: string; acao: { href: string; rotulo: string }; children: React.ReactNode;
}) {
  return (
    <section id={id} className="cartao scroll-mt-24 space-y-4 p-5">
      <header className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-verde/10 text-verde"><Icone className="size-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-ouro">Etapa {numero}</p>
          <h2 className="lp-display truncate text-xl text-texto">{titulo}</h2>
        </div>
        <Link href={acao.href} className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-verde hover:underline">
          {acao.rotulo} <ArrowRight className="size-4" />
        </Link>
      </header>
      {children}
    </section>
  );
}

function Lista({ vazio, children }: { vazio: string; children: React.ReactNode[] }) {
  return children.length
    ? <ul className="divide-y divide-linha overflow-hidden rounded-xl border border-linha">{children}</ul>
    : <p className="rounded-xl border border-dashed border-linha px-4 py-6 text-center text-sm text-texto-2">{vazio}</p>;
}
