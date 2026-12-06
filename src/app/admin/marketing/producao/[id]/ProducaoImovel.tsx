"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CAMPO } from "@/components/ui/Pagina";
import { chamar } from "@/lib/crm2/api";
import { PLATAFORMAS, FORMATOS, FASES } from "@/lib/producao-marketing";

type Pauta = {
  id: string;
  versao: number;
  plataformas: string[];
  formatos: string[];
  prevista: string | null;
  realizada: string | null;
  pasta: string | null;
  observacoes: string | null;
};
type Peca = {
  id: string;
  tipo: string;
  titulo: string | null;
  dia: string | null;
  publicada: boolean;
  observacoes: string | null;
};
type Arquivo = {
  id: string;
  tipo: string;
  fase: string;
  nome: string | null;
  tamanho: number | null;
  mime: string | null;
};
export function ProducaoImovel({
  pauta,
  pecas,
  arquivos,
  editar,
}: {
  pauta: Pauta;
  pecas: Peca[];
  arquivos: Arquivo[];
  editar: boolean;
}) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const api = `/api/admin/marketing/producao/${pauta.id}`;
  async function enviar(dados: FormData | Record<string, unknown>, form?: HTMLFormElement) {
    if (ocupado) return;
    setOcupado(true);
    setAviso("");
    try {
      const r = await chamar(api, "POST", dados);
      if (!r.ok) {
        setAviso(r.erro);
        return;
      }
      form?.reset();
      setAviso("Salvo.");
      router.refresh();
    } finally {
      setOcupado(false);
    }
  }
  function salvar(event: FormEvent<HTMLFormElement>, acao: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    if (acao === "anexar") return void enviar(fd, form);
    const b = { ...Object.fromEntries(fd), acao };
    if (acao === "pauta")
      void enviar({
        ...b,
        versao: pauta.versao,
        plataformas: fd.getAll("plataformas"),
        formatos: fd.getAll("formatos"),
      });
    else void enviar({ ...b, id: crypto.randomUUID() }, form);
  }
  const checks = (campo: "plataformas" | "formatos", opcoes: Record<string, string>) => (
    <div className="flex flex-wrap gap-4">
      {Object.entries(opcoes).map(([k, v]) => (
        <label key={k} className="flex items-center gap-1">
          <input name={campo} value={k} type="checkbox" defaultChecked={pauta[campo].includes(k)} />
          {v}
        </label>
      ))}
    </div>
  );
  return (
    <div className="space-y-4">
      {aviso && (
        <p role="status" className="cartao p-3">
          {aviso}
        </p>
      )}
      <form onSubmit={(e) => salvar(e, "pauta")} className="cartao p-5">
        <fieldset key={pauta.versao} disabled={!editar || ocupado} className="grid gap-4">
          <legend className="mb-3 font-semibold">Plano de divulgação</legend>
          <div>Plataformas{checks("plataformas", PLATAFORMAS)}</div>
          <div>Formatos{checks("formatos", FORMATOS)}</div>
          <div className="flex flex-wrap gap-4">
            <label>
              Publicação prevista
              <input type="date" className={CAMPO} name="prevista" defaultValue={pauta.prevista ?? ""} />
            </label>
            <label>
              Publicação realizada
              <input type="date" className={CAMPO} name="realizada" defaultValue={pauta.realizada ?? ""} />
            </label>
          </div>
          <label>
            Pasta de produção
            <input type="url" className={CAMPO} name="pasta" defaultValue={pauta.pasta ?? ""} />
          </label>
          <label>
            Observações
            <textarea
              className={CAMPO}
              name="observacoes"
              maxLength={6000}
              defaultValue={pauta.observacoes ?? ""}
            />
          </label>
          {editar && <button className="lp-btn lp-btn-verde justify-self-start">Salvar pauta</button>}
        </fieldset>
        {pauta.pasta && /^https:\/\//i.test(pauta.pasta) && (
          <a href={pauta.pasta} target="_blank" rel="noreferrer" className="text-verde underline">
            Abrir pasta de produção
          </a>
        )}
      </form>
      <section id="pecas" className="cartao space-y-3 p-5">
        <h2 className="font-semibold">Peças</h2>
        <ul className="divide-y">
          {pecas.map((p) => (
            <li key={p.id} className="py-2">
              <strong>{p.titulo || p.tipo}</strong> · {p.dia || "Sem data"} ·{" "}
              {p.publicada ? "Publicada" : "Planejada"}
              {p.observacoes && <p>{p.observacoes}</p>}
              {editar && (
                <div className="flex gap-4 text-verde underline">
                  <button
                    disabled={ocupado}
                    onClick={() => enviar({ acao: "publicada", id: p.id, publicada: !p.publicada })}
                  >
                    {p.publicada ? "Marcar como planejada" : "Marcar como publicada"}
                  </button>
                  <button
                    disabled={ocupado}
                    onClick={() => {
                      if (confirm("Remover esta peça do calendário?"))
                        void enviar({ acao: "remover_peca", id: p.id });
                    }}
                  >
                    Remover
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {editar && (
          <form onSubmit={(e) => salvar(e, "peca")} className="grid gap-2 sm:grid-cols-2">
            <label>
              Título da peça
              <input name="titulo" required maxLength={200} className={CAMPO} />
            </label>
            <label>
              Tipo
              <select name="tipo" className={CAMPO}>
                {Object.entries(FORMATOS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Dia de publicação
              <input type="date" name="dia" className={CAMPO} />
            </label>
            <label>
              Observações
              <input name="observacoes" maxLength={3000} className={CAMPO} />
            </label>
            <button disabled={ocupado} className="lp-btn lp-btn-verde justify-self-start">
              Adicionar peça
            </button>
          </form>
        )}
      </section>
      <section className="cartao space-y-3 p-5">
        <h2 className="font-semibold">Arquivos de produção</h2>
        <ul className="divide-y">
          {arquivos.map((a, i) => (
            <li key={a.id} className="flex flex-wrap items-center gap-4 py-2">
              <a href={`${api}?arquivo=${a.id}`} className="text-verde underline">
                {a.nome || `${a.tipo} ${i + 1}`}
              </a>
              <span>
                {a.fase} · {Math.ceil((a.tamanho ?? 0) / 1024)} KB
              </span>
              {editar && (
                <button
                  disabled={ocupado}
                  onClick={() => {
                    if (confirm("Retirar este arquivo da pauta?"))
                      void enviar({ acao: "remover_arquivo", id: a.id });
                  }}
                >
                  Remover
                </button>
              )}
            </li>
          ))}
        </ul>
        {arquivos.length > 0 && (
          <a className="text-verde underline" href={`${api}?conjunto=1`}>
            Baixar arquivos da pauta em ZIP
          </a>
        )}
        {editar && (
          <form onSubmit={(e) => salvar(e, "anexar")} className="flex flex-wrap items-end gap-3">
            <label>
              Arquivo
              <input
                type="file"
                required
                name="arquivo"
                className={CAMPO}
                accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,application/pdf"
              />
            </label>
            <label>
              Fase
              <select name="fase" className={CAMPO}>
                {Object.entries(FASES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={ocupado} className="lp-btn lp-btn-verde">
              Anexar arquivo
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
