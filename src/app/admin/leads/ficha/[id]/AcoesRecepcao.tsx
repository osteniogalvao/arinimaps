"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ETAPAS, ETAPA_LABEL } from "@/lib/funil";
import { chamar } from "@/lib/crm2/api";
import { CAMPO } from "@/components/ui/Pagina";

export function AcoesRecepcao({ id, etapa }: { id: string; etapa: string }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  async function salvar(event: FormEvent<HTMLFormElement>, tipo: "etapa" | "interacao" | "agenda") {
    event.preventDefault();
    const form = event.currentTarget;
    const campos = Object.fromEntries(new FormData(form));
    setOcupado(true);
    try {
      const resposta =
        tipo === "etapa"
          ? await chamar(`/api/oportunidades/${id}`, "PATCH", { ...campos, acao: "etapa" })
          : await chamar(`/api/admin/crm-comercial/recepcao/${id}`, "POST", { ...campos, tipo });
      if (!resposta.ok) {
        setAviso(resposta.erro);
        return;
      }
      if (tipo !== "etapa") form.reset();
      setAviso("Salvo.");
      router.refresh();
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section className="cartao space-y-5 p-5">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => salvar(e, "etapa")}>
        <label>
          Etapa
          <select className={CAMPO} name="etapa" defaultValue={etapa}>
            {[...ETAPAS, "perdido"].map((e) => (
              <option key={e} value={e}>
                {ETAPA_LABEL[e] ?? e}
              </option>
            ))}
          </select>
        </label>
        <button disabled={ocupado} className="lp-btn lp-btn-verde">
          Salvar etapa
        </button>
      </form>
      <form className="grid gap-2" onSubmit={(e) => salvar(e, "interacao")}>
        <label>
          Interação
          <select className={CAMPO} name="categoria">
            {["Ligação", "WhatsApp", "Reunião", "Visita", "Proposta", "E-mail", "Nota"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          O que foi tratado
          <textarea className={CAMPO} name="descricao" required maxLength={2000} />
        </label>
        <button disabled={ocupado} className="lp-btn lp-btn-verde justify-self-start">
          Registrar interação
        </button>
      </form>
      <form className="grid gap-2" onSubmit={(e) => salvar(e, "agenda")}>
        <label>
          Compromisso
          <select className={CAMPO} name="categoria">
            {["Visita", "Reunião", "Ligação", "Retorno", "Assinatura"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-3">
          {["inicio", "fim"].map((k) => (
            <label key={k}>
              {k === "inicio" ? "Início" : "Fim"} (Brasília)
              <input type="datetime-local" name={k} className={CAMPO} required />
            </label>
          ))}
        </div>
        <label>
          Local ou observações
          <input className={CAMPO} name="descricao" maxLength={500} />
        </label>
        <button disabled={ocupado} className="lp-btn lp-btn-verde justify-self-start">
          Agendar
        </button>
      </form>
      {aviso && <p role="status">{aviso}</p>}
    </section>
  );
}
