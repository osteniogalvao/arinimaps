"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";

export default function FormularioComercial() {
  const [ocupado, setOcupado] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState("");
  const [id, setId] = useState("");
  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const pedido = id || crypto.randomUUID();
    setId(pedido);
    setOcupado(true);
    setErro("");
    try {
      const dados = Object.fromEntries(new FormData(evento.currentTarget));
      const res = await fetch("/api/contato-imobiliaria", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({...dados,pedido})});
      if (!res.ok) throw new Error((await res.json().catch(()=>({}))).error || "Não foi possível enviar. Tente novamente.");
      setEnviado(true);
    } catch (e) { setErro(e instanceof Error ? e.message : "Falha de comunicação."); }
    finally { setOcupado(false); }
  }
  if (enviado) return <p role="status" className="cartao my-6 p-5">Mensagem recebida pela equipe comercial.</p>;
  const campo = "mt-1 w-full rounded border border-borda bg-fundo p-2";
  return <form onSubmit={enviar} className="cartao my-6 grid gap-4 p-5 sm:grid-cols-2">
    <label>Nome<input name="nome" autoComplete="name" className={campo} required maxLength={180}/></label>
    <label>WhatsApp<input name="whatsapp" type="tel" autoComplete="tel" className={campo} required maxLength={30}/></label>
    <label>E-mail (opcional)<input name="email" type="email" autoComplete="email" className={campo} maxLength={254}/></label>
    <label>Interesse<select name="interesse" className={campo}><option value="compra">Compra</option><option value="locacao">Locação</option><option value="rural">Imóvel rural</option><option value="investimento">Investimento</option></select></label>
    <label className="sm:col-span-2">Mensagem<textarea name="mensagem" className={campo} rows={4} maxLength={2000}/></label>
    <label className="sm:col-span-2"><input type="checkbox" name="aceite" required/> Autorizo a Arini a me contatar sobre esta solicitação. <Link href="/privacidade" className="underline">Privacidade</Link></label>
    {erro && <p role="alert" className="text-critico">{erro}</p>}
    <div className="sm:col-span-2"><button disabled={ocupado} className="btn-verde px-4 py-2">{ocupado ? "Enviando…" : "Enviar para a imobiliária"}</button></div>
  </form>;
}
