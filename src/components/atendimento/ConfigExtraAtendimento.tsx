"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

type Etiqueta = { nome: string; cor: string; descricao: string | null };
type Ligacoes = { rejectCall: boolean; msgCall: string; groupsIgnore: boolean; alwaysOnline: boolean; readMessages: boolean };

/**
 * Configurações que o atendimento da Arini Negócios tinha e o novo não
 * (migration 0185): encerrar sozinho a conversa parada, catálogo de etiquetas
 * com cor e o comportamento do número nas ligações.
 */
export default function ConfigExtraAtendimento({ autoResolverDias, etiquetas, ligacoes, ligacoesErro }: {
  /** undefined = migration 0185 ainda não rodada */
  autoResolverDias: number | null | undefined;
  etiquetas: Etiqueta[] | null;
  ligacoes: Ligacoes | null;
  ligacoesErro: string | null;
}) {
  const router = useRouter();
  const [dias, setDias] = useState(autoResolverDias ?? 0);
  const [nova, setNova] = useState({ nome: "", cor: "#2f7d5b", descricao: "" });
  const [lig, setLig] = useState<Ligacoes>(ligacoes ?? { rejectCall: false, msgCall: "", groupsIgnore: true, alwaysOnline: false, readMessages: false });
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const sem0185 = autoResolverDias === undefined;

  async function salvar(corpo: Record<string, unknown>, ok = "Salvo.") {
    setOcupado(true); setAviso(null);
    const r = await fetch("/api/admin/atendimento/configuracao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }).catch(() => null);
    setOcupado(false);
    const j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setAviso({ ok: false, texto: j?.error ?? "Não foi possível salvar." }); return false; }
    setAviso({ ok: true, texto: ok }); router.refresh();
    return true;
  }

  return (
    <div className="space-y-6">
      {aviso && (
        <p role={aviso.ok ? "status" : "alert"}
          className={"fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-xl border px-4 py-3 text-sm font-medium shadow-lg "
            + (aviso.ok ? "border-verde bg-superficie text-verde" : "border-critico bg-superficie text-critico")}>
          {aviso.texto}
          <button type="button" onClick={() => setAviso(null)} className="ml-3 text-xs underline">fechar</button>
        </p>
      )}
      {sem0185 && <p className="cartao p-4 text-sm text-ouro" role="alert">As opções abaixo passam a valer depois que a migration 0185 rodar no Supabase.</p>}

      <section className="cartao space-y-3 p-5">
        <h2 className="text-lg font-semibold">Encerrar sozinho</h2>
        <p className="text-sm text-texto-2">Conversa sem nenhuma mensagem há este número de dias é marcada como resolvida (as adiadas esperam a data). Se o cliente escrever depois, ela reabre. 0 = desligado.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs">Dias sem movimento
            <input type="number" min={0} max={90} value={dias} onChange={(e) => setDias(Number(e.target.value))} className={CAMPO_COMPACTO + " mt-1 block w-28"} />
          </label>
          <button type="button" disabled={ocupado || sem0185} className="btn-verde px-4 py-2 text-sm"
            onClick={() => salvar({ acao: "auto_resolver", dias }, dias ? `Conversas paradas há ${dias} dia(s) serão encerradas.` : "Encerrar sozinho desligado.")}>Salvar</button>
        </div>
      </section>

      <section className="cartao space-y-3 p-5">
        <h2 id="etiquetas" className="text-lg font-semibold">Etiquetas</h2>
        <p className="text-sm text-texto-2">Catálogo com cor. Elas aparecem para escolher na conversa e no filtro da lista; ainda dá para digitar uma etiqueta nova na conversa.</p>
        <ul className="flex flex-wrap gap-2">
          {(etiquetas ?? []).map((e) => (
            <li key={e.nome} className="flex items-center gap-1.5 rounded-full border border-linha px-2.5 py-1 text-sm" title={e.descricao ?? undefined}>
              <span className="size-3 rounded-full" style={{ background: e.cor }} />#{e.nome}
              <button type="button" disabled={ocupado} aria-label={`Remover ${e.nome}`} className="text-xs text-texto-2 hover:text-critico"
                onClick={() => { if (confirm(`Tirar "${e.nome}" do catálogo? As conversas que já têm a etiqueta continuam com ela.`)) void salvar({ acao: "remover_etiqueta", nome: e.nome }, "Etiqueta removida."); }}>✕</button>
            </li>
          ))}
          {etiquetas && !etiquetas.length && <li className="text-sm text-texto-2">Nenhuma etiqueta no catálogo ainda.</li>}
        </ul>
        <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await salvar({ acao: "etiqueta", ...nova }, "Etiqueta salva.")) setNova({ nome: "", cor: nova.cor, descricao: "" });
        }}>
          <label className="text-xs">Nome
            <input required value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} placeholder="ex.: proprietario-novo" className={CAMPO_COMPACTO + " mt-1 block w-48"} />
          </label>
          <label className="text-xs">Cor
            <input type="color" value={nova.cor} onChange={(e) => setNova({ ...nova, cor: e.target.value })} className="mt-1 block h-9 w-14 rounded border border-linha" />
          </label>
          <label className="min-w-48 flex-1 text-xs">Descrição (opcional)
            <input value={nova.descricao} onChange={(e) => setNova({ ...nova, descricao: e.target.value })} className={CAMPO_COMPACTO + " mt-1 block w-full"} />
          </label>
          <button disabled={ocupado || sem0185} className="btn-verde px-4 py-2 text-sm">Adicionar</button>
        </form>
      </section>

      <section className="cartao space-y-3 p-5">
        <h2 className="text-lg font-semibold">Ligações e comportamento do número</h2>
        {ligacoes === null ? (
          <p className="text-sm text-texto-2">{ligacoesErro ?? "Só existe com o WhatsApp na Evolution."}</p>
        ) : (
          <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lig.rejectCall} onChange={(e) => setLig({ ...lig, rejectCall: e.target.checked })} /> Recusar ligações recebidas no WhatsApp</label>
            {lig.rejectCall && (
              <label className="block text-xs">Mensagem enviada a quem ligou
                <input value={lig.msgCall} maxLength={300} onChange={(e) => setLig({ ...lig, msgCall: e.target.value })}
                  placeholder="Não atendemos ligações por aqui. Mande sua mensagem que respondemos já." className={CAMPO_COMPACTO + " mt-1 block w-full"} />
              </label>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lig.groupsIgnore} onChange={(e) => setLig({ ...lig, groupsIgnore: e.target.checked })} /> Ignorar mensagens de grupos</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lig.alwaysOnline} onChange={(e) => setLig({ ...lig, alwaysOnline: e.target.checked })} /> Número sempre aparece online</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lig.readMessages} onChange={(e) => setLig({ ...lig, readMessages: e.target.checked })} /> Marcar como lida assim que a mensagem chega (o cliente vê os dois tiques azuis)</label>
            <button type="button" disabled={ocupado} className="btn-verde px-4 py-2 text-sm" onClick={() => salvar({ acao: "ligacoes", ...lig }, "Ajustes do número salvos.")}>Salvar</button>
          </>
        )}
      </section>
    </div>
  );
}
