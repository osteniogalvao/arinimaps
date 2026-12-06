"use client";
import AppsDaConversa from "./AppsDaConversa";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, AlarmClockOff, ArrowLeft, Ban, Bell, BellOff, Check, ChevronRight, Hand, Lock, Mail, Mic, PanelRight, Paperclip, Search, Send, Smile, Sparkles, Square, Trash2, Users, X, Zap } from "lucide-react";
import { EnviarModeloAtendimento } from "@/components/atendimento/ModelosMetaAtendimento";
import { marcaSaida, permiteEditarSaida } from "@/lib/atendimento-edicao";
import type { Macro } from "@/lib/atendimento-macros";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import { canalDoContatoRotulo, contatoRotulo, nomeSetor, PERFIL_LABEL, STATUS_LABEL } from "@/lib/atendimento-rotulos";
import { compararRegistros, unirMensagens } from "@/lib/atendimento-historico";
import { prepararDuracaoDoAudio } from "@/lib/atendimento-audio-player";
import OrganizarConversa from "./OrganizarConversa";

type Msg = { origem_dispositivo?: boolean; tem_id_provedor?: boolean; editada_em?: string|null; id: string; direcao: "entrada" | "saida"; tipo: string; texto: string | null; status: string | null; erro: string | null; enviado_por: string | null; created_at: string };
type Ev = { editada_em?:string|null; id: string; acao: string; de_setor: string | null; para_setor: string | null; de_user: string | null; para_user: string | null; texto: string | null; autor: string | null; created_at: string };
type Pessoa = { user_id: string; nome: string; setores: string[] };
type PaginaMensagens = { mensagens: Msg[]; cursor_anterior: string | null };
type Dados = PaginaMensagens & {
  conversa: {
    avatar_em?:string|null;fila_equipe_id?:string|null;fila_caixa_id?:string|null;
    id: string; codigo: string; telefone: string; nome: string | null; perfil_tipo: string | null; setor: string | null; responsavel: string | null;
    status: string; etiquetas: string[]; opportunity_id: string | null; crm_item_id: string | null; created_at: string;
    adiada_ate?: string | null; adiada_em?: string | null; ultima_entrada_em?: string | null;
    prioridade?: string; participantes?: string[]; silenciada_por?: string[];
  };
  papel: string; eu: string; configurado: boolean;
  eventos: Ev[]; equipe: Pessoa[];
  respostas: { id: string; atalho: string; titulo: string; texto: string }[];
  oportunidade: { id: string; codigo: string; etapa: string } | null;
  crm_item: { id: string; codigo: string; titulo: string; status: string } | null;
  perfil: { nome: string; role: string; email: string | null } | null;
  pipelines: { id: string; nome: string }[];
  setores: { id: string; nome: string }[];
  pode: { modelos_meta?:boolean; editar?:boolean; editar_whatsapp?:boolean; triar: boolean; lead: boolean };
  // 0185 (o que o atendimento da Arini Negócios tinha)
  contato?: { notas: { id: string; texto: string; autor: string | null; created_at: string }[]; bloqueado: { motivo: string | null; created_at: string } | null; recursos0185: boolean };
  atendente?: { disponibilidade: string; assinatura: string | null; assinar: boolean } | null;
  apps?:{id:string;nome:string}[];
  ia?: boolean;
  etiquetas_catalogo?: { nome: string; cor: string }[];
};

const PRIORIDADE: Record<string, { rotulo: string; cor: string }> = {
  urgente: { rotulo: "Urgente", cor: "text-critico" }, alta: { rotulo: "Alta", cor: "text-ouro" },
  normal: { rotulo: "Normal", cor: "text-texto-2" }, baixa: { rotulo: "Baixa", cor: "text-texto-2" },
};
const EMOJIS = "😀 😊 🙂 😉 😍 🤝 👍 👏 🙏 💪 👋 ✅ ❌ ⚠️ 📌 📍 🏠 🏡 🌾 🚜 📄 📝 📷 🎥 📞 💬 ⏰ 📅 💰 🔑 ❤️ 🎉 😅 🤔 😢 👀 ➡️ ⬇️ ☀️ 🌧️".split(" ");

