"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Copy, Crown, Link2, Plus, UserMinus, X } from "lucide-react";
import { enviarJson } from "@/lib/api/enviar";
import { SETORES } from "@/lib/setores";
import { SENHA_MIN } from "@/lib/seguranca/senha";
import { CARGO_MAX, CARGOS_SUGERIDOS } from "@/lib/equipe";
import { CAMPO, Etiqueta, ROTULO } from "@/components/ui/Pagina";
import CampoSenha from "@/components/ui/CampoSenha";

export type Pessoa = {
  user_id: string; nome: string; email: string; diretoria: boolean; ativo: boolean;
  setores: string[]; gestor: string[]; cargo: string | null; recepcao: boolean;
  acesso: "operador" | "leitura";
};

const SETORES_EQUIPE = SETORES.filter((s) => s.id !== "diretoria");

/** Função da pessoa, editável por quem organiza o setor. */
function Funcao({ p, pode, salvar }: { p: Pessoa; pode: boolean; salvar: (cargo: string) => Promise<boolean> }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(p.cargo ?? "");
  if (!pode) return p.cargo ? <span className="text-sm text-texto-2">{p.cargo}</span> : null;
  if (!editando) {
    return (
      <button type="button" onClick={() => { setValor(p.cargo ?? ""); setEditando(true); }}
        className="text-sm text-texto-2 underline decoration-dotted underline-offset-4 hover:text-texto">
        {p.cargo || "definir função"}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <input autoFocus list="funcoes-sugeridas" maxLength={CARGO_MAX} value={valor} onChange={(e) => setValor(e.target.value)}
        onKeyDown={async (e) => { if (e.key === "Enter" && await salvar(valor)) setEditando(false); if (e.key === "Escape") setEditando(false); }}
        className="w-44 rounded-lg border border-linha-forte bg-superficie-2 px-2.5 py-1 text-sm text-texto" placeholder="Ex.: Corretor" />
      <button type="button" className="btn-verde px-2.5 py-1 text-xs" onClick={async () => { if (await salvar(valor)) setEditando(false); }}>Salvar</button>
      <button type="button" aria-label="Cancelar" className="text-texto-2" onClick={() => setEditando(false)}><X className="size-4" /></button>
    </span>
  );
}

/** Acesso criado com senha: mensagem pronta para copiar ou mandar no WhatsApp (Carlos, 28/11/2026). */
function AcessoPronto({ nome, email, senha, entrar, telefone, aoFechar }: { nome: string; email: string; senha: string; entrar: string; telefone: string; aoFechar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Olá, ${nome || "tudo bem"}! Seu acesso à Central ARINI está pronto.\nEntre por: ${entrar}\nE-mail: ${email}\nSenha: ${senha}\nDepois do primeiro acesso, troque a senha em Meu painel.`;
  const numero = telefone.replace(/\D/g, "");
  const wa = "https://wa.me/" + (numero.length <= 11 ? "55" + numero : numero) + "?text=" + encodeURIComponent(texto);
  return (
    <div className="cartao border-verde/40 p-5 space-y-3" role="status">
      <div className="flex items-start justify-between gap-3">
        <p className="font-semibold text-texto">Acesso de {nome || email} pronto</p>
        <button type="button" aria-label="Fechar" onClick={aoFechar} className="text-texto-2 hover:text-texto"><X className="size-4" /></button>
      </div>
      <textarea readOnly rows={5} value={texto} onFocus={(e) => e.currentTarget.select()} aria-label="Mensagem de acesso"
        className="w-full rounded-lg border border-linha-forte bg-superficie-2 px-3 py-2 text-sm text-texto" />
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn-verde px-4 py-2 text-sm"
          onClick={() => navigator.clipboard.writeText(texto).then(() => setCopiado(true)).catch(() => undefined)}>
          {copiado ? "Copiado" : "Copiar mensagem"}
        </button>
        {numero.length >= 10 && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-contorno px-4 py-2 text-sm">Mandar no WhatsApp</a>}
      </div>
      <p className="text-xs text-texto-2">A senha aparece só agora. Ao fechar, ela não fica guardada na tela.</p>
    </div>
  );
}

/**
 * Link de primeiro acesso, para mandar à pessoa (WhatsApp ou e-mail). Mostrado
 * uma vez, logo depois do convite ou de "Gerar link".
 */
function LinkGerado({ link, nome, aoFechar }: { link: string; nome: string; aoFechar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Olá, ${nome}! Este é o seu acesso à Central ARINI. Abra o link, crie a sua senha e entre com o seu e-mail (vale por 1 hora): ${link}`;
  return (
    <div className="cartao border-verde/40 p-5 space-y-3" role="status">
      <div className="flex items-start justify-between gap-3">
        <p className="font-semibold text-texto">Link de acesso de {nome}</p>
        <button type="button" aria-label="Fechar" onClick={aoFechar} className="text-texto-2 hover:text-texto"><X className="size-4" /></button>
      </div>
      <p className="text-sm text-texto-2">Mande para a pessoa. Ela abre, cria a própria senha e entra com o papel e os setores concedidos. Vale por 1 hora e só funciona uma vez; se vencer, gere outro.</p>
      <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Link de acesso"
        className="w-full rounded-lg border border-linha-forte bg-superficie-2 px-3 py-2 font-mono text-xs text-texto" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-verde inline-flex items-center gap-2 px-4 py-2 text-sm"
          onClick={async () => { await navigator.clipboard?.writeText(link).catch(() => undefined); setCopiado(true); }}>
          <Copy className="size-4" /> {copiado ? "Copiado" : "Copiar link"}
        </button>
        <a className="btn-contorno inline-flex items-center gap-2 px-4 py-2 text-sm" target="_blank" rel="noreferrer"
          href={`https://wa.me/?text=${encodeURIComponent(texto)}`}>Enviar pelo WhatsApp</a>
      </div>
    </div>
  );
}

export default function EquipeSetores({ pessoas, souEu, diretoria, gere, semMigration, setorUnico }: {
  pessoas: Pessoa[]; souEu: string; diretoria: boolean; gere: string[]; semMigration: boolean;
  /** equipe de um setor só (dentro do bloco do setor) */
  setorUnico?: string;
}) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [criando, setCriando] = useState(false);
  const vazio = { role: "analista_arini", confirmar_diretoria: false, nome: "", email: "", senha: "", cargo: "", cpf: "", telefone: "",
    setores: setorUnico && gere.includes(setorUnico) ? [setorUnico] : gere.length === 1 ? [gere[0]] : [] as string[] };
  // convite: por link (a pessoa cria a senha) ou com senha provisória
  const [modo, setModo] = useState<"link" | "senha">("link");
  const [linkGerado, setLinkGerado] = useState<{ link: string; nome: string } | null>(null);
  // acesso com senha: mensagem pronta (e-mail, senha e link de entrar) para mandar à pessoa
  const [acessoPronto, setAcessoPronto] = useState<{ nome: string; email: string; senha: string; entrar: string; telefone: string } | null>(null);
  const [form, setForm] = useState(vazio);
  const [adicionar, setAdicionar] = useState<Record<string, string>>({});

  const equipe = useMemo(() => pessoas.filter((p) => !p.diretoria), [pessoas]);
  const direcao = useMemo(() => pessoas.filter((p) => p.diretoria && p.ativo), [pessoas]);
  const semSetor = equipe.filter((p) => p.ativo && !p.setores.length);
  const organiza = diretoria || gere.length > 0;

  async function chamar(body: Record<string, unknown>, ok?: string, nomeLink?: string) {
    setOcupado(true); setErro(""); setMsg("");
    const r = await enviarJson<{ link?: string; entrar?: string; aviso?: string }>("/api/admin/equipe", "POST", body);
    setOcupado(false);
    if (!r.ok) { setErro([r.erro.mensagem, r.erro.motivo].filter(Boolean).join(" — ")); return false; }
    if (ok) setMsg(r.dados?.aviso ?? ok);
    if (r.dados?.entrar && typeof body.senha === "string")
      setAcessoPronto({ nome: String(body.nome ?? ""), email: String(body.email ?? ""), senha: body.senha, entrar: r.dados.entrar, telefone: String(body.telefone ?? "") });
    if (r.dados?.link) setLinkGerado({ link: r.dados.link, nome: nomeLink ?? "a pessoa" });
    router.refresh();
    return true;
  }
  // num setor só, a tela mostra apenas ele (e quem ainda não tem setor)
  const setoresVisiveis = setorUnico ? SETORES_EQUIPE.filter((s) => s.id === setorUnico) : SETORES_EQUIPE;

  const podeFuncao = (p: Pessoa) => !semMigration && (diretoria || (!p.diretoria && p.setores.some((s) => gere.includes(s))));

  return (
    <div className="space-y-8">
      <datalist id="funcoes-sugeridas">{CARGOS_SUGERIDOS.map((c) => <option key={c} value={c} />)}</datalist>

      {(setorUnico ? gere.includes(setorUnico) : organiza) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-texto-2">
            {diretoria ? "Você organiza todos os setores." : <>Você é gestor de: <strong className="text-texto">{gere.map((s) => SETORES.find((x) => x.id === s)?.nome).join(", ")}</strong>.</>}
          </p>
          <button onClick={() => { setCriando(!criando); setForm(vazio); }}
            className={(criando ? "btn-contorno" : "btn-verde") + " inline-flex items-center gap-2 px-5 py-3 text-sm"}>
            {criando ? <X className="size-4" /> : <Plus className="size-4" />}
            {criando ? "Cancelar" : setorUnico ? "Adicionar pessoa" : "Novo acesso"}
          </button>
        </div>
      )}

      {criando && (
        <div className="cartao p-6 space-y-5">
          <p className="lp-display text-lg text-texto">{setorUnico ? "Adicionar pessoa ao setor" : "Novo acesso da equipe"}</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Como a pessoa vai entrar">
            {([["link", "Por link (a pessoa cria a senha)"], ["senha", "Eu crio a senha da pessoa"]] as const).map(([v, r]) => (
              <button key={v} type="button" role="radio" aria-checked={modo === v} onClick={() => { setModo(v); setForm({ ...form, role: "analista_arini", confirmar_diretoria: false }); }}
                className={"rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors " +
                  (modo === v ? "border-verde bg-verde/10 text-verde" : "border-linha-forte text-texto-2 hover:text-texto")}>
                {r}
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className={ROTULO}>Nome completo</span>
              <input className={CAMPO} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value, confirmar_diretoria: false })} /></label>
            <label className="block"><span className={ROTULO}>E-mail de acesso</span>
              <input className={CAMPO} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value, confirmar_diretoria: false })} /></label>
            <label className="block"><span className={ROTULO}>CPF (opcional)</span>
              <input className={CAMPO} inputMode="numeric" maxLength={18} placeholder="000.000.000-00"
                value={form.cpf} onChange={(e) => setForm({ ...form, cpf: e.target.value })} /></label>
            <label className="block"><span className={ROTULO}>WhatsApp (opcional)</span>
              <input className={CAMPO} inputMode="tel" maxLength={20} placeholder="(34) 99999-9999"
                value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} /></label>
            {modo === "senha" && (
              <label className="block"><span className={ROTULO}>Senha de acesso</span>
                <CampoSenha className={CAMPO} autoComplete="new-password" placeholder={`Mínimo ${SENHA_MIN} caracteres, letras e números`}
                  value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} /></label>
            )}
            {!semMigration && (
              <label className="block"><span className={ROTULO}>Função</span>
                <input className={CAMPO} list="funcoes-sugeridas" maxLength={CARGO_MAX} placeholder="Ex.: Corretor, Recepcionista"
                  value={form.cargo} onChange={(e) => setForm({ ...form, cargo: e.target.value })} /></label>
            )}
          </div>
          {diretoria && !setorUnico && modo === "link" && <label className="block">
            <span className={ROTULO}>Papel da pessoa convidada</span>
            <select className={CAMPO} value={form.role} onChange={e => setForm({ ...form, role: e.target.value, confirmar_diretoria: false })}>
              <option value="analista_arini">Operador nos setores escolhidos</option>
              <option value="admin_central">Diretoria com acesso integral</option>
            </select></label>}
          {form.role === "admin_central" && <label className="flex items-start gap-2 rounded border p-3">
            <input type="checkbox" className="mt-1" checked={form.confirmar_diretoria}
              onChange={e => setForm({ ...form, confirmar_diretoria: e.target.checked })}/>
            <span>Confirmo que esta pessoa poderá operar todos os setores da Central e administrar os acessos da equipe.</span>
          </label>}
          {!setorUnico && form.role !== "admin_central" && <div>
            <p className={ROTULO}>Setores que a pessoa acessa</p>
            <div className="flex flex-wrap gap-2">
              {SETORES_EQUIPE.filter((s) => gere.includes(s.id)).map((s) => {
                const marcado = form.setores.includes(s.id);
                return (
                  <label key={s.id} className={"rounded-lg border px-3 py-1.5 text-sm font-semibold cursor-pointer transition-colors " +
                    (marcado ? "border-verde bg-verde/10 text-verde" : "border-linha-forte text-texto-2 hover:text-texto")}>
                    <input type="checkbox" className="hidden" checked={marcado}
                      onChange={() => setForm({ ...form, setores: marcado ? form.setores.filter((x) => x !== s.id) : [...form.setores, s.id] })} />
                    {s.nome}
                  </label>
                );
              })}
            </div>
          </div>}
          {modo === "link" && <p className="text-sm text-texto-2">A pessoa recebe um link por e-mail para criar a própria senha. O link também aparece aqui, para mandar pelo WhatsApp.</p>}
          <button disabled={ocupado || (form.role === "admin_central" && !form.confirmar_diretoria)} className="btn-ouro px-6 py-3 disabled:opacity-50"
            onClick={async () => {
              const ok = modo === "link"
                ? await chamar({ acao: "convidar", ...form, senha: undefined }, `${form.nome || "Pessoa"} foi adicionada. O convite foi aceito pelo provedor de e-mail.`, form.nome)
                : await chamar({ acao: "criar", ...form }, `Acesso criado para ${form.email}. Mande a mensagem abaixo para a pessoa.`);
              if (ok) { setCriando(false); setForm(vazio); }
            }}>
            {modo === "link" ? "Enviar convite por e-mail" : "Criar acesso"}
          </button>
        </div>
      )}

      {erro && <p role="alert" className="rounded-xl border border-critico/40 bg-critico/10 px-4 py-3 text-sm font-semibold text-critico">{erro}</p>}
      {msg && <p className="rounded-xl border border-verde/30 bg-verde/10 px-4 py-3 text-sm font-semibold text-verde">{msg}</p>}
      {linkGerado && <LinkGerado link={linkGerado.link} nome={linkGerado.nome} aoFechar={() => setLinkGerado(null)} />}
      {acessoPronto && <AcessoPronto {...acessoPronto} aoFechar={() => setAcessoPronto(null)} />}

      {organiza && !setorUnico && semSetor.length > 0 && (
        <div className="cartao border-alerta/40 p-5">
          <p className="font-semibold text-texto">Sem setor ({semSetor.length})</p>
          <p className="mt-1 text-sm text-texto-2">Essas pessoas entram na Central mas não enxergam nenhum setor. Libere um setor abaixo.</p>
          <p className="mt-2 text-sm text-texto">{semSetor.map((p) => p.nome).join(", ")}</p>
        </div>
      )}

      <div className={setorUnico ? "grid gap-5" : "grid gap-5 lg:grid-cols-2"}>
        {setoresVisiveis.map((s) => {
          const membros = equipe.filter((p) => p.setores.includes(s.id));
          const gestores = membros.filter((p) => p.gestor.includes(s.id));
          const organizaEste = gere.includes(s.id);
          const candidatos = equipe.filter((p) => p.ativo && !p.setores.includes(s.id));
          return (
            <section key={s.id} className="cartao overflow-hidden" aria-label={s.nome}>
              <header className="border-b border-linha px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="lp-display text-xl text-texto">{s.nome}</h2>
                  <span className="text-sm text-texto-2">{membros.filter((m) => m.ativo).length} pessoa(s)</span>
                </div>
                <p className="mt-1 text-sm text-texto-2">
                  {gestores.length ? <>Gestor: <strong className="text-texto">{gestores.map((g) => g.nome).join(", ")}</strong></> : "Sem gestor: só a Diretoria organiza este setor."}
                </p>
              </header>
              <ul className="divide-y divide-linha">
                {membros.map((p) => {
                  const ehGestor = p.gestor.includes(s.id);
                  return (
                    <li key={p.user_id} className={"px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 " + (p.ativo ? "" : "opacity-60")}>
                      <div className="min-w-40 flex-1">
                        <p className="font-semibold text-texto">
                          {diretoria || setorUnico === "administrativo" ? <Link className="text-verde hover:underline" href={`/admin/usuarios/${p.user_id}`}>{p.nome}</Link> : p.nome}{p.user_id === souEu && <span className="ml-1.5 text-sm font-normal text-texto-2">(você)</span>}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Funcao key={p.cargo ?? ""} p={p} pode={podeFuncao(p)}
                            salvar={(cargo) => chamar({ acao: "cargo", user_id: p.user_id, cargo })} />
                          {p.email && <span className="text-xs text-texto-2">{p.email}</span>}
                        </div>
                      </div>
                      {ehGestor && <Etiqueta tom="ouro"><Crown className="size-3" /> Gestor</Etiqueta>}
                      {p.acesso === "leitura" && <Etiqueta>Somente leitura</Etiqueta>}
                      {diretoria && !p.gestor.length && <select aria-label={`Perfil de acesso de ${p.nome}`} value={p.acesso}
                        disabled={ocupado} onChange={(e) => chamar({ acao: "acesso", user_id: p.user_id, acesso: e.target.value })}
                        className="rounded-lg border border-linha bg-superficie px-2 py-1 text-xs">
                        <option value="operador">Operador</option><option value="leitura">Somente leitura</option>
                      </select>}
                      {p.recepcao && <Etiqueta tom="verde">Recepção</Etiqueta>}
                      {!p.ativo && <Etiqueta tom="critico">desativado</Etiqueta>}
                      {diretoria && !semMigration && p.ativo && (
                        <button type="button" disabled={ocupado}
                          onClick={() => chamar({ acao: "gestor", user_id: p.user_id, setor: s.id, ligado: !ehGestor })}
                          className="btn-contorno px-3 py-1.5 text-xs disabled:opacity-50">
                          {ehGestor ? "Tirar de gestor" : "Tornar gestor"}
                        </button>
                      )}
                      {organizaEste && p.ativo && p.user_id !== souEu && (
                        <button type="button" disabled={ocupado} title="Gerar um link para a pessoa criar ou trocar a senha"
                          onClick={() => chamar({ acao: "link", user_id: p.user_id }, undefined, p.nome)}
                          className="inline-flex items-center gap-1 rounded-lg border border-linha px-2.5 py-1.5 text-xs font-semibold text-texto-2 hover:border-verde/50 hover:text-verde disabled:opacity-50">
                          <Link2 className="size-3.5" /> Gerar link
                        </button>
                      )}
                      {organizaEste && (diretoria || p.user_id !== souEu) && (
                        <button type="button" disabled={ocupado} title={`Retirar o acesso ao setor ${s.nome}`}
                          onClick={() => chamar({ acao: "setor", user_id: p.user_id, setor: s.id, ligado: false }, `${p.nome} saiu de ${s.nome}.`)}
                          className="inline-flex items-center gap-1 rounded-lg border border-linha px-2.5 py-1.5 text-xs font-semibold text-texto-2 hover:border-critico/50 hover:text-critico disabled:opacity-50">
                          <UserMinus className="size-3.5" /> Retirar
                        </button>
                      )}
                    </li>
                  );
                })}
                {!membros.length && <li className="px-5 py-4 text-sm text-texto-2">Ninguém da equipe neste setor ainda.</li>}
              </ul>
              {organizaEste && candidatos.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-linha bg-superficie-2/40 px-5 py-3">
                  <select aria-label={`Liberar ${s.nome} para`} value={adicionar[s.id] ?? ""}
                    onChange={(e) => setAdicionar({ ...adicionar, [s.id]: e.target.value })}
                    className="min-w-0 flex-1 rounded-lg border border-linha-forte bg-superficie-2 px-3 py-2 text-sm text-texto">
                    <option value="">Liberar o setor para…</option>
                    {candidatos.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}{c.cargo ? ` · ${c.cargo}` : ""}</option>)}
                  </select>
                  <button type="button" disabled={ocupado || !adicionar[s.id]}
                    onClick={async () => {
                      const alvo = candidatos.find((c) => c.user_id === adicionar[s.id]);
                      if (await chamar({ acao: "setor", user_id: adicionar[s.id], setor: s.id, ligado: true }, `${alvo?.nome ?? "Pessoa"} agora acessa ${s.nome}.`)) {
                        setAdicionar({ ...adicionar, [s.id]: "" });
                      }
                    }}
                    className="btn-verde px-4 py-2 text-sm disabled:opacity-50">
                    Liberar
                  </button>
                </div>
              )}
            </section>
          );
        })}

        {!setorUnico && <section className="cartao overflow-hidden" aria-label="Diretoria">
          <header className="border-b border-linha px-5 py-4">
            <h2 className="lp-display text-xl text-texto">Diretoria</h2>
            <p className="mt-1 text-sm text-texto-2">Entra em todos os setores e organiza a equipe inteira.</p>
          </header>
          <ul className="divide-y divide-linha">
            {direcao.map((p) => (
              <li key={p.user_id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                <div className="min-w-40 flex-1">
                  <p className="font-semibold text-texto">{p.nome}{p.user_id === souEu && <span className="ml-1.5 text-sm font-normal text-texto-2">(você)</span>}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Funcao key={p.cargo ?? ""} p={p} pode={podeFuncao(p)} salvar={(cargo) => chamar({ acao: "cargo", user_id: p.user_id, cargo })} />
                    {p.email && <span className="text-xs text-texto-2">{p.email}</span>}
                  </div>
                </div>
                {diretoria && p.user_id !== souEu && p.email && <button type="button" disabled={ocupado}
                  className="btn-contorno inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                  onClick={() => void chamar({ acao: "link", user_id: p.user_id }, "Link de acesso gerado.", p.nome)}>
                  <Link2 className="size-4" /> Gerar link de acesso</button>}
                {p.recepcao && <Etiqueta tom="verde">Recepção</Etiqueta>}
              </li>
            ))}
          </ul>
        </section>}
      </div>
    </div>
  );
}
