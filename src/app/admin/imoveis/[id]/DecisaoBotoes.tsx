"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { enviarJson } from "@/lib/api/enviar";

type Acao = { passos: string[]; label: string; classe: string; pedirMotivo?: boolean; ajuda: string };

const APROVAR_PUBLICAR: Acao = {
  passos: ["aprovado", "publicado"], label: "Aprovar e publicar no site", classe: "btn-verde",
  ajuda: "o anúncio entra no mapa e no site na hora",
};
const SO_APROVAR: Acao = {
  passos: ["aprovado"], label: "Só aprovar (publicar depois)", classe: "btn-contorno",
  ajuda: "fica aprovado, mas ainda fora do site",
};
const CORRECAO: Acao = {
  passos: ["correcao"], label: "Pedir correção", classe: "btn-contorno !text-alerta !border-alerta/50", pedirMotivo: true,
  ajuda: "volta para o anunciante arrumar algo errado",
};
// Fluxograma §7: faltam dados (não há erro) — o anunciante vê "Aguardando complemento"
const COMPLEMENTO: Acao = {
  passos: ["complementar"], label: "Pedir complemento", classe: "btn-contorno !text-ouro !border-ouro/50", pedirMotivo: true,
  ajuda: "falta alguma informação ou documento",
};
const REPROVAR: Acao = {
  passos: ["reprovado"], label: "Reprovar", classe: "btn-perigo", pedirMotivo: true,
  ajuda: "o anúncio não será publicado",
};
const SUSPENDER: Acao = {
  passos: ["suspenso"], label: "Tirar do ar por enquanto", classe: "btn-contorno",
  ajuda: "some do site até ser publicado de novo",
};
const PUBLICAR: Acao = { passos: ["publicado"], label: "Publicar no site", classe: "btn-verde", ajuda: "volta para o mapa e o site" };

/**
 * Só mostra o que dá para fazer no momento (Carlos, 02/12/2026: "muita função, tá muito confuso").
 * Antes eram 7 botões sempre, e quase todos davam erro conforme a situação do imóvel.
 * "Aprovar e publicar" faz os passos em sequência (inclusive "iniciar análise", quando ainda não foi).
 */
function acoesPara(status: string): { acoes: Acao[]; situacao: string } {
  switch (status) {
    case "pendente":
    case "em_analise":
      return {
        situacao: "Aguardando a aprovação da Matriz.",
        acoes: [APROVAR_PUBLICAR, SO_APROVAR, CORRECAO, COMPLEMENTO, REPROVAR].map((a) =>
          status === "pendente" ? { ...a, passos: ["em_analise", ...a.passos] } : a),
      };
    case "correcao":
      return { situacao: "Esperando o anunciante corrigir ou completar. Quando ele reenviar, volta para cá.", acoes: [] };
    case "aprovado":
      return { situacao: "Aprovado, mas ainda fora do site.", acoes: [PUBLICAR, SUSPENDER] };
    case "publicado":
    case "em_negociacao":
      return { situacao: "Publicado no site.", acoes: [SUSPENDER] };
    case "suspenso":
      return { situacao: "Fora do ar por enquanto.", acoes: [PUBLICAR] };
    case "reprovado":
      return { situacao: "Reprovado. O anunciante pode editar e mandar de novo.", acoes: [] };
    case "vendido":
    case "historico":
      return { situacao: "Vendido. Nada a decidir.", acoes: [] };
    default:
      return { situacao: "Ainda em rascunho: o anunciante não terminou de enviar.", acoes: [] };
  }
}

export default function DecisaoBotoes({ propertyId, status }: { propertyId: string; status: string }) {
  const router = useRouter();
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const { acoes, situacao } = acoesPara(status);

  async function decidir(a: Acao) {
    let motivo: string | null = null;
    if (a.pedirMotivo) {
      motivo = prompt(a.passos.includes("complementar") ? "O que falta informar? (o anunciante vai ver):" : "Motivo (o anunciante vai ver):");
      if (motivo === null) return;
    }
    setOcupado(true);
    setErro("");
    for (const acao of a.passos) {
      const r = await enviarJson("/api/admin/decisao", "POST", { alvo: "imovel", id: propertyId, acao, motivo });
      if (!r.ok) {
        setOcupado(false);
        setErro(r.erro.mensagem);
        router.refresh();
        return;
      }
    }
    setOcupado(false);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-texto">{situacao}</p>
      {acoes.length > 0 && (
        <ul className="space-y-2">
          {acoes.map((a) => (
            <li key={a.label} className="flex flex-wrap items-center gap-3">
              <button disabled={ocupado} onClick={() => decidir(a)}
                className={`px-4 py-2.5 text-sm disabled:opacity-50 ${a.classe}`}>
                {ocupado ? "Salvando…" : a.label}
              </button>
              <span className="text-sm text-texto-2">{a.ajuda}</span>
            </li>
          ))}
        </ul>
      )}
      {erro && <p role="alert" className="text-sm text-critico">{erro}</p>}
    </div>
  );
}
