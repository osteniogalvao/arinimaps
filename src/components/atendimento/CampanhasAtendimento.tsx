"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Copy, Megaphone, MonitorSmartphone, Pause, Play, Plus, Send, Trash2, Users } from "lucide-react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";
import {
  PUBLICO_DISPARO_VAZIO, PUBLICO_SITE_VAZIO, RODAPE_DISPARO, STATUS_CAMPANHA, personalizar,
  type Campanha, type PublicoDisparo, type PublicoSite, type StatusCampanha, type TipoCampanha,
} from "@/lib/atendimento-campanhas";

type Opcao = { id: string; nome: string };
type Form = {
  id?: string; tipo: TipoCampanha; nome: string; mensagem: string; agendado_para: string; limite_dia: number;
  status: StatusCampanha; disparo: PublicoDisparo; site: PublicoSite;
};

const COR: Record<StatusCampanha, string> = {
  rascunho: "border-linha text-texto-2", agendada: "border-sky-500/40 text-sky-600 dark:text-sky-300",
  enviando: "border-amber-500/40 text-amber-600 dark:text-amber-300", pausada: "border-linha text-texto-2",
  concluida: "border-emerald-500/40 text-emerald-600 dark:text-emerald-300", cancelada: "border-critico/40 text-critico",
  ativa: "border-emerald-500/40 text-emerald-600 dark:text-emerald-300",
};
const ROTULO = "mb-1 block text-xs font-semibold text-texto-2";

