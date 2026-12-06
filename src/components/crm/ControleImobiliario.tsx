"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { PAPEIS_IMOVEL } from "@/lib/registros";
import { STATUS_PARECER } from "@/lib/imovel/partes";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

type Pessoa = { chave: string; nome: string; tipo: string };
export type Parte = { id: string; nome: string; papel: string; observacao: string | null };
export type Parecer = { status: string; matricula_atualizada: boolean; tem_onus: boolean; apto_juridicamente: boolean; observacoes: string; updated_at: string };

function FormControle({ id, montar, children, botao }: {
  id: string; montar: (f: FormData) => Record<string, unknown>; children?: ReactNode; botao: string;
}) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState("");
  async function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    setOcupado(true); setMsg("");
    try {
      const r = await fetch(`/api/admin/imoveis/${id}/controle`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(montar(new FormData(form))) });
      const j = await r.json();
      if (!r.ok) { setMsg(j.error ?? "Falha ao salvar."); return; }
      setMsg("Salvo."); router.refresh();
    } catch { setMsg("Falha de conexão. Tente novamente."); }
    finally { setOcupado(false); }
  }
  return <form onSubmit={enviar} className="space-y-3">{children}
    <button className="btn-contorno px-3 py-1.5 text-sm" disabled={ocupado}>{ocupado ? "Salvando…" : botao}</button>
    {msg && <p role="status" className="text-sm">{msg}</p>}
  </form>;
}

export function PartesImovel({ id, itens, pessoas, editar }: { id: string; itens: Parte[]; pessoas: Pessoa[]; editar: boolean }) {
  const [pessoa, setPessoa] = useState("");
  const [papel, setPapel] = useState("proprietario");
  return <section className="cartao space-y-4 p-5">
    <h2 className="font-semibold">Pessoas vinculadas ao imóvel</h2>
    {itens.length ? <ul className="divide-y">{itens.map((item) => <li key={item.id} className="flex items-center justify-between gap-4 py-2 text-sm">
      <div><strong>{item.nome}</strong> · {PAPEIS_IMOVEL.find(([k]) => k === item.papel)?.[1] ?? item.papel}
        {item.observacao && <p className="whitespace-pre-wrap text-texto-2">{item.observacao}</p>}</div>
      {editar && <FormControle id={id} botao="Desvincular" montar={() => ({ acao: "desvincular", vinculo_id: item.id })} />}
    </li>)}</ul> : <p className="text-sm text-texto-2">Nenhuma pessoa vinculada.</p>}
    {editar && <FormControle id={id} botao="Vincular pessoa" montar={(f) => {
      const [origem, pessoa_id] = pessoa.split(":"); return { acao: "vincular", origem, pessoa_id, papel, observacao: f.get("observacao") };
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Pessoa cadastrada<select required className={CAMPO_COMPACTO + " block w-full"} value={pessoa} onChange={(e) => {
          setPessoa(e.target.value); setPapel(pessoas.find((p) => p.chave === e.target.value)?.tipo ?? "proprietario");
        }}><option value="">Selecione</option>{pessoas.map((p) => <option key={p.chave} value={p.chave}>{p.nome} · {p.chave.startsWith("cliente:") ? "Cliente" : "Proprietário"}</option>)}</select></label>
        <label className="text-sm">Papel neste imóvel<select className={CAMPO_COMPACTO + " block w-full"} value={papel} onChange={(e) => setPapel(e.target.value)}>{PAPEIS_IMOVEL.map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <label className="block text-sm">Observação<input name="observacao" maxLength={1000} className={CAMPO_COMPACTO + " block w-full"} /></label>
      <Link className="block text-sm text-verde underline" href="/admin/registros/clientes-equipe">Cadastrar pessoa</Link>
    </FormControle>}
  </section>;
}

export function ParecerImovel({ id, parecer, analista, editar }: { id: string; parecer: Parecer | null; analista: string | null; editar: boolean }) {
  return <section className="cartao space-y-3 p-5"><h2 className="font-semibold">Parecer jurídico do imóvel</h2>
    {parecer && <p className="text-sm text-texto-2">Última análise em {new Date(parecer.updated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}{analista ? ` por ${analista}` : ""}.</p>}
    {editar ? <FormControle key={parecer?.updated_at ?? "novo"} id={id} botao="Salvar parecer" montar={(f) => ({
      acao: "parecer", versao: parecer?.updated_at, status: f.get("status"), observacoes: f.get("observacoes"),
      matricula_atualizada: f.has("matricula"), tem_onus: f.has("onus"), apto_juridicamente: f.has("apto"),
    })}>
      <label className="block text-sm">Situação da análise<select className={CAMPO_COMPACTO + " ml-2"} name="status" defaultValue={parecer?.status ?? "em_analise"}>
        {Object.entries(STATUS_PARECER).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <div className="flex flex-wrap gap-4 text-sm">
        <label><input type="checkbox" name="matricula" defaultChecked={parecer?.matricula_atualizada} /> Matrícula atualizada</label>
        <label><input type="checkbox" name="onus" defaultChecked={parecer?.tem_onus} /> Possui ônus</label>
        <label><input type="checkbox" name="apto" defaultChecked={parecer?.apto_juridicamente} /> Apto juridicamente</label>
      </div>
      <label className="block text-sm">Observações da análise<textarea name="observacoes" maxLength={5000} rows={3} className={CAMPO_COMPACTO + " block w-full"} defaultValue={parecer?.observacoes ?? ""} /></label>
    </FormControle> : parecer ? <div className="space-y-1 text-sm"><p>{STATUS_PARECER[parecer.status]}</p>
      <p>Matrícula atualizada: {parecer.matricula_atualizada ? "Sim" : "Não"} · Possui ônus: {parecer.tem_onus ? "Sim" : "Não"} · Apto juridicamente: {parecer.apto_juridicamente ? "Sim" : "Não"}</p>
      {parecer.observacoes && <p className="whitespace-pre-wrap">{parecer.observacoes}</p>}</div> : <p className="text-sm text-texto-2">Nenhuma análise registrada.</p>}
  </section>;
}
