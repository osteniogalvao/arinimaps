import { NextResponse } from "next/server";
import { limitarEmMemoria } from "@/lib/geo/limiteMemoria";
import { ipDoPedido, respostaLimite } from "@/lib/seguranca/limite";
import { integracaoAutorizada, lerImovelNegocios, listarEspelhos, listarParaNegocios, receberImovel, type ResultadoRecebimento } from "@/lib/integracao/negocios";

/**
 * Integração mão dupla com o CRM da Arini Negócios (Stenio, 01/12/2026).
 * Quem chama é o agendador do Negócios, a cada 5 minutos, com o cabeçalho
 * x-integracao-token = INTEGRACAO_NEGOCIOS_TOKEN.
 *
 *   GET  → imóveis daqui (para o CRM de lá) + situação aqui dos que vieram de lá
 *          (?so=espelhos devolve só a situação, para a ficha do imóvel lá)
 *   POST → { imoveis: [...] } lançados lá; cria aqui (em análise) ou atualiza
 */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function negado(request: Request) {
  const limite = limitarEmMemoria("integracao-negocios:negado:" + ipDoPedido(request), 20, 60);
  if (!limite.permitido) return respostaLimite(limite, "integração");
  return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
}

export async function GET(request: Request) {
  if (!integracaoAutorizada(request)) return negado(request);
  try {
    if (new URL(request.url).searchParams.get("so") === "espelhos") {
      return NextResponse.json({ espelhos: await listarEspelhos() }, { headers: { "Cache-Control": "no-store" } });
    }
    const dados = await listarParaNegocios();
    return NextResponse.json({ ...dados, gerado_em: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Lista indisponível." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!integracaoAutorizada(request)) return negado(request);
  const corpo = await request.json().catch(() => null) as { imoveis?: unknown[] } | null;
  if (!corpo || !Array.isArray(corpo.imoveis)) return NextResponse.json({ error: "Envie { imoveis: [...] }." }, { status: 400 });
  if (corpo.imoveis.length > 300) return NextResponse.json({ error: "No máximo 300 imóveis por envio." }, { status: 413 });

  // fotos baixadas por chamada: o resto vai nas próximas rodadas
  const orcamento = { restante: 45 };
  const inicio = Date.now();
  const resultados: ResultadoRecebimento[] = [];
  for (const bruto of corpo.imoveis) {
    const imovel = lerImovelNegocios(bruto);
    if (!imovel) continue;
    if (Date.now() - inicio > 90_000) { resultados.push({ codigo: imovel.codigo, acao: "ignorado", detalhe: "fica para a próxima rodada" }); continue; }
    try {
      resultados.push(await receberImovel(imovel, orcamento));
    } catch (e) {
      resultados.push({ codigo: imovel.codigo, acao: "erro", detalhe: e instanceof Error ? e.message.slice(0, 200) : "falha" });
    }
  }
  return NextResponse.json({ resultados }, { headers: { "Cache-Control": "no-store" } });
}