const ACAO: Record<string, string> = {
  criada: "Conversa criada", menu: "Menu automático", reconhecida: "Reconhecido pelo telefone", triagem: "Triagem",
  transferencia: "Transferência", assumir: "Assumiu", devolver: "Devolvido", resolver: "Status", reabrir: "Reaberta",
  nota: "Nota interna", etiquetas: "Etiquetas", adiar: "Adiamento", lead: "Lead", crm: "CRM do setor", automatica: "Automação",
};
/** Atalhos do "Adiar": daqui a 1 hora, amanhã às 9h, em 3 dias e em 1 semana (9h). */
const as9 = (dias: number) => { const d = new Date(); d.setDate(d.getDate() + dias); d.setHours(9, 0, 0, 0); return d; };
const ATALHOS_ADIAR: [string, () => Date][] = [
  ["1 hora", () => new Date(Date.now() + 3600_000)], ["Amanhã 9h", () => as9(1)], ["3 dias", () => as9(3)], ["1 semana", () => as9(7)],
];
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default function ConversaAtendimento({ id, voltar }: { id: string; voltar: string }) {
  const router = useRouter();
  const [d, setD] = useState<Dados | null>(null);
  const [erroCarga, setErroCarga] = useState("");
  const [texto, setTexto] = useState("");
  const [nota, setNota] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [painel, setPainel] = useState<"" | "transferir" | "lead" | "crm" | "etiquetas" | "adiar">("");
  const [adiarAte, setAdiarAte] = useState("");
  const [destino, setDestino] = useState({ setor: "", responsavel: "", motivo: "" });
  const [lead, setLead] = useState({ codigo: "", rodizio: true });
  const [crm, setCrm] = useState({ pipeline: "", titulo: "" });
  const [etiquetas, setEtiquetas] = useState("");
  const lista = useRef<HTMLDivElement>(null);
  const noFim = useRef(true);
  const ancora = useRef<{ elemento: HTMLElement; topo: number } | null>(null);
  const consultaAtual = useRef(0);
  const dadosAtuais = useRef<Dados | null>(null);
  const paginaEmCurso = useRef(false);
  const [buscandoAnteriores, setBuscandoAnteriores] = useState(false);
  const [erroAnteriores, setErroAnteriores] = useState("");
  // buscar na conversa, anexar arquivo e gravar áudio (auditoria 01/12/2026: o CRM da Arini Negócios tinha)
  const [busca, setBusca] = useState<string | null>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const gravador = useRef<MediaRecorder | null>(null);
  const [gravando, setGravando] = useState(false);
  // 0185: painel do contato, participantes, copiloto, emoji e @colega
  const [lateral, setLateral] = useState(false);
  const [participantes, setParticipantes] = useState<string[] | null>(null);
  const [copiloto, setCopiloto] = useState<{ modo: string; texto: string } | null>(null);
  const [pensando, setPensando] = useState(false);
  const [emojis, setEmojis] = useState(false);
  const [notaContato, setNotaContato] = useState("");

  const lerPagina = useCallback(async (antes: string): Promise<PaginaMensagens> => {
    const r = await fetch(`/api/admin/atendimento/${id}?${new URLSearchParams({ antes })}`, { cache: "no-store" });
    const j = await r.json();
    if (!r.ok) {
      if (r.status === 403 || r.status === 404) {
        consultaAtual.current++;
        setD(null); setErroCarga(j.error ?? "Conversa indisponível.");
      }
      throw new Error(j.error ?? "Não foi possível carregar as mensagens anteriores.");
    }
    return j;
  }, [id]);

  const carregar = useCallback(async () => {
    const consulta = ++consultaAtual.current;
    try {
      const r = await fetch(`/api/admin/atendimento/${id}`, { cache: "no-store" });
      const j = await r.json();
      if (consulta !== consultaAtual.current) return;
      if (!r.ok) {
        if (r.status === 403 || r.status === 404 || !dadosAtuais.current) {
          setD(null); setErroCarga(j.error ?? "Não foi possível abrir a conversa.");
        }
        return;
      }
      const dados: Dados = j;
      const ultima = dadosAtuais.current?.mensagens.at(-1);
      let pagina: PaginaMensagens = dados;
      let mensagens = dados.mensagens;
      // Se chegaram mais de 300 desde a última leitura, busque as páginas intermediárias.
      while (ultima && pagina.cursor_anterior && pagina.mensagens.length && compararRegistros(pagina.mensagens[0], ultima) > 0) {
        pagina = await lerPagina(pagina.cursor_anterior);
        if (consulta !== consultaAtual.current) return;
        mensagens = unirMensagens(pagina.mensagens, mensagens);
      }
      setErroCarga("");
      setD((anterior) => anterior?.mensagens.length ? {
        ...dados, mensagens: unirMensagens(anterior.mensagens, mensagens), cursor_anterior: anterior.cursor_anterior,
      } : dados);
    } catch { if (consulta === consultaAtual.current && !dadosAtuais.current) setErroCarga("Não foi possível abrir a conversa."); }
  }, [id, lerPagina]);

  useEffect(() => {
    let ativo = true;
    let timer: ReturnType<typeof setTimeout>;
    async function acompanhar() {
      await carregar();
      if (ativo) timer = setTimeout(acompanhar, 8_000);
    }
    void acompanhar();
    return () => { ativo = false; clearTimeout(timer); consultaAtual.current++; };
  }, [carregar]);

  async function carregarAnteriores() {
    if (!d?.cursor_anterior || paginaEmCurso.current) return;
    paginaEmCurso.current = true;
    setBuscandoAnteriores(true); setErroAnteriores("");
    try {
      const pagina = await lerPagina(d.cursor_anterior);
      const caixa = lista.current;
      if (!caixa) return;
      const limite = caixa.getBoundingClientRect().top;
      const visivel = [...caixa.querySelectorAll<HTMLElement>("[data-registro]")].find((el) => el.getBoundingClientRect().bottom > limite);
      if (visivel) ancora.current = { elemento: visivel, topo: visivel.getBoundingClientRect().top };
      setD((atual) => atual && { ...atual, mensagens: unirMensagens(pagina.mensagens, atual.mensagens), cursor_anterior: pagina.cursor_anterior });
    } catch (e) { setErroAnteriores(e instanceof Error ? e.message : "Não foi possível carregar as mensagens anteriores."); }
    finally { paginaEmCurso.current = false; setBuscandoAnteriores(false); }
  }

  useLayoutEffect(() => {
    dadosAtuais.current = d;
    const caixa = lista.current;
    if (!caixa) return;
    const anterior = ancora.current;
    if (anterior && caixa.contains(anterior.elemento)) caixa.scrollTop += anterior.elemento.getBoundingClientRect().top - anterior.topo;
    else if (noFim.current) caixa.scrollTop = caixa.scrollHeight;
    ancora.current = null;
  }, [d]);

  const nomeDe = useMemo(() => new Map((d?.equipe ?? []).map((p) => [p.user_id, p.nome])), [d]);
  const linha = useMemo(() => {
    if (!d) return [];
    const itens: ({ t: "m"; v: Msg } | { t: "e"; v: Ev })[] = [
      ...d.mensagens.map((v) => ({ t: "m" as const, v })), ...d.eventos.map((v) => ({ t: "e" as const, v })),
    ];
    const termo = (busca ?? "").trim().toLowerCase();
    const filtrados = termo ? itens.filter((i) => (i.v.texto ?? "").toLowerCase().includes(termo)) : itens;
    return filtrados.sort((x, y) => compararRegistros(x.v, y.v));
  }, [d, busca]);
  const sugestoes = useMemo(() => {
    if (!d || !texto.startsWith("/")) return [];
    const termo = texto.slice(1).toLowerCase();
    return d.respostas.filter((r) => r.atalho.includes(termo) || r.titulo.toLowerCase().includes(termo)).slice(0, 6);
  }, [d, texto]);

  const mencoes = useMemo(() => {
    if (!d || !nota) return [];
    const m = /@([^\s@]{0,20})$/.exec(texto);
    if (!m) return [];
    const termo = m[1].toLowerCase();
    return d.equipe.filter((p) => p.user_id !== d.eu && p.nome.toLowerCase().includes(termo)).slice(0, 6);
  }, [d, nota, texto]);

  async function editarRegistro(tipo:"nota"|"mensagem", registro:string, anterior:string) {
    const valor=window.prompt(tipo==="nota"?"Editar nota interna":"Editar mensagem enviada",tipo==="nota"?anterior:anterior.slice(marcaSaida(anterior).length));
    if(!valor?.trim())return;
    setOcupado(true);setErro("");
    try {
      const r=await fetch(`/api/admin/atendimento/${id}/edicao`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tipo,registro,anterior,texto:valor})});
      if(!r.ok){const j=await r.json().catch(()=>null);setErro(j?.error??"Falha ao editar.");return;}
      await carregar();
    } catch {setErro("Falha de conexão durante a edição.");} finally {setOcupado(false);}
  }

  async function pedirCopiloto(modo: "sugerir" | "resumir") {
    setPensando(true); setErro(""); setCopiloto(null);
    const r = await fetch(`/api/admin/atendimento/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "copiloto", modo }) }).catch(() => null);
    setPensando(false);
    const j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setErro(j?.error ?? "O copiloto não respondeu."); return; }
    setCopiloto({ modo, texto: j.texto });
  }

  // macros (0179): carregadas uma vez; cada passo usa a mesma ação dos botões
  const [macros, setMacros] = useState<Macro[]>([]);
  const [menuMacros, setMenuMacros] = useState(false);
  useEffect(() => {
    let vivo = true;
    fetch("/api/admin/atendimento/macros").then((r) => r.json()).then((j) => { if (vivo) setMacros((j.macros ?? []).filter((m: Macro) => m.ativo)); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  async function rodarMacro(m: Macro) {
    if (!d) return;
    setMenuMacros(false);
    let etiquetasAtuais = [...d.conversa.etiquetas];
    for (const p of m.passos) {
      const ok = p.tipo === "mensagem" ? await agir({ acao: "responder", texto: p.texto })
        : p.tipo === "nota" ? await agir({ acao: "nota", texto: p.texto })
        : p.tipo === "etiqueta" ? (etiquetasAtuais.includes(p.texto) ? true : await agir({ acao: "etiquetas", etiquetas: (etiquetasAtuais = [...etiquetasAtuais, p.texto]) }))
        : p.tipo === "remover_etiqueta" ? await agir({acao:"etiquetas",etiquetas:(etiquetasAtuais=etiquetasAtuais.filter(e=>e!==p.texto))})
        : p.tipo === "prioridade" ? await agir({acao:"prioridade",valor:p.valor})
        : p.tipo === "atribuir" ? await agir({acao:"transferir",setor:p.setor,responsavel:p.responsavel,motivo:m.nome})
        : p.tipo === "equipe" ? await agir({acao:"organizar",equipe:p.equipe},true)
        : p.tipo === "transferir" ? await agir({ acao: "transferir", setor: p.setor, responsavel: "", motivo: p.motivo || `Macro: ${m.nome}` })
        : await agir({ acao: p.tipo });
      if (!ok) { setErro((e) => `Macro “${m.nome}” parou no passo ${m.passos.indexOf(p) + 1}. ${e}`); return; }
    }
  }

  async function agir(corpo: Record<string, unknown>, fila=false) {
    setOcupado(true); setErro("");
    const r = await fetch(fila?"/api/admin/atendimento/filas":`/api/admin/atendimento/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fila?{...corpo,conversa:id}:corpo) }).catch(() => null);
    setOcupado(false);
    const j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setErro(j?.error ?? "Não foi possível concluir."); return false; }
    await carregar(); router.refresh();
    return true;
  }

  async function enviarArquivo(arq: Blob, nome: string, gravado = false) {
    if (!d) return;
    setOcupado(true); setErro("");
    const f = new FormData();
    f.append("envio_id", crypto.randomUUID());
    f.append("arquivo", arq, nome);
    if (gravado) f.append("gravado", "1");
    if (!gravado && !nota && texto.trim()) f.append("legenda", texto.trim());
    // Um segundo pedido por perda de conexão reutiliza a reserva do mesmo envio.
    const postar = () => fetch(`/api/admin/atendimento/${id}/arquivo`, { method: "POST", body: f });
    const r = await postar().catch(() => postar().catch(() => null));
    setOcupado(false);
    const j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setErro(j?.error ?? "Não foi possível enviar o arquivo."); return; }
    if (!gravado && !nota) setTexto("");
    await carregar(); router.refresh();
  }
  async function alternarGravacao() {
    if (gravando) { gravador.current?.stop(); return; }
    setErro("");
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { setErro("O navegador não liberou o microfone. Permita o microfone para este site e tente de novo."); return; }
    const tipo = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined);
    const partes: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setGravando(false); gravador.current = null;
      const mime = (rec.mimeType || "audio/webm").split(";")[0];
      const blob = new Blob(partes, { type: mime });
      if (blob.size) void enviarArquivo(blob, `audio.${mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "m4a" : "webm"}`, true);
    };
    gravador.current = rec; rec.start(); setGravando(true);
  }

  if (erroCarga) return <p className="cartao p-5" role="alert">{erroCarga} <Link href={voltar} className="underline">Voltar</Link></p>;
  if (!d) return <p className="cartao p-5 text-texto-2">Carregando a conversa…</p>;
  const c = d.conversa;
  const naCentral = !c.setor && !c.fila_equipe_id && !c.fila_caixa_id;
  const adiada = !!c.adiada_ate && new Date(c.adiada_ate).getTime() > Date.now()
    && (!c.ultima_entrada_em || !c.adiada_em || c.ultima_entrada_em <= c.adiada_em);
  const pessoasDoDestino = d.equipe.filter((p) => !destino.setor || p.setores.includes(destino.setor));
  const r0185 = !!d.contato?.recursos0185;
  const silenciada = (c.silenciada_por ?? []).includes(d.eu);
  const anexos = d.mensagens.filter((m) => MIDIA.includes(m.tipo) && m.status !== "apagada");

  return (
    <div className="flex h-full">
    <div className="flex min-w-0 flex-1 flex-col">
      {/* cabeçalho */}
      <header className="space-y-2 border-b border-linha p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Link href={voltar} className="mb-1 inline-flex items-center gap-1 text-xs text-texto-2 lg:hidden"><ArrowLeft className="size-3" /> Conversas</Link>
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-verde/15 font-semibold text-verde">{(c.nome || "?").trim()[0]?.toUpperCase() ?? "?"}</span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-texto">
                  {c.avatar_em&&<Image src={`/api/admin/atendimento/${id}/avatar?v=${encodeURIComponent(c.avatar_em)}`} unoptimized alt="" width={36} height={36} className="mr-2 inline-block size-9 rounded-full object-cover"/>}
                  {c.nome || contatoRotulo(c.telefone)}
                  <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + (c.status === "resolvida" ? "bg-superficie-2 text-texto-2" : c.status === "pendente" ? "bg-ouro/15 text-ouro" : "bg-verde/15 text-verde")}>{STATUS_LABEL[c.status] ?? c.status}</span>
                </p>
            <p className="text-xs text-texto-2">
              {canalDoContatoRotulo(c.telefone)}{canalDoContatoRotulo(c.telefone) === "WhatsApp" ? " · " + contatoRotulo(c.telefone) : ""} · {c.codigo}
              {c.perfil_tipo && ` · ${PERFIL_LABEL[c.perfil_tipo] ?? c.perfil_tipo}`}
              {d.perfil && ` (${d.perfil.nome}${d.perfil.email ? ", " + d.perfil.email : ""})`}
            </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            {c.responsavel !== d.eu && (!naCentral || d.pode.triar) && <button disabled={ocupado} onClick={() => agir({ acao: "assumir" })} className="btn-verde inline-flex items-center gap-1.5 px-3 py-1.5"><Hand className="size-4" /> Assumir</button>}
            {(!naCentral || d.pode.triar) && <button disabled={ocupado} onClick={() => { setPainel(painel === "transferir" ? "" : "transferir"); setDestino({ setor: "", responsavel: "", motivo: "" }); }} className="btn-contorno px-3 py-1.5">{naCentral ? "Triar" : "Transferir"}</button>}
            {c.responsavel && <button disabled={ocupado} onClick={() => agir({ acao: "devolver" })} className="btn-contorno px-3 py-1.5">Devolver à fila</button>}
            {c.status !== "pendente" && c.status !== "resolvida" && <button disabled={ocupado} onClick={() => agir({ acao: "pendente" })} className="btn-contorno px-3 py-1.5">Aguardando cliente</button>}
            {!!macros.length && c.status !== "resolvida" && (
              <span className="relative">
                <button type="button" disabled={ocupado} onClick={() => setMenuMacros(!menuMacros)} aria-expanded={menuMacros}
                  className="btn-contorno inline-flex items-center gap-1.5 px-3 py-1.5"><Zap className="size-4 text-ouro" /> Macros</button>
                {menuMacros && (
                  <ul className="absolute right-0 top-full z-20 mt-1 w-64 divide-y divide-linha overflow-hidden rounded-xl border border-linha bg-superficie text-left shadow-lg">
                    {macros.map((m) => (
                      <li key={m.id}><button type="button" onClick={() => void rodarMacro(m)} className="block w-full px-3 py-2 text-left text-sm hover:bg-superficie-2">
                        <span className="font-medium text-texto">{m.nome}</span>
                        <span className="block text-xs text-texto-2">{m.passos.length} passo(s)</span>
                      </button></li>
                    ))}
                  </ul>
                )}
              </span>
            )}
            {c.status !== "resolvida" && (adiada
              ? <button disabled={ocupado} onClick={() => agir({ acao: "adiar", ate: "" })} className="btn-contorno inline-flex items-center gap-1.5 px-3 py-1.5" title={`Adiada até ${hora(c.adiada_ate!)}`}><AlarmClockOff className="size-4" /> Tirar adiamento</button>
              : <button disabled={ocupado} onClick={() => { setPainel(painel === "adiar" ? "" : "adiar"); setAdiarAte(""); }} className="btn-contorno inline-flex items-center gap-1.5 px-3 py-1.5"><AlarmClock className="size-4" /> Adiar</button>)}
            {c.status === "resolvida"
              ? <button disabled={ocupado} onClick={() => agir({ acao: "reabrir" })} className="btn-contorno px-3 py-1.5">Reabrir</button>
              : <button disabled={ocupado} onClick={() => agir({ acao: "resolver" })} className="btn-verde inline-flex items-center gap-1.5 px-3 py-1.5"><Check className="size-4" /> Encerrar</button>}
          </div>
        </div>
        <div className="-mx-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-y border-linha bg-superficie-2/60 px-4 py-1.5 text-xs">
            <p className="flex flex-wrap items-center gap-1.5 text-texto-2">
              <ChevronRight className="size-3.5" />
              <strong className="uppercase tracking-wide text-ouro">{nomeSetor(c.setor)}</strong>
              {" · "}{c.responsavel ? `com ${nomeDe.get(c.responsavel) ?? "responsável"}` : "sem responsável (fila)"}
              {d.oportunidade && <> · <Link className="text-verde underline" href={`/admin/oportunidades/${d.oportunidade.id}`}>Negociação {d.oportunidade.codigo}</Link></>}
              {d.crm_item && <> · <Link className="text-verde underline" href={`/admin/crm/item/${d.crm_item.id}`}>{d.crm_item.codigo}</Link></>}
            </p>
            {c.etiquetas.map((e) => <span key={e} className="rounded-full bg-superficie px-2 text-[11px]">#{e}</span>)}
                  </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-verde">
          <span className="sr-only">Mais ações</span>
          {r0185 && (
            <label className="inline-flex items-center gap-1 text-texto-2">Prioridade
              <select value={c.prioridade ?? "normal"} disabled={ocupado} onChange={(e) => void agir({ acao: "prioridade", valor: e.target.value })}
                className={"rounded-md border border-linha bg-superficie px-1.5 py-0.5 text-xs font-semibold " + (PRIORIDADE[c.prioridade ?? "normal"]?.cor ?? "")}>
                {Object.entries(PRIORIDADE).map(([v, p]) => <option key={v} value={v}>{p.rotulo}</option>)}
              </select>
            </label>
          )}
          {r0185 && <button type="button" onClick={() => setParticipantes(participantes ? null : [...(c.participantes ?? [])])} className="inline-flex items-center gap-1" title="Quem segue esta conversa recebe aviso de mensagem nova">
            <Users className="size-3.5" /> Participantes ({(c.participantes ?? []).length})</button>}
          {r0185 && <button type="button" disabled={ocupado} onClick={() => void agir({ acao: "silenciar", sim: !silenciada })} className="inline-flex items-center gap-1"
            title={silenciada ? "Voltar a receber avisos desta conversa" : "Parar de receber avisos desta conversa"}>
            {silenciada ? <><Bell className="size-3.5" /> Reativar avisos</> : <><BellOff className="size-3.5" /> Silenciar avisos</>}</button>}
          <button type="button" disabled={ocupado} onClick={async () => { if (await agir({ acao: "nao_lida" })) router.push(voltar); }} className="inline-flex items-center gap-1" title="Marca como não lida e fecha a conversa">
            <Mail className="size-3.5" /> Marcar como não lida</button>
          {d.ia && <>
            <button type="button" disabled={pensando} onClick={() => void pedirCopiloto("sugerir")} className="inline-flex items-center gap-1" title="Copiloto de IA: sugere a próxima resposta (você revisa antes de enviar)">
              <Sparkles className="size-3.5 text-ouro" /> {pensando ? "Pensando…" : "Sugerir resposta"}</button>
            <button type="button" disabled={pensando} onClick={() => void pedirCopiloto("resumir")} className="inline-flex items-center gap-1" title="Copiloto de IA: resume o atendimento">
              <Sparkles className="size-3.5 text-ouro" /> Resumir</button>
          </>}
          <button type="button" onClick={() => setLateral(!lateral)} className="ml-auto inline-flex items-center gap-1" aria-expanded={lateral}>
            <PanelRight className="size-3.5" /> {lateral ? "Esconder painel do contato" : "Painel do contato"}</button>
          <button onClick={() => { setPainel(painel === "etiquetas" ? "" : "etiquetas"); setEtiquetas(c.etiquetas.join(", ")); }}>Etiquetas</button>
          {d.pode.lead && !c.opportunity_id && <button onClick={() => setPainel(painel === "lead" ? "" : "lead")}>Criar lead no Comercial</button>}
          {!!d.pipelines.length && !c.crm_item_id && <button onClick={() => { setPainel(painel === "crm" ? "" : "crm"); setCrm({ pipeline: d.pipelines[0].id, titulo: "" }); }}>Abrir no CRM de {nomeSetor(c.setor)}</button>}
        </div>

        <OrganizarConversa key={c.id} id={c.id}/>
        {painel === "transferir" && (
          <form className="grid gap-2 rounded-xl border border-linha p-3 sm:grid-cols-2" onSubmit={async (e) => {
            e.preventDefault();
            if (await agir({ acao: "transferir", ...destino })) setPainel("");
          }}>
            <label className="text-xs">Para o setor
              <select value={destino.setor} onChange={(e) => setDestino({ ...destino, setor: e.target.value, responsavel: "" })} className={CAMPO_COMPACTO + " mt-1 w-full"}>
                {d.pode.triar && <option value="">Caixa central</option>}
                {!d.pode.triar && <option value="" disabled>Escolha…</option>}
                {d.setores.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
              </select>
            </label>
            <label className="text-xs">Pessoa (opcional)
              <select value={destino.responsavel} onChange={(e) => setDestino({ ...destino, responsavel: e.target.value })} className={CAMPO_COMPACTO + " mt-1 w-full"} disabled={!destino.setor}>
                <option value="">Fila do setor (quem estiver livre assume)</option>
                {pessoasDoDestino.map((p) => <option key={p.user_id} value={p.user_id}>{p.nome}</option>)}
              </select>
            </label>
            <label className="text-xs sm:col-span-2">Motivo {c.setor ? "(obrigatório)" : "(opcional)"}
              <input value={destino.motivo} onChange={(e) => setDestino({ ...destino, motivo: e.target.value })} className={CAMPO_COMPACTO + " mt-1 w-full"} placeholder="Ex.: cliente quer falar de boleto" />
            </label>
            <button disabled={ocupado} className="btn-verde px-3 py-1.5 text-sm sm:col-span-2">Encaminhar</button>
          </form>
        )}
        {painel === "adiar" && (
          <form className="flex flex-wrap items-end gap-2 rounded-xl border border-linha p-3" onSubmit={async (e) => {
            e.preventDefault();
            if (adiarAte && await agir({ acao: "adiar", ate: new Date(adiarAte).toISOString() })) setPainel("");
          }}>
            <p className="w-full text-xs text-texto-2">A conversa sai das filas até a data escolhida, ou antes, se o cliente escrever de novo.</p>
            {ATALHOS_ADIAR.map(([rotulo, f]) => (
              <button key={rotulo} type="button" disabled={ocupado} onClick={async () => { if (await agir({ acao: "adiar", ate: f().toISOString() })) setPainel(""); }}
                className="btn-contorno px-3 py-1.5 text-sm">{rotulo}</button>
            ))}
            <label className="text-xs">Ou escolha
              <input type="datetime-local" value={adiarAte} onChange={(e) => setAdiarAte(e.target.value)} className={CAMPO_COMPACTO + " mt-1 block"} />
            </label>
            <button disabled={ocupado || !adiarAte} className="btn-verde px-3 py-1.5 text-sm">Adiar</button>
          </form>
        )}
        {painel === "lead" && (
          <form className="flex flex-wrap items-end gap-2 rounded-xl border border-linha p-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await agir({ acao: "criar_lead", codigo_imovel: lead.codigo, rodizio: lead.rodizio })) setPainel("");
          }}>
            <label className="text-xs">Código do imóvel de interesse
              <input value={lead.codigo} onChange={(e) => setLead({ ...lead, codigo: e.target.value })} className={CAMPO_COMPACTO + " mt-1 block"} placeholder="AIB-000031" />
            </label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={lead.rodizio} onChange={(e) => setLead({ ...lead, rodizio: e.target.checked })} /> Distribuir pelo rodízio (desmarcado: fica comigo)</label>
            <button disabled={ocupado} className="btn-verde px-3 py-1.5 text-sm">Criar lead</button>
          </form>
        )}
        {painel === "crm" && (
          <form className="flex flex-wrap items-end gap-2 rounded-xl border border-linha p-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await agir({ acao: "abrir_crm", pipeline_id: crm.pipeline, titulo: crm.titulo })) setPainel("");
          }}>
            <label className="text-xs">Funil
              <select value={crm.pipeline} onChange={(e) => setCrm({ ...crm, pipeline: e.target.value })} className={CAMPO_COMPACTO + " mt-1 block"}>
                {d.pipelines.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
            </label>
            <label className="text-xs">Título (opcional)
              <input value={crm.titulo} onChange={(e) => setCrm({ ...crm, titulo: e.target.value })} className={CAMPO_COMPACTO + " mt-1 block"} placeholder={`WhatsApp · ${c.nome || c.telefone}`} />
            </label>
            <button disabled={ocupado} className="btn-verde px-3 py-1.5 text-sm">Abrir item</button>
          </form>
        )}
        {painel === "etiquetas" && (
          <form className="flex flex-wrap items-end gap-2 rounded-xl border border-linha p-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await agir({ acao: "etiquetas", etiquetas: etiquetas.split(",") })) setPainel("");
          }}>
            <label className="flex-1 text-xs">Etiquetas separadas por vírgula
              <input value={etiquetas} onChange={(e) => setEtiquetas(e.target.value)} className={CAMPO_COMPACTO + " mt-1 w-full"} placeholder="compra, urgente" />
            </label>
            {!!d.etiquetas_catalogo?.length && (
              <span className="flex w-full flex-wrap gap-1">
                {d.etiquetas_catalogo.filter((t) => !etiquetas.split(",").map((x) => x.trim()).includes(t.nome)).map((t) => (
                  <button key={t.nome} type="button" onClick={() => setEtiquetas([...etiquetas.split(",").map((x) => x.trim()).filter(Boolean), t.nome].join(", "))}
                    className="flex items-center gap-1 rounded-full border border-linha px-2 py-0.5 text-[11px] hover:border-verde">
                    <span className="size-2 rounded-full" style={{ background: t.cor }} />+ {t.nome}
                  </button>
                ))}
              </span>
            )}
            <button disabled={ocupado} className="btn-verde px-3 py-1.5 text-sm">Salvar</button>
          </form>
        )}
        {participantes && (
          <form className="space-y-2 rounded-xl border border-linha p-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await agir({ acao: "participantes", ids: participantes })) setParticipantes(null);
          }}>
            <p className="text-xs text-texto-2">Quem seguir a conversa recebe aviso a cada mensagem nova do cliente, além do responsável.</p>
            <div className="grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-2">
              {d.equipe.map((p) => (
                <label key={p.user_id} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={participantes.includes(p.user_id)}
                    onChange={(e) => setParticipantes(e.target.checked ? [...participantes, p.user_id] : participantes.filter((x) => x !== p.user_id))} />
                  {p.nome}
                </label>
              ))}
            </div>
            <button disabled={ocupado} className="btn-verde px-3 py-1.5 text-sm">Salvar participantes</button>
          </form>
        )}
        {copiloto && (
          <div className="space-y-2 rounded-xl border border-ouro/50 bg-ouro/10 p-3 text-sm">
            <p className="flex items-center gap-1 text-xs font-semibold text-texto-2"><Sparkles className="size-3.5 text-ouro" /> Copiloto · {copiloto.modo === "resumir" ? "resumo do atendimento" : "sugestão de resposta (revise antes de enviar)"}</p>
            <p className="whitespace-pre-wrap text-texto">{copiloto.texto}</p>
            <div className="flex gap-2">
              {copiloto.modo === "sugerir"
                ? <button type="button" onClick={() => { setNota(false); setTexto(copiloto.texto); setCopiloto(null); }} className="btn-verde px-3 py-1 text-xs">Usar na resposta</button>
                : <button type="button" onClick={() => { setNota(true); setTexto("Resumo: " + copiloto.texto); setCopiloto(null); }} className="btn-verde px-3 py-1 text-xs">Guardar como nota interna</button>}
              <button type="button" onClick={() => setCopiloto(null)} className="btn-contorno px-3 py-1 text-xs">Descartar</button>
            </div>
          </div>
        )}
      {d.pode.editar_whatsapp&&<button type="button" className="text-xs text-verde underline" disabled={ocupado} onClick={async()=>{
          setOcupado(true);setErro("");
          try{const r=await fetch(`/api/admin/atendimento/${id}/avatar`,{method:"POST"});const j=await r.json();if(!r.ok)throw Error(j.error);
            if(j.resultado==="indisponivel")setErro("A foto não está disponível na conta do contato.");
            else if(j.resultado==="recente")setErro("A foto foi consultada recentemente.");else await carregar();}
          catch(e){setErro(e instanceof Error?e.message:"Falha ao consultar a foto.");}finally{setOcupado(false);}
        }}>Atualizar foto do WhatsApp</button>}
      </header>

      {/* mensagens + histórico */}
      {busca !== null ? (
        <div className="flex items-center gap-2 border-b border-linha px-4 py-2">
          <Search className="size-4 text-texto-2" />
          <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nesta conversa"
            className={CAMPO_COMPACTO + " flex-1"} aria-label="Buscar nesta conversa" />
          <button type="button" onClick={() => setBusca(null)} aria-label="Fechar busca" className="text-texto-2 hover:text-texto"><X className="size-4" /></button>
        </div>
      ) : (
        <div className="flex justify-end border-b border-linha px-4 py-1">
          <button type="button" onClick={() => setBusca("")} className="inline-flex items-center gap-1 text-xs text-texto-2 hover:text-texto"><Search className="size-3.5" /> Buscar nesta conversa</button>
        </div>
      )}
      <div ref={lista} onScroll={(ev) => {
        const el = ev.currentTarget;
        noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      }} className="max-h-[62vh] min-h-[360px] flex-1 space-y-2 overflow-y-auto bg-superficie-2/50 p-4">
        {d.cursor_anterior && <div className="text-center">
          <button type="button" disabled={buscandoAnteriores} onClick={carregarAnteriores} className="btn-contorno px-3 py-1 text-xs">
            {buscandoAnteriores ? "Carregando…" : "Carregar mensagens anteriores"}
          </button>
          {erroAnteriores && <p role="alert" className="mt-1 text-xs text-critico">{erroAnteriores}</p>}
        </div>}
        {linha.map((i) => i.t === "m" ? (
          <div data-registro key={"m" + i.v.id} className={"max-w-[80%] rounded-xl px-3 py-2 text-sm " + (i.v.direcao === "saida" ? "bolha-saida ml-auto rounded-br-sm bg-verde text-white" : "mr-auto rounded-bl-sm border border-linha bg-superficie text-texto")}>
            {i.v.status === "apagada" ? <p className="italic opacity-80">Mensagem apagada</p> : <>
              <MidiaRecebida m={i.v} />
              {i.v.texto && !(MIDIA.includes(i.v.tipo) && i.v.texto === `[${i.v.tipo}]`) && <p className="whitespace-pre-wrap">{i.v.texto}</p>}
            </>}
            <p className={"mt-0.5 text-[11px] " + (i.v.direcao === "saida" ? "detalhe-envio text-right text-white/75" : "text-texto-2")}>
              {hora(i.v.created_at)}
              {i.v.direcao === "saida" && ` · ${i.v.origem_dispositivo ? "dispositivo" : i.v.enviado_por ? nomeDe.get(i.v.enviado_por) ?? "equipe" : "robô"}`}
              {i.v.direcao === "saida" && i.v.status && ` · ${i.v.status === "read" ? "lida" : i.v.status === "delivered" ? "entregue" : i.v.status === "failed" ? "falhou" : "enviada"}`}
              {i.v.editada_em && " · editada"}
              {d.pode.editar_whatsapp && !i.v.origem_dispositivo && i.v.tem_id_provedor && permiteEditarSaida(i.v,d.eu,d.papel==="administrador",Date.now()) &&
                <button type="button" className="ml-2 underline" disabled={ocupado} onClick={()=>void editarRegistro("mensagem",i.v.id,i.v.texto??"")}>Editar mensagem</button>}
              {i.v.erro && <span className="font-semibold text-ouro"> · {i.v.erro}</span>}
              {i.v.direcao === "saida" && !i.v.origem_dispositivo && i.v.status !== "apagada" && (i.v.enviado_por === d.eu || d.pode.triar)
                && Date.now() - new Date(i.v.created_at).getTime() < 48 * 3600_000 && (
                <button type="button" disabled={ocupado} title="Apagar para todos" aria-label="Apagar mensagem"
                  onClick={() => { if (confirm("Apagar esta mensagem para o cliente também?")) void agir({ acao: "apagar", mensagem_id: i.v.id }); }}
                  className="ml-1.5 inline-flex align-middle opacity-70 hover:opacity-100"><Trash2 className="size-3" /></button>
              )}
            </p>
          </div>
        ) : i.v.acao === "nota" ? (
          <div data-registro key={"e" + i.v.id} className="mx-auto max-w-[85%] rounded-xl border border-ouro/50 bg-ouro/10 px-3 py-2 text-sm">
            <p className="flex items-center gap-1 text-[11px] font-semibold text-texto-2"><Lock className="size-3" /> Nota interna · {i.v.autor ? nomeDe.get(i.v.autor) ?? "equipe" : ""} · {hora(i.v.created_at)}</p>
            <p className="whitespace-pre-wrap text-texto">{i.v.texto}</p>
            {i.v.editada_em && <span className="text-xs text-texto-2">Nota editada</span>}
            {d.pode.editar && i.v.autor && (i.v.autor===d.eu||d.papel==="administrador") && <button type="button" className="ml-2 text-xs text-verde underline" disabled={ocupado} onClick={()=>void editarRegistro("nota",i.v.id,i.v.texto??"")}>Editar nota</button>}
          </div>
        ) : (
          <p data-registro key={"e" + i.v.id} className="text-center text-[11px] text-texto-2">
            {ACAO[i.v.acao] ?? i.v.acao}
            {(i.v.para_setor !== i.v.de_setor || ["triagem", "transferencia"].includes(i.v.acao)) && (i.v.de_setor || i.v.para_setor) ? `: ${nomeSetor(i.v.de_setor)} → ${nomeSetor(i.v.para_setor)}` : ""}
            {i.v.para_user && i.v.acao !== "assumir" ? ` (para ${nomeDe.get(i.v.para_user) ?? "alguém"})` : ""}
            {i.v.autor ? ` · ${nomeDe.get(i.v.autor) ?? "equipe"}` : ""}
            {i.v.texto ? ` · ${i.v.texto}` : ""} · {hora(i.v.created_at)}
          </p>
        ))}
        {!linha.length && <p className="text-sm text-texto-2">Nenhuma mensagem ainda.</p>}
      </div>

      {/* resposta */}
      {d.pode.modelos_meta && <div className="border-t border-linha px-4 py-2"><EnviarModeloAtendimento key={c.id} conversa={c.id} enviado={carregar}/></div>}
      <form className="relative space-y-2 border-t border-linha p-3" onSubmit={async (e) => {
        e.preventDefault();
        if (!texto.trim()) return;
        if (await agir(nota ? { acao: "nota", texto } : { acao: "responder", texto })) setTexto("");
      }}>
        {!!mencoes.length && (
          <ul className="absolute bottom-full left-3 right-3 mb-1 divide-y divide-linha overflow-hidden rounded-xl border border-linha bg-superficie shadow-lg">
            {mencoes.map((p) => (
              <li key={p.user_id}><button type="button" onClick={() => setTexto(texto.replace(/@([^\s@]{0,20})$/, "@" + p.nome + " "))} className="block w-full px-3 py-2 text-left text-sm hover:bg-superficie-2">
                @{p.nome} <span className="text-xs text-texto-2">recebe aviso desta nota</span>
              </button></li>
            ))}
          </ul>
        )}
        {emojis && (
          <div className="absolute bottom-full right-3 mb-1 grid w-72 grid-cols-8 gap-1 rounded-xl border border-linha bg-superficie p-2 shadow-lg">
            {EMOJIS.map((e) => <button key={e} type="button" onClick={() => { setTexto(texto + e); setEmojis(false); }} className="rounded p-1 text-lg hover:bg-superficie-2">{e}</button>)}
          </div>
        )}
        {!!sugestoes.length && (
          <ul className="absolute bottom-full left-3 right-3 mb-1 divide-y divide-linha overflow-hidden rounded-xl border border-linha bg-superficie shadow-lg">
            {sugestoes.map((r) => (
              <li key={r.id}><button type="button" onClick={() => setTexto(r.texto)} className="block w-full px-3 py-2 text-left text-sm hover:bg-superficie-2">
                <strong>/{r.atalho}</strong> · {r.titulo}<span className="block truncate text-xs text-texto-2">{r.texto}</span>
              </button></li>
            ))}
          </ul>
        )}
        <div className="flex gap-1 text-xs font-semibold">
          <button type="button" onClick={() => setNota(false)} className={"rounded-md px-2.5 py-1 " + (!nota ? "bg-verde text-white" : "text-texto-2 hover:bg-superficie-2")}>Responder</button>
          <button type="button" onClick={() => setNota(true)} className={"inline-flex items-center gap-1 rounded-md px-2.5 py-1 " + (nota ? "bg-ouro/20 text-texto" : "text-texto-2 hover:bg-superficie-2")}><Lock className="size-3" /> Nota interna</button>
          <button type="button" onClick={() => setEmojis(!emojis)} aria-label="Emoji" title="Emoji" className="ml-auto rounded-md px-2 py-1 text-texto-2 hover:bg-superficie-2"><Smile className="size-4" /></button>
          {nota && <span className="self-center font-normal text-texto-2">Use @nome para avisar um colega</span>}
          {!nota && d.atendente?.assinar && <span className="self-center font-normal text-texto-2">Vai com a sua assinatura</span>}
        </div>
        <div className="flex gap-2">
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
            placeholder={nota ? "Nota interna (o cliente não vê)…" : d.configurado ? "Escreva uma resposta… (Enter envia · Shift+Enter quebra linha · / respostas rápidas)" : `${canalDoContatoRotulo(c.telefone)} não configurado: só notas internas`}
            className={CAMPO_COMPACTO + " flex-1 resize-y " + (nota ? "border-ouro" : "")} />
          {!nota && d.configurado && canalDoContatoRotulo(c.telefone) === "WhatsApp" && (
            <div className="flex flex-col gap-1 self-end">
              <input ref={arquivoRef} type="file" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0]; e.target.value = "";
                if (f) void enviarArquivo(f, f.name);
              }} />
              <button type="button" disabled={ocupado || gravando} onClick={() => arquivoRef.current?.click()} title="Anexar foto, vídeo ou documento (o texto escrito vai como legenda)"
                aria-label="Anexar arquivo" className="btn-contorno grid size-9 place-items-center p-0 disabled:opacity-60"><Paperclip className="size-4" /></button>
              <button type="button" disabled={ocupado && !gravando} onClick={() => void alternarGravacao()} title={gravando ? "Parar e enviar o áudio" : "Gravar áudio"}
                aria-label={gravando ? "Parar e enviar o áudio" : "Gravar áudio"}
                className={"grid size-9 place-items-center rounded-lg border p-0 " + (gravando ? "animate-pulse border-critico bg-critico text-white" : "btn-contorno")}>
                {gravando ? <Square className="size-4" /> : <Mic className="size-4" />}
              </button>
            </div>
          )}
          <button disabled={ocupado || (!nota && !d.configurado)} className="btn-verde inline-flex items-center gap-1.5 self-end px-4 py-2 text-sm disabled:opacity-60"><Send className="size-4" /> Enviar</button>
        </div>
        {erro && <p className="text-xs text-critico" role="alert">{erro}</p>}
      </form>
    </div>

    {/* painel do contato (como no atendimento da Arini Negócios) */}
    {lateral && (
      <aside className="w-72 shrink-0 space-y-4 overflow-y-auto border-l border-linha bg-superficie-2/40 p-4 text-sm" aria-label="Painel do contato">
        <section className="space-y-1">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-texto-2">Contato</h3>
          <p className="font-semibold text-texto">{c.nome || contatoRotulo(c.telefone)}</p>
          <p className="text-xs text-texto-2">{canalDoContatoRotulo(c.telefone)}{canalDoContatoRotulo(c.telefone) === "WhatsApp" ? " · " + contatoRotulo(c.telefone) : ""}</p>
          {c.perfil_tipo && <p className="text-xs text-texto-2">{PERFIL_LABEL[c.perfil_tipo] ?? c.perfil_tipo}{d.perfil ? ` · ${d.perfil.nome}${d.perfil.email ? " · " + d.perfil.email : ""}` : ""}</p>}
          <p className="text-xs text-texto-2">Desde {hora(c.created_at)}</p>
          {d.contato?.bloqueado && <p className="rounded-md bg-critico/10 px-2 py-1 text-xs font-semibold text-critico">Bloqueado{d.contato.bloqueado.motivo ? `: ${d.contato.bloqueado.motivo}` : ""}</p>}
        </section>
        <section className="space-y-1">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-texto-2">Conversa</h3>
          <p className="text-xs text-texto-2">{c.codigo} · {STATUS_LABEL[c.status] ?? c.status} · {nomeSetor(c.setor)}</p>
          <p className="text-xs text-texto-2">Prioridade {PRIORIDADE[c.prioridade ?? "normal"]?.rotulo ?? "Normal"} · {c.responsavel ? `com ${nomeDe.get(c.responsavel) ?? "responsável"}` : "sem responsável"}</p>
          {!!c.etiquetas.length && <p className="flex flex-wrap gap-1">{c.etiquetas.map((e) => <span key={e} className="rounded-full bg-superficie px-2 text-[11px]">#{e}</span>)}</p>}
        </section>
        <section className="space-y-1">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-texto-2">CRM</h3>
          {d.oportunidade ? <Link className="block text-xs text-verde underline" href={`/admin/oportunidades/${d.oportunidade.id}`}>Negociação {d.oportunidade.codigo} · {d.oportunidade.etapa}</Link> : <p className="text-xs text-texto-2">Sem negociação no Comercial.</p>}
          {d.crm_item && <Link className="block text-xs text-verde underline" href={`/admin/crm/item/${d.crm_item.id}`}>{d.crm_item.codigo} · {d.crm_item.titulo}</Link>}
        </section>
        <section className="space-y-1">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-texto-2">Anexos desta conversa ({anexos.length})</h3>
          {anexos.slice(-12).reverse().map((m) => (
            <a key={m.id} href={`/api/admin/atendimento/midia/${m.id}`} target="_blank" rel="noreferrer" className="block truncate text-xs text-verde underline">
              {({ image: "Foto", audio: "Áudio", video: "Vídeo", document: "Documento", sticker: "Figurinha" } as Record<string, string>)[m.tipo] ?? m.tipo} · {hora(m.created_at)}
            </a>
          ))}
          {!anexos.length && <p className="text-xs text-texto-2">Nenhum arquivo.</p>}
        </section>
        <AppsDaConversa key={c.id} conversa={c.id} apps={d.apps??[]}/>
        {r0185 ? (
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wide text-texto-2">Notas do contato</h3>
            <p className="text-[11px] text-texto-2">Ficam com o contato, em todas as conversas dele.</p>
            <form className="space-y-1" onSubmit={async (e) => { e.preventDefault(); if (notaContato.trim() && await agir({ acao: "nota_contato", texto: notaContato })) setNotaContato(""); }}>
              <textarea value={notaContato} onChange={(e) => setNotaContato(e.target.value)} rows={2} placeholder="Ex.: prefere falar à tarde" className={CAMPO_COMPACTO + " w-full"} />
              <button disabled={ocupado || !notaContato.trim()} className="btn-verde px-3 py-1 text-xs">Salvar nota</button>
            </form>
            {(d.contato?.notas ?? []).map((n) => (
              <div key={n.id} className="rounded-lg border border-linha bg-superficie p-2 text-xs">
                <p className="whitespace-pre-wrap text-texto">{n.texto}</p>
                <p className="mt-1 flex items-center justify-between text-[11px] text-texto-2">
                  <span>{n.autor ? nomeDe.get(n.autor) ?? "equipe" : "equipe"} · {hora(n.created_at)}</span>
                  {(n.autor === d.eu || d.pode.triar) && <button type="button" onClick={() => void agir({ acao: "remover_nota_contato", nota_id: n.id })} aria-label="Remover nota" className="hover:text-critico"><Trash2 className="size-3" /></button>}
                </p>
              </div>
            ))}
          </section>
        ) : <p className="text-xs text-texto-2">Notas do contato, prioridade e bloqueio aparecem depois da migration 0185.</p>}
        {r0185 && d.pode.triar && (
          <section>
            {d.contato?.bloqueado
              ? <button type="button" disabled={ocupado} onClick={() => void agir({ acao: "desbloquear" })} className="btn-contorno w-full px-3 py-1.5 text-xs">Desbloquear contato</button>
              : <button type="button" disabled={ocupado} onClick={() => {
                  const motivo = prompt("Bloquear este contato? As mensagens novas dele não vão abrir conversa. Motivo (opcional):");
                  if (motivo !== null) void agir({ acao: "bloquear", motivo });
                }} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-critico/50 px-3 py-1.5 text-xs font-semibold text-critico hover:bg-critico/10"><Ban className="size-3.5" /> Bloquear contato</button>}
          </section>
        )}
      </aside>
    )}
    </div>
  );
}

/** Foto, áudio, vídeo ou documento do cliente (áudio do Carlos, 01/12/2026: "o WhatsApp não está aparecendo as fotos"). */
const MIDIA = ["image", "audio", "video", "document", "sticker"];
function AudioDaConversa({ url, falha }: { url: string; falha: () => void }) {
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (player.current) return prepararDuracaoDoAudio(player.current);
  }, [url]);
  return <audio ref={player} controls preload="none" src={url} onError={falha} className="mb-1 w-64 max-w-full" />;
}

function MidiaRecebida({ m }: { m: Msg }) {
  const [falhou, setFalhou] = useState(false);
  if (!MIDIA.includes(m.tipo)) return null;
  const url = `/api/admin/atendimento/midia/${m.id}`;
  if (falhou) return <p className="text-xs text-texto-2">Não foi possível abrir este anexo no histórico da conversa.</p>;
  if (m.tipo === "image" || m.tipo === "sticker") {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="mb-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element -- arquivo privado, servido pela própria API */}
        <img src={url} alt="Foto da conversa" loading="lazy" onError={() => setFalhou(true)}
          className={"rounded-lg " + (m.tipo === "sticker" ? "size-28 object-contain" : "max-h-72 w-auto max-w-full object-cover")} />
      </a>
    );
  }
  if (m.tipo === "audio") return <AudioDaConversa url={url} falha={() => setFalhou(true)} />;
  if (m.tipo === "video") return <video controls preload="metadata" src={url} onError={() => setFalhou(true)} className="mb-1 max-h-72 max-w-full rounded-lg" />;
  return <a href={url} target="_blank" rel="noreferrer" className="mb-1 block text-sm font-semibold text-verde underline">Abrir documento enviado</a>;
}