/** datetime-local ↔ ISO, no fuso do navegador. */
function paraLocal(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const dataHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const etiquetas = (t: string) => t.split(/[,\s]+/).map((x) => x.replace(/^#/, "").trim().toLowerCase()).filter(Boolean);

function Escolhas({ opcoes, marcados, mudar }: { opcoes: Opcao[]; marcados: string[]; mudar: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {opcoes.map((o) => {
        const sim = marcados.includes(o.id);
        return (
          <button key={o.id} type="button" aria-pressed={sim} onClick={() => mudar(sim ? marcados.filter((x) => x !== o.id) : [...marcados, o.id])}
            className={"rounded-full border px-2.5 py-1 text-xs font-medium transition-colors " + (sim ? "border-verde bg-verde text-white" : "border-linha text-texto-2 hover:text-texto")}>
            {o.nome}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Campanhas do atendimento (0182), como no CRM da Arini Negócios: disparo pelo
 * WhatsApp para quem já conversou com a ARINI, e campanha "ao vivo" no chat do site.
 */
export default function CampanhasAtendimento({ setores, perfis, caixas }: { setores: Opcao[]; perfis: Opcao[]; caixas:Opcao[] }) {
  const [campanhas, setCampanhas] = useState<Campanha[]>([]);
  const [pode, setPode] = useState(false);
  const [aba, setAba] = useState<TipoCampanha>("disparo");
  const [form, setForm] = useState<Form | null>(null);
  const [previa, setPrevia] = useState<{ total: number; exemplos: string[] } | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const r = await fetch("/api/admin/atendimento/campanhas", { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    setCampanhas(j.campanhas ?? []); setPode(!!j.pode); setErro(j.error ?? "");
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function enviar(corpo: Record<string, unknown>) {
    setOcupado(true); setErro(""); setAviso("");
    const r = await fetch("/api/admin/atendimento/campanhas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error ?? "Falha."); return null; }
    await carregar();
    return j as Record<string, unknown>;
  }

  function abrir(c?: Campanha, tipo: TipoCampanha = aba) {
    setPrevia(null); setErro(""); setAviso("");
    setForm(c ? {
      id: c.id, tipo: c.tipo, nome: c.nome, mensagem: c.mensagem, agendado_para: paraLocal(c.agendado_para), limite_dia: c.limite_dia, status: c.status,
      disparo: c.tipo === "disparo" ? { ...PUBLICO_DISPARO_VAZIO, ...(c.publico as PublicoDisparo) } : { ...PUBLICO_DISPARO_VAZIO },
      site: c.tipo === "site" ? { ...PUBLICO_SITE_VAZIO, ...(c.publico as PublicoSite) } : { ...PUBLICO_SITE_VAZIO },
    } : { tipo, nome: "", mensagem: "", agendado_para: "", limite_dia: 150, status: "rascunho", disparo: { ...PUBLICO_DISPARO_VAZIO }, site: { ...PUBLICO_SITE_VAZIO } });
  }

  async function salvar() {
    if (!form) return null;
    const j = await enviar({
      acao: "salvar", id: form.id, tipo: form.tipo, nome: form.nome, mensagem: form.mensagem, limite_dia: form.limite_dia,
      agendado_para: form.agendado_para ? new Date(form.agendado_para).toISOString() : null,
      publico: form.tipo === "site" ? form.site : form.disparo,
    });
    if (j?.id) setForm({ ...form, id: String(j.id) });
    return j ? String(j.id) : null;
  }

  async function calcular() {
    if (!form) return;
    const j = await enviar({ acao: "previa", publico: form.disparo });
    if (j) setPrevia({ total: Number(j.total) || 0, exemplos: (j.exemplos as string[]) ?? [] });
  }

  async function agendar() {
    const id = await salvar();
    if (!id) return;
    const ok = await enviar({ acao: "agendar", id });
    if (ok) { setForm(null); setAviso("Campanha na fila. Ela sai aos poucos, em horário comercial."); }
  }

  async function colocarNoAr() {
    const id = await salvar();
    if (!id) return;
    if (await enviar({ acao: "ativar", id })) { setForm(null); setAviso("Campanha no ar no chat do site."); }
  }

  const lista = campanhas.filter((c) => c.tipo === aba);
  const editavelPublico = form ? form.status === "rascunho" : false;
  const encerrada = form ? ["concluida", "cancelada"].includes(form.status) : false;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {([["disparo", "Disparo pelo WhatsApp", Send], ["site", "Ao vivo no chat do site", MonitorSmartphone]] as const).map(([id, rotulo, Icone]) => (
          <button key={id} type="button" onClick={() => { setAba(id); setForm(null); }} aria-pressed={aba === id}
            className={"inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors " + (aba === id ? "border-verde bg-verde/10 text-texto" : "border-linha text-texto-2 hover:text-texto")}>
            <Icone className="size-4" /> {rotulo}
          </button>
        ))}
        {pode && (
          <button type="button" onClick={() => abrir(undefined, aba)} className="btn-verde ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-sm">
            <Plus className="size-4" /> Nova campanha
          </button>
        )}
      </div>
      {aviso && <p role="status" className="rounded-xl border border-verde/40 bg-verde/10 px-4 py-2 text-sm text-texto">{aviso}</p>}
      {erro && !form && <p role="alert" className="rounded-xl border border-critico/40 bg-critico/10 px-4 py-2 text-sm text-critico">{erro}</p>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="cartao self-start overflow-hidden !p-0">
          <ul className="divide-y divide-linha">
            {lista.map((c) => {
              const pct = c.total ? Math.round(((c.enviados + c.falhas) / c.total) * 100) : 0;
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => abrir(c)}
                    className={"flex w-full items-start gap-3 px-5 py-3 text-left transition-colors hover:bg-superficie-2 " + (form?.id === c.id ? "bg-verde/10" : "")}>
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-ouro/15 text-ouro"><Megaphone className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 font-medium text-texto">{c.nome}
                        <span className={"rounded-full border px-2 text-[10px] font-semibold " + COR[c.status]}>{STATUS_CAMPANHA[c.status]}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-texto-2">{c.mensagem}</span>
                      {c.tipo === "disparo" && c.total > 0 && (
                        <span className="mt-1.5 block">
                          <span className="block h-1.5 overflow-hidden rounded-full bg-superficie-2"><span className="block h-full rounded-full bg-verde" style={{ width: pct + "%" }} /></span>
                          <span className="mt-1 block text-[11px] text-texto-2">{c.enviados} enviadas · {c.falhas} com falha · {c.total} no público{c.ultimo_envio_em ? " · último envio " + dataHora(c.ultimo_envio_em) : ""}</span>
                        </span>
                      )}
                      {c.tipo === "site" && <span className="mt-1 block text-[11px] text-texto-2">Páginas: {(c.publico as PublicoSite).url_contem || "todas"} · depois de {(c.publico as PublicoSite).segundos}s</span>}
                    </span>
                  </button>
                </li>
              );
            })}
            {!lista.length && <li className="px-5 py-10 text-center text-sm text-texto-2">{erro || (aba === "disparo" ? "Nenhum disparo ainda." : "Nenhuma campanha no chat do site ainda.")}</li>}
          </ul>
        </section>

        {form ? (
          <section key={form.id ?? "nova-" + form.tipo} className="cartao space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-texto">{form.id ? form.nome || "Campanha" : form.tipo === "site" ? "Nova campanha no chat do site" : "Novo disparo pelo WhatsApp"}</h2>
              {form.id && <span className={"rounded-full border px-2 text-[11px] font-semibold " + COR[form.status]}>{STATUS_CAMPANHA[form.status]}</span>}
            </div>
            <label className="block"><span className={ROTULO}>Nome</span>
              <input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} maxLength={80} disabled={!pode || encerrada} className={CAMPO_COMPACTO + " w-full"} placeholder="Ex.: Fazendas novas em Iturama" />
            </label>
            <label className="block"><span className={ROTULO}>Mensagem {form.tipo === "disparo" && <span className="font-normal">· use {"{nome}"} para o primeiro nome</span>}</span>
              <textarea value={form.mensagem} onChange={(e) => setForm({ ...form, mensagem: e.target.value })} rows={5} maxLength={1000} disabled={!pode || encerrada} className={CAMPO_COMPACTO + " w-full"} />
            </label>
            {form.tipo === "disparo" && form.mensagem.trim() && (
              <div><span className={ROTULO}>Como chega no WhatsApp</span>
                <p className="whitespace-pre-wrap rounded-2xl rounded-tl-md border border-linha bg-superficie-2 px-4 py-2.5 text-sm text-texto">{personalizar(form.mensagem, "Maria") + RODAPE_DISPARO}</p>
              </div>
            )}

            {form.tipo === "disparo" ? (
              <fieldset disabled={!pode || !editavelPublico} className="space-y-3 rounded-2xl border border-linha p-4">
                <legend className="px-1 text-sm font-semibold text-texto"><Users className="mr-1 inline size-4" /> Público</legend>
                <p className="text-xs text-texto-2">Só contatos que já escreveram para a ARINI pelo WhatsApp. Quem pediu para sair (etiqueta sem-campanhas) nunca recebe.
                  {!editavelPublico && " O público foi fechado quando a campanha entrou na fila."}</p>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.disparo.somente_abertas === true} onChange={e => {
                    setForm({ ...form, disparo: { ...form.disparo, somente_abertas: e.target.checked } }); setPrevia(null);
                  }} /> Somente conversas abertas ou aguardando resposta
                </label>
                <div><span className={ROTULO}>Setor da conversa (nenhum = todos)</span>
                  <label className="block text-sm">Caixa de entrada<select className={CAMPO_COMPACTO+" mt-1 w-full"} value={form.disparo.caixa_id||""} onChange={e=>{setForm({...form,disparo:{...form.disparo,caixa_id:e.target.value}});setPrevia(null);}}><option value="">Todas as caixas</option>{caixas.map(c=><option key={c.id} value={c.id}>{c.nome}</option>)}</select></label>
                  {(["etapas","origens"] as const).map(campo=><label key={campo} className="block text-sm">{campo==="etapas"?"Etapas do funil":"Origens do lead"} (separadas por vírgula)
                    <input className={CAMPO_COMPACTO+" mt-1 w-full"} defaultValue={(form.disparo[campo]??[]).join(", ")} onBlur={e=>{setForm({...form,disparo:{...form.disparo,[campo]:e.target.value.split(",").map(v=>v.trim().toLowerCase()).filter(Boolean)}});setPrevia(null);}}/></label>)}
                  <Escolhas opcoes={[{ id: "central", nome: "Caixa central" }, ...setores]} marcados={form.disparo.setores} mudar={(v) => { setForm({ ...form, disparo: { ...form.disparo, setores: v } }); setPrevia(null); }} />
                </div>
                <div><span className={ROTULO}>Perfil do contato (nenhum = todos)</span>
                  <Escolhas opcoes={perfis} marcados={form.disparo.perfis} mudar={(v) => { setForm({ ...form, disparo: { ...form.disparo, perfis: v } }); setPrevia(null); }} />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className={ROTULO}>Com a etiqueta</span>
                    <input defaultValue={form.disparo.etiquetas.join(", ")} onBlur={(e) => { setForm({ ...form, disparo: { ...form.disparo, etiquetas: etiquetas(e.target.value) } }); setPrevia(null); }} className={CAMPO_COMPACTO + " w-full"} placeholder="ex.: rural, investidor" />
                  </label>
                  <label className="block"><span className={ROTULO}>Sem a etiqueta</span>
                    <input defaultValue={form.disparo.sem_etiquetas.join(", ")} onBlur={(e) => { setForm({ ...form, disparo: { ...form.disparo, sem_etiquetas: etiquetas(e.target.value) } }); setPrevia(null); }} className={CAMPO_COMPACTO + " w-full"} placeholder="ex.: crm-antigo" />
                  </label>
                </div>
                <label className="block"><span className={ROTULO}>Escreveu para a ARINI nos últimos</span>
                  <select value={form.disparo.dias} onChange={(e) => { setForm({ ...form, disparo: { ...form.disparo, dias: Number(e.target.value) } }); setPrevia(null); }} className={CAMPO_COMPACTO}>
                    {[[30, "30 dias"], [90, "90 dias"], [180, "6 meses"], [365, "1 ano"], [0, "qualquer época"]].map(([v, r]) => <option key={v} value={v}>{r}</option>)}
                  </select>
                </label>
                {editavelPublico && (
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={calcular} disabled={ocupado} className="rounded-full border border-linha px-3 py-1.5 text-sm font-semibold text-texto hover:bg-superficie-2">Calcular público</button>
                    {previa && <span className="text-sm text-texto"><strong>{previa.total}</strong> contatos{previa.exemplos.length ? <span className="text-texto-2"> · {previa.exemplos.join(", ")}{previa.total > previa.exemplos.length ? "…" : ""}</span> : null}</span>}
                  </div>
                )}
              </fieldset>
            ) : (
              <fieldset disabled={!pode || encerrada} className="grid gap-3 rounded-2xl border border-linha p-4 sm:grid-cols-2">
                <legend className="px-1 text-sm font-semibold text-texto">Onde e quando aparece</legend>
                <label className="block"><span className={ROTULO}>Endereço da página contém (vazio = todas)</span>
                  <input value={form.site.url_contem} onChange={(e) => setForm({ ...form, site: { ...form.site, url_contem: e.target.value } })} className={CAMPO_COMPACTO + " w-full"} placeholder="ex.: /imoveis" />
                </label>
                <label className="block"><span className={ROTULO}>Depois de quantos segundos na página</span>
                  <input type="number" min={0} max={300} value={form.site.segundos} onChange={(e) => setForm({ ...form, site: { ...form.site, segundos: Number(e.target.value) } })} className={CAMPO_COMPACTO + " w-full"} />
                </label>
                <p className="text-xs text-texto-2 sm:col-span-2">Aparece num balão sobre o botão da Ari. Quem clica em Responder cai no chat do site, e a conversa entra no Atendimento. O chat do site precisa estar ligado em Configurações.</p>
              </fieldset>
            )}

            {form.tipo === "disparo" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className={ROTULO}>Começar em (vazio = agora)</span>
                  <input type="datetime-local" value={form.agendado_para} onChange={(e) => setForm({ ...form, agendado_para: e.target.value })} disabled={!pode || encerrada} className={CAMPO_COMPACTO + " w-full"} />
                </label>
                <label className="block"><span className={ROTULO}>Limite por dia</span>
                  <input type="number" min={1} max={500} value={form.limite_dia} onChange={(e) => setForm({ ...form, limite_dia: Number(e.target.value) })} disabled={!pode || encerrada} className={CAMPO_COMPACTO + " w-full"} />
                </label>
                <p className="text-xs text-texto-2 sm:col-span-2">Para o WhatsApp não bloquear o número, o envio vai devagar: só em horário comercial (seg a sex 8h–19h, sáb 8h–12h), com pausa entre as mensagens, e cada contato recebe no máximo uma campanha por dia.</p>
              </div>
            )}

            {erro && <p role="alert" className="text-sm text-critico">{erro}</p>}
            {pode && (
              <div className="flex flex-wrap items-center gap-2 border-t border-linha pt-4">
                {!encerrada && <button type="button" onClick={() => void salvar().then((id) => id && setAviso("Campanha salva."))} disabled={ocupado} className="rounded-full border border-linha px-3.5 py-1.5 text-sm font-semibold text-texto hover:bg-superficie-2">Salvar</button>}
                {form.tipo === "disparo" && form.status === "rascunho" && (
                  <button type="button" onClick={agendar} disabled={ocupado} className="btn-verde inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm"><Send className="size-4" /> Pôr na fila de envio</button>
                )}
                {form.tipo === "site" && ["rascunho"].includes(form.status) && (
                  <button type="button" onClick={colocarNoAr} disabled={ocupado} className="btn-verde inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm"><Play className="size-4" /> Pôr no ar</button>
                )}
                {form.id && ["agendada", "enviando", "ativa"].includes(form.status) && (
                  <button type="button" onClick={() => void enviar({ acao: "pausar", id: form.id }).then((j) => j && setForm({ ...form, status: "pausada" }))} disabled={ocupado} className="inline-flex items-center gap-1.5 rounded-full border border-linha px-3.5 py-1.5 text-sm font-semibold text-texto hover:bg-superficie-2"><Pause className="size-4" /> Pausar</button>
                )}
                {form.id && form.status === "pausada" && (
                  <button type="button" onClick={() => void enviar({ acao: "retomar", id: form.id }).then((j) => j && setForm({ ...form, status: form.tipo === "site" ? "ativa" : "agendada" }))} disabled={ocupado} className="btn-verde inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm"><Play className="size-4" /> Retomar</button>
                )}
                {form.id && (
                  <button type="button" onClick={() => void enviar({ acao: "duplicar", id: form.id }).then((j) => j && setAviso("Cópia criada como rascunho."))} disabled={ocupado} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-texto-2 hover:text-texto"><Copy className="size-4" /> Duplicar</button>
                )}
                {form.id && !encerrada && form.status !== "rascunho" && (
                  <button type="button" onClick={() => void enviar({ acao: "cancelar", id: form.id }).then((j) => j && setForm({ ...form, status: "cancelada" }))} disabled={ocupado} className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-critico hover:bg-critico/10"><Ban className="size-4" /> Cancelar</button>
                )}
                {form.id && ["rascunho", "pausada", "concluida", "cancelada"].includes(form.status) && (
                  <button type="button" onClick={() => void enviar({ acao: "remover", id: form.id }).then((j) => j && setForm(null))} disabled={ocupado} className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-critico hover:bg-critico/10"><Trash2 className="size-4" /> Remover</button>
                )}
              </div>
            )}
          </section>
        ) : (
          <section className="cartao grid place-items-center px-6 py-16 text-center text-sm text-texto-2">
            <div className="max-w-sm space-y-2">
              <Megaphone className="mx-auto size-8 text-ouro" />
              <p>{aba === "disparo"
                ? "Mande uma mensagem para quem já conversou com a ARINI, por setor, perfil ou etiqueta. Quem responder cai no Atendimento normalmente."
                : "Mostre uma mensagem a quem está navegando no site, num balão sobre o botão da Ari."}</p>
              {!pode && <p className="text-xs">Campanhas ficam com a Diretoria, o Marketing e a recepção do atendimento.</p>}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
