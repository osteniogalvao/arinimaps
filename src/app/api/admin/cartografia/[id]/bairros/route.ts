import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { falha, falhaBanco } from "@/lib/erros";
import { conferirOrigem, respostaOrigemNegada } from "@/lib/seguranca/origem";
import { converterDxf, ErroDxf } from "@/lib/geo/dxf";
import { deslocarPlanta } from "@/lib/geo/ancorar";
import { CorpoMuitoGrande, limitarFluxo } from "@/lib/seguranca/corpo-limitado";
import { agruparBlocosPorSigla, extensaoM, pecasPorGrupos } from "@/lib/geo/quebraCabeca";

const MB = 1024 * 1024;
const LIMITE_MB = 200;
/**
 * Bairro (ou grupo de quadras com a mesma sigla) com menos linhas que isto é
 * detalhe: brinquedo de praça, letra, carimbo. Medido no DXF de Iturama: o
 * menor loteamento de verdade tem 195 linhas; balanço e gira-gira têm 32 a 116.
 */
const MIN_LINHAS_BAIRRO = 150;
/** ...e com menos de 80 m de ponta a ponta é desenho de símbolo (o "coqueiro" de Limeira tem 150 linhas). */
const MIN_EXTENSAO_BAIRRO_M = 80;

/**
 * Quebra-cabeça por bairro (áudio do Carlos, 30/11/2026, "urgente"): lê o
 * DXF da planta JÁ publicada e devolve o contorno de cada bairro/loteamento
 * que o arquivo traz como bloco. Nada é gravado aqui: a tela de calibração
 * cria as peças e o operador salva quando quiser, como qualquer peça.
 *
 * O DXF vem como corpo bruto (como em /textos), não multipart.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/cartografia/[id]/bairros">) {
  const { id } = await ctx.params;
  const origem = conferirOrigem(request);
  if (!origem.ok) return respostaOrigemNegada(origem.motivo);
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "cartografia")) {
    return falha(403, "sem_permissao", "Restrito à equipe da Arini.", {
      solucao: "Entre com uma conta da Arini com acesso à cartografia.",
    });
  }
  if (!request.body) return falha(400, "sem_arquivo", "Envie o arquivo DXF da planta.");

  const admin = supabaseAdmin();
  const { data: camada, error: erroCamada } = await admin.from("cartography_layers")
    .select("id, tipo, diagnostico").eq("id", id).maybeSingle();
  if (erroCamada) return falhaBanco("camada_nao_lida", erroCamada);
  if (!camada || camada.tipo !== "vector") return falha(404, "planta_nao_encontrada", "Planta vetorial não encontrada.");

  // mesma leitura do envio da planta: mesma zona e o mesmo deslocamento
  const diag = camada.diagnostico as { zona?: unknown; ancora?: unknown; deslocamento_graus?: unknown } | null;
  const zonaPlanta = Number(diag?.zona);
  const par = (v: unknown): [number, number] | undefined =>
    Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n)) ? [v[0], v[1]] : undefined;
  const ancora = par(diag?.ancora), deslocamento = par(diag?.deslocamento_graus);
  let convertido;
  try {
    convertido = await converterDxf(limitarFluxo(request.body, LIMITE_MB * MB), Number.isFinite(zonaPlanta) ? zonaPlanta : undefined, ancora);
    if (deslocamento) deslocarPlanta(convertido, deslocamento);
  } catch (e) {
    if (e instanceof CorpoMuitoGrande) return falha(413, "arquivo_grande", `O DXF passa do limite de ${LIMITE_MB} MB.`);
    if (e instanceof ErroDxf) return falha(400, "dxf_ilegivel", e.message, { motivo: e.motivo, solucao: e.solucao });
    return falha(500, "dxf_erro_interno", "Não foi possível ler o DXF.", { motivo: e instanceof Error ? e.message : String(e) });
  }

  // "*U12", "A$C69..." são blocos anônimos do CAD (moldura, hachura), não bairros
  const blocos = convertido.blocos.filter(b => !/^\*|^A\$C[0-9A-F]+$/i.test(b.nome));
  const grupos = agruparBlocosPorSigla(blocos)
    .filter(g => g.linhas.length >= MIN_LINHAS_BAIRRO && extensaoM(g.linhas.flat()) >= MIN_EXTENSAO_BAIRRO_M);
  if (!grupos.length) {
    return falha(400, "sem_bairros", "Este DXF não traz os bairros separados em blocos.", {
      motivo: "Todo o desenho está solto no model space (ou os blocos são só símbolos repetidos, como árvores).",
      solucao: "Use “Dividir em partes” para a planta ser repartida sem cortar quadra, ou desenhe o perímetro de cada bairro.",
    });
  }
  const pecas = pecasPorGrupos(grupos);
  const soltas = convertido.linhas - grupos.reduce((s, g) => s + g.linhas.length, 0);
  return NextResponse.json({ ok: true, pecas, linhasSoltas: Math.max(0, soltas) });
}
