"use client";

/**
 * Calibração da planta sobre o satélite.
 *
 * A versão anterior só tinha setas de teclado e deslocamento em metros. Três
 * coisas apareceram nas plantas reais e entraram aqui:
 *
 *  - ARRASTAR COM O MOUSE. Alinhar 60 m com seta de 10 em 10 m é seis cliques;
 *    arrastar é um gesto. As setas continuam, para o ajuste fino.
 *  - DOIS PONTOS DE CONTROLE. Planta amarrada por um ponto só fecha no centro e
 *    abre nas pontas. O operador marca o mesmo cruzamento na planta e no
 *    satélite duas vezes, e daí sai deslocamento, giro e escala de uma vez.
 *  - CAMADAS DO CAD. O DXF de Iturama trouxe projeto paisagístico junto
 *    (VEGET_I com 25 mil linhas, Paisagismo com 15 mil). Desenhar árvore sobre
 *    o satélite polui o mapa — aqui elas se apagam sem reenviar o arquivo.
 *  - AJUSTE POR PARTE (16/10/2026, pedido do Carlos). Quando só uma quadra ou
 *    um bairro está fora, mover a planta inteira desalinha o que já batia. O
 *    operador desenha uma área em volta do trecho e move/gira só aquilo; o
 *    resto fica onde está. Ver "AJUSTE POR PARTE" em src/lib/geo/deslocar.ts.
 *  - APAGAR LINHAS E ESPESSURA (05/11/2026, áudio do Carlos: "onde eu posso
 *    excluir alguma coisa (...) aumentar as linhas"). No modo "Apagar linhas" o
 *    clique tira a linha mais próxima da planta; o original não muda e dá para
 *    desfazer ou restaurar tudo. A espessura multiplica a largura com que o
 *    mapa público desenha a planta.
 *  - EDIÇÃO EM LOTE (10/11/2026, vídeo e áudios do Carlos). Ele apagou 65
 *    linhas uma a uma e pediu "igual recorte de print": o modo "Selecionar
 *    área" arrasta um retângulo e pega todas as linhas dentro, para apagar de
 *    uma vez ou virar uma parte que anda junta. A parte também passou a
 *    esticar (escala), a linha pode ser dividida, ter um trecho apagado ou ser
 *    arrastada inteira, a tela ocupa a janela toda e o salvamento é automático
 *    ("alterou, salvou", para um deslize não perder o trabalho).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BoxSelect, Spline, Wand2, ChevronDown, ChevronUp, Crosshair, Eraser, Hand, Hash, Maximize2, Minimize2, MousePointer2, Move, Puzzle, PenLine, Pencil, RotateCcw, Save, Scissors, Trash2, Undo2, X } from "lucide-react";
import type { Map as MLMap, GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { carregarMaplibre } from "@/lib/map/maplibre";
import { sugerirParesVisuais } from "@/lib/geo/pontosVisuais";
import { camadasNaoCadastro, linhasSoltas, type LinhaChave } from "@/lib/geo/limpezaPlanta";
import { ehFalhaEncaixe, linhasParaEncaixe, caixaRobusta, type FalhaEncaixe, type Linha, type ResultadoEncaixe } from "@/lib/geo/encaixeRuas";
import { estiloSatelite } from "@/lib/map/ortofotos";
import {
  centroDe, ajustarPorPontos, DESLOCAMENTO_DATUM, TRANSFORM_ZERO,
  afim, compor, inverter, aplicarMatriz, aplicarMatrizPonto, centroArea, partesDasLinhas,
  aneisParte, centroParte, matrizParte, mesmaPeca, reunirPecas, separarPecas, partesSobrepostas, pertenceParte, recortarFora, aplicarEdicoesGeoJSON, pontoNaArea, centroFeature,
  type Transform, type ParDeControle, type AjusteLocal, type EdicaoGeometria,
} from "@/lib/geo/deslocar";
import { enviarArquivo, enviarJson, type ErroApi } from "@/lib/api/enviar";
import { dividirEmPartes, pecasParaAjustes, type PecaGerada } from "@/lib/geo/quebraCabeca";
import { AvisoErro } from "@/components/ui/Aviso";
import { detectarBlocosCad, normalizarCad, termosDescricaoCad } from "@/lib/geo/blocosCad";

type Camada = {
  id: string; nome: string; municipio: string | null;
  geojson?: string; tipo: string;
  opacidade: number;
  datum?: string;
  layers_ocultos?: string[];
  layers_cad?: { nome: string; linhas: number }[];
  apelidos_cad?: Record<string, string>;
  transform?: Transform;
  ajustes?: AjusteLocal[];
  linhas_excluidas?: string[];
  espessura?: number;
  edicoes?: EdicaoGeometria[];
  offset: { leste_m: number; norte_m: number };
};

type Modo = "navegar" | "mover" | "pontos" | "parte" | "apagar" | "objeto" | "vertices" | "selecao" | "lote" | "quadra" | "perimetro";
type LinhaSelecionada = { feature: number; linha: number };
/** O que o clique faz na linha escolhida em "Ajustar linha". */
type FerramentaLinha = "vertices" | "dividir" | "trecho";

/** O que o desfazer guarda: a planta inteira, as partes, as linhas apagadas e as corrigidas. */
type Estado = { t: Transform; ajustes: AjusteLocal[]; excluidas: Set<string>; edicoes: EdicaoGeometria[] };

/** Espera depois da última alteração antes de salvar sozinho. */
const ESPERA_AUTOSALVAR_MS = 12_000;
const CHAVE_AUTOSALVAR = "arini:calibrar:autosalvar";

/** Larguras base das linhas na calibração; a espessura escolhida multiplica. */
const LARGURA = { linha: [13, 1, 16, 1.6, 19, 2.6], contorno: [13, 2.2, 16, 3.4, 19, 5], parte: [13, 1.2, 16, 2, 19, 3] };
const largura = (paradas: number[], k: number) =>
  ["interpolate", ["linear"], ["zoom"], ...paradas.map((v, i) => (i % 2 ? Math.round(v * k * 100) / 100 : v))] as never;

/** Peça em edição (ciano) e peça já montada (verde): contrastam com a planta amarela e com o satélite. */
const COR_ATIVA = "#22E1FF";
const COR_MONTADA = "#4ADE80";

const VAZIO: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

/**
 * Monta o que o mapa desenha: a planta (cada linha com a matriz da sua parte, ou
 * a da planta inteira), separando a parte ATIVA numa fonte própria — é ela que
 * o arraste empurra sozinha — e o contorno de cada parte na posição atual.
 */
function montar(
  bruto: GeoJSON.FeatureCollection, centro: [number, number], t: Transform,
  esconder: Set<string>, ajustes: AjusteLocal[], ativa: string | null, membros: Int32Array[],
  apagadas: Set<string> = new Set(),
) {
  const g = afim(centro, t);
  const ms = ajustes.map((a) => compor(g, matrizParte(a)));
  const escolhida = ajustes.find(a => a.id === ativa);
  const ativas = ajustes.map(a => escolhida && mesmaPeca(a, escolhida));
  const resto: GeoJSON.Feature[] = [], parte: GeoJSON.Feature[] = [];
  bruto.features.forEach((f, i) => {
    if (!f.geometry || !("coordinates" in f.geometry)) return;
    if (esconder.size && esconder.has(String(f.properties?.layer ?? ""))) return;
    if (apagadas.size && apagadas.has(String(i))) return;
    const quem = membros[i];
    // __i = posição no arquivo original: é por ela que o clique acha a linha a apagar
    const props = { ...f.properties, __i: i };
    // MultiLineString (uma por camada do CAD): as linhas da parte ativa saem
    // num objeto à parte, com as mesmas propriedades
    if (f.geometry.type === "MultiLineString") {
      const ficam: GeoJSON.Position[][] = [], vao: GeoJSON.Position[][] = [];
      f.geometry.coordinates.forEach((l, j) => {
        if (apagadas.size && apagadas.has(`${i}:${j}`)) return;
        const k = quem?.[j] ?? -1;
        const nl = aplicarMatriz(l, k >= 0 ? ms[k] : g) as GeoJSON.Position[];
        (k >= 0 && ativas[k] ? vao : ficam).push(nl);
      });
      if (ficam.length) resto.push({ ...f, properties: props, geometry: { type: "MultiLineString", coordinates: ficam } });
      if (vao.length) parte.push({ ...f, properties: props, geometry: { type: "MultiLineString", coordinates: vao } });
      return;
    }
    const k = quem?.[0] ?? -1;
    const nf = {
      ...f,
      properties: props,
      geometry: { ...f.geometry, coordinates: aplicarMatriz((f.geometry as { coordinates: unknown }).coordinates, k >= 0 ? ms[k] : g) },
    } as GeoJSON.Feature;
    (k >= 0 && ativas[k] ? parte : resto).push(nf);
  });
  const contornos: GeoJSON.Feature[] = ajustes.flatMap((a, i) => aneisParte(a).map(area => {
    const anel = area.map((p) => aplicarMatrizPonto(ms[i], p));
    return {
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[...anel, anel[0]]] },
      properties: { id: a.id, ativa: !!ativas[i], nome: a.nome, montada: pecaMontada(a) },
    };
  }));
  return {
    resto: { type: "FeatureCollection", features: resto } as GeoJSON.FeatureCollection,
    parte: { type: "FeatureCollection", features: parte } as GeoJSON.FeatureCollection,
    contornos: { type: "FeatureCollection", features: contornos } as GeoJSON.FeatureCollection,
  };
}

/** Peça que já saiu do lugar original (movida, girada, encaixada ou reunida). */
function pecaMontada(a: AjusteLocal) {
  return !!(a.encaixe || a.grupo || a.t.offsetLesteM || a.t.offsetNorteM || a.t.rotacaoGraus || (a.t.escala && a.t.escala !== 1));
}

/** Parte de cada linha do desenho cru, por objeto (-1 = só a calibração da planta). */
function calcularMembros(bruto: GeoJSON.FeatureCollection, ajustes: AjusteLocal[]): Int32Array[] {
  return bruto.features.map((f) => partesDasLinhas(f, ajustes));
}

/** Deslocamento visto na tela (metros) → deslocamento da parte, que é aplicado antes do giro e da escala da planta. */
function telaParaParte(dLeste: number, dNorte: number, t: Transform): [number, number] {
  const rad = (-t.rotacaoGraus * Math.PI) / 180, cos = Math.cos(rad), sen = Math.sin(rad), s = t.escala || 1;
  return [(dLeste * cos - dNorte * sen) / s, (dLeste * sen + dNorte * cos) / s];
}

const fmt = (n: number) => n.toLocaleString("pt-BR");

/** Duas transformações são a mesma coisa dentro da precisão que o banco guarda. */
const ehIgualAoSalvo = (a: Transform, b: Transform) =>
  Math.abs(a.offsetLesteM - b.offsetLesteM) < 0.01 &&
  Math.abs(a.offsetNorteM - b.offsetNorteM) < 0.01 &&
  Math.abs(a.rotacaoGraus - b.rotacaoGraus) < 1e-4 &&
  Math.abs(a.escala - b.escala) < 1e-6;

function coordenadasLinha(fc: GeoJSON.FeatureCollection, s: LinhaSelecionada): [number, number][] | null {
  const g = fc.features[s.feature]?.geometry;
  if (g?.type === "MultiLineString") return (g.coordinates[s.linha] as [number, number][] | undefined) ?? null;
  if (g?.type === "LineString" && s.linha === 0) return g.coordinates as [number, number][];
  return null;
}

/** Centro do retângulo envolvente de uma linha (o mesmo critério de parteDaLinha). */
function centroLinha(l: GeoJSON.Position[]): [number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of l) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x0 > x1 ? null : [(x0 + x1) / 2, (y0 + y1) / 2];
}

/** Ponto mais próximo de `p` numa polilinha: índice do segmento (vértice final) e o ponto projetado. */
function segmentoMaisProximo(linha: [number, number][], p: [number, number]): { j: number; ponto: [number, number]; d2: number } | null {
  let melhor: { j: number; ponto: [number, number]; d2: number } | null = null;
  for (let j = 1; j < linha.length; j++) {
    const a = linha[j - 1], b = linha[j];
    const dx = b[0] - a[0], dy = b[1] - a[1], den = dx * dx + dy * dy;
    const u = den ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / den)) : 0;
    const q: [number, number] = [a[0] + u * dx, a[1] + u * dy];
    const d2 = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
    if (!melhor || d2 < melhor.d2) melhor = { j, ponto: q, d2 };
  }
  return melhor;
}

function AnguloExato({ valor, definir }: { valor: number; definir: (v: number) => void }) {
  return <label className="flex items-center gap-2 text-xs text-texto-2">
    Ângulo em graus
    <input key={valor} type="number" min="-360" max="360" step="0.001" defaultValue={valor}
      className="w-24 rounded-md border border-linha bg-superficie px-2 py-1 text-texto"
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={e => {
        const angulo = e.currentTarget.valueAsNumber;
        if (Number.isFinite(angulo) && Math.abs(angulo) <= 360) {
          if (angulo !== valor) definir(angulo);
        } else e.currentTarget.value = String(valor);
      }} />
  </label>;
}

/** Giro em passos (item 7 do PDF de 17/11): dá a volta inteira sem passar de ±360°. */
function girarPasso(atual: number, d: number) {
  let v = Math.round((atual + d) * 1000) / 1000;
  if (v > 360) v -= 360;
  if (v < -360) v += 360;
  return v;
}

/** Botões de − e + com passos fixos (giro em graus, tamanho em %). */
function BotoesPasso({ passos, sufixo, aoClicar }: { passos: number[]; sufixo: string; aoClicar: (d: number) => void }) {
  return <span className="flex flex-wrap gap-1.5">
    {passos.map((d) => (
      <button key={d} type="button" className="rounded-md btn-contorno px-2 py-0.5 text-xs tabular-nums hover:bg-superficie-2" onClick={() => aoClicar(d)}>
        {d > 0 ? "+" : "−"}{Math.abs(d).toString().replace(".", ",")}{sufixo}
      </button>
    ))}
  </span>;
}

export default function CalibrarPlanta({ camada, onFechar }: { camada: Camada; onFechar: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const brutoRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const centroRef = useRef<[number, number]>([0, 0]);
  // solta os ouvintes de arraste registrados na janela quando o modal fecha
  const limparArrasteRef = useRef<(() => void) | null>(null);

  const inicial: Transform = camada.transform ?? {
    offsetLesteM: camada.offset?.leste_m ?? 0,
    offsetNorteM: camada.offset?.norte_m ?? 0,
    rotacaoGraus: 0,
    escala: 1,
  };

  const [t, setT] = useState<Transform>(inicial);
  const [ocultos, setOcultos] = useState<Set<string>>(new Set(camada.layers_ocultos ?? []));
  const [opacidade, setOpacidade] = useState(camada.opacidade ?? 0.85);
  const [modo, setModo] = useState<Modo>("mover");
  type LoteAlvo = { id: string; numero: string | null; quadra: string | null; area: number; versao: string; geometria: GeoJSON.Polygon; lng: number; lat: number };
  const [loteAlvo, setLoteAlvo] = useState<LoteAlvo | null>(null);
  const [excluindoLote, setExcluindoLote] = useState(false);
  /* Áudio do Carlos (26/11/2026, 21h58): quadra sem número no mapa ganha o
     número à mão — digita uma vez e clica nas quadras. */
  const [numeroQuadra, setNumeroQuadra] = useState("");
  const numeroQuadraRef = useRef(numeroQuadra); numeroQuadraRef.current = numeroQuadra;
  const numerarQuadraRef = useRef<(lng: number, lat: number) => void>(() => {});
  const buscaLote = useRef(0);
  const [passo, setPasso] = useState(10);
  const [buscandoPontos, setBuscandoPontos] = useState(false);
  /** texto do andamento do encaixe automático pelas ruas; null = parado */
  const [encaixando, setEncaixando] = useState<string | null>(null);
  const [pares, setPares] = useState<ParDeControle[]>([]);
  const [pendente, setPendente] = useState<[number, number] | null>(null);
  const [residuo, setResiduo] = useState<number | null>(null);
  const [aba, setAba] = useState<"posicao" | "camadas">("posicao");
  const [descricao, setDescricao] = useState("");
  const [consultandoAri, setConsultandoAri] = useState(false);
  const [apelidos, setApelidos] = useState<Record<string, string>>(camada.apelidos_cad ?? {});
  const [historico, setHistorico] = useState<Estado[]>([]);
  const [ajustes, setAjustes] = useState<AjusteLocal[]>(camada.ajustes ?? []);
  // linhas apagadas ("i" ou "i:j", posição no arquivo original) e espessura das linhas
  const [excluidas, setExcluidas] = useState<Set<string>>(new Set(camada.linhas_excluidas ?? []));
  const [espessura, setEspessura] = useState(camada.espessura ?? 1);
  const [edicoes, setEdicoes] = useState<EdicaoGeometria[]>(camada.edicoes ?? []);
  const [linhaSelecionada, setLinhaSelecionada] = useState<LinhaSelecionada | null>(null);
  const [ferramentaLinha, setFerramentaLinha] = useState<FerramentaLinha>("vertices");
  // seleção em caixa: chaves das linhas ("i" ou "i:j") e o contorno das caixas, no desenho cru
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  const [caixasSelecao, setCaixasSelecao] = useState<[number, number][][]>([]);
  // painel de baixo recolhido = mais mapa (pedido do Carlos: "tela de edição maior")
  // começa recolhido: o mapa é a ferramenta; o painel abre por "Posição" ou "Camadas do CAD"
  const [painelAberto, setPainelAberto] = useState(false);
  /* Vídeo do Carlos (26/11/2026): num notebook o mapa ficava numa faixa de
     meia tela, espremido entre cabeçalho, três linhas de botões e o painel.
     "Mapa grande" esconde o cabeçalho, põe os botões numa linha só (rola para
     o lado) e recolhe o painel. Liga sozinho em telas baixas. */
  const [mapaGrande, setMapaGrande] = useState(() => {
    try { const v = localStorage.getItem("arini:calibrar:mapaGrande"); if (v) return v === "1"; } catch { /* sem storage */ }
    return typeof window !== "undefined" && window.innerHeight < 900;
  });
  function mudarMapaGrande(v: boolean) {
    setMapaGrande(v); if (v) setPainelAberto(false);
    try { localStorage.setItem("arini:calibrar:mapaGrande", v ? "1" : "0"); } catch { /* sem storage */ }
  }
  // a calibração só abre por clique, no navegador: ler a preferência já na criação do estado é seguro
  const [autoSalvar, setAutoSalvar] = useState(() => {
    try { return localStorage.getItem(CHAVE_AUTOSALVAR) !== "0"; } catch { return true; }
  });
  function mudarAutoSalvar(v: boolean) {
    setAutoSalvar(v);
    try { localStorage.setItem(CHAVE_AUTOSALVAR, v ? "1" : "0"); } catch { /* preferência só desta sessão */ }
  }
  // null = ajustando a planta inteira; id = só aquela parte
  const [ativa, setAtiva] = useState<string | null>(null);
  // vértices da área sendo desenhada (posição na tela, em graus)
  const [novoPoligono, setNovoPoligono] = useState(false);
  /** "parte" desenhando o contorno de uma seleção por pontos, não uma peça */
  const [laco, setLaco] = useState(false);
  const [desenho, setDesenho] = useState<[number, number][]>([]);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [parteConflito, setParteConflito] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  // quebra-cabeça (áudios do Carlos, 30/11/2026)
  const [quebraAberto, setQuebraAberto] = useState(false);
  const [quebraOcupado, setQuebraOcupado] = useState<string | null>(null);
  const [nPartes, setNPartes] = useState(10);

  // refs espelham o estado para os handlers do mapa, que são registrados uma vez
  const tRef = useRef(t); tRef.current = t;
  const ocultosRef = useRef(ocultos); ocultosRef.current = ocultos;
  const modoRef = useRef(modo); modoRef.current = modo;
  const pendenteRef = useRef(pendente); pendenteRef.current = pendente;
  const ajustesRef = useRef(ajustes); ajustesRef.current = ajustes;
  const ativaRef = useRef(ativa); ativaRef.current = ativa;
  const desenhoRef = useRef(desenho); desenhoRef.current = desenho;
  const excluidasRef = useRef(excluidas); excluidasRef.current = excluidas;
  // o clique de apagar é registrado uma vez; a busca da linha usa o estado do momento
  type HitLinha = LinhaSelecionada & { chave: string; camada: string };
  const linhaVisivelRef = useRef<(e: MapMouseEvent, somenteLinhas?: boolean) => HitLinha | null>(() => null);
  const apagarNoPontoRef = useRef<(e: MapMouseEvent) => void>(() => undefined);
  const edicoesRef = useRef(edicoes); edicoesRef.current = edicoes;
  const linhaSelecionadaRef = useRef(linhaSelecionada); linhaSelecionadaRef.current = linhaSelecionada;
  const ferramentaLinhaRef = useRef(ferramentaLinha); ferramentaLinhaRef.current = ferramentaLinha;
  const selecaoRef = useRef(selecao); selecaoRef.current = selecao;
  const caixasSelecaoRef = useRef(caixasSelecao); caixasSelecaoRef.current = caixasSelecao;
  // o arquivo como veio do armazenamento, nunca alterado: base para refazer uma linha ao desfazer
  const originalRef = useRef<GeoJSON.FeatureCollection | null>(null);
  // retângulo desenhado sobre o mapa durante a seleção em caixa
  const caixaRef = useRef<HTMLDivElement>(null);
  const selecionarNaCaixaRef = useRef<(cantos: [number, number][], somar: boolean) => void>(() => undefined);
  const editarLinhaNoPontoRef = useRef<(e: MapMouseEvent) => boolean>(() => false);
  const gravarEdicaoRef = useRef<(e: EdicaoGeometria) => void>(() => undefined);
  // parte de cada linha: só muda quando uma parte nasce ou some, não a cada movimento
  const membrosRef = useRef<{ chave: string; m: Int32Array[] }>({ chave: "", m: [] });
  const parteAtual = ajustes.find((a) => a.id === ativa) ?? null;
  // o clique do mapa é registrado uma vez; fechar a área usa o estado do momento
  const fecharAreaRef = useRef<() => void>(() => undefined);
  const criarParteDaLinhaRef = useRef<(s: LinhaSelecionada) => void>(() => undefined);
  /** grava o anel editado de uma peça (editar perímetro, 23/11/2026) */
  const gravarPerimetroRef = useRef<(id: string, k: number, anel: [number, number][]) => void>(() => undefined);

  const layersCad = useMemo(() => camada.layers_cad ?? [], [camada.layers_cad]);
  const totalLinhas = useMemo(() => layersCad.reduce((s, l) => s + l.linhas, 0), [layersCad]);
  const linhasVisiveis = useMemo(
    () => layersCad.filter((l) => !ocultos.has(l.nome)).reduce((s, l) => s + l.linhas, 0),
    [layersCad, ocultos]
  );

  /**
   * Redesenha a planta com a transformação nova — no máximo uma vez por quadro.
   *
   * Refazer o desenho custa caro: `transformarGeoJSON` percorre as 207 mil
   * linhas de Iturama e o MapLibre reprocessa a fonte inteira. Chamar isso a
   * cada evento travava a tela — segurar a seta do teclado enfileirava dezenas
   * de recálculos completos. Aqui os pedidos se acumulam num só, no próximo
   * quadro, e o último vence. Durante o ARRASTE nem isso acontece: ali a planta
   * é deslocada por `line-translate`, que é uniforme de GPU e não toca no dado.
   */
  const quadroRef = useRef<number | null>(null);
  const alvoRef = useRef<{ t: Transform; esconder: Set<string> } | null>(null);

  const redesenhar = useCallback((novo: Transform, esconder: Set<string>) => {
    alvoRef.current = { t: novo, esconder };
    if (quadroRef.current !== null) return;
    quadroRef.current = requestAnimationFrame(() => {
      quadroRef.current = null;
      const alvo = alvoRef.current;
      const map = mapRef.current, bruto = brutoRef.current;
      if (!alvo || !map || !bruto || !map.getSource("planta")) return;
      const lista = ajustesRef.current;
      const chave = lista.map((a) => a.id).join("|");
      if (membrosRef.current.chave !== chave || membrosRef.current.m.length !== bruto.features.length) {
        membrosRef.current = { chave, m: calcularMembros(bruto, lista) };
      }
      const d = montar(bruto, centroRef.current, alvo.t, alvo.esconder, lista, ativaRef.current, membrosRef.current.m, excluidasRef.current);
      (map.getSource("planta") as GeoJSONSource).setData(d.resto);
      (map.getSource("planta-parte") as GeoJSONSource | undefined)?.setData(d.parte);
      (map.getSource("partes") as GeoJSONSource | undefined)?.setData(d.contornos);
    });
  }, []);

  // zera a marca ao cancelar: no modo estrito do React a tela monta duas vezes,
  // e um quadro cancelado com a marca de pé travava todos os redesenhos seguintes
  useEffect(() => () => {
    if (quadroRef.current !== null) cancelAnimationFrame(quadroRef.current);
    quadroRef.current = null;
  }, []);

  /** Grava o estado atual no desfazer. */
  const registrar = useCallback(() => {
    // fotografa AGORA: dentro do updater a leitura dos refs acontece quando o
    // React processa a fila, e aí `definir` já trocou tRef pelo estado novo —
    // o desfazer guardava a posição nova e "voltava" para ela.
    const antes: Estado = { t: tRef.current, ajustes: ajustesRef.current, excluidas: excluidasRef.current, edicoes: edicoesRef.current };
    setHistorico((h) => [...h.slice(-50), antes]);
  }, []);

  /** Muda a planta inteira e/ou as partes, e redesenha uma vez. */
  const definir = useCallback((novoT: Transform, novosAjustes: AjusteLocal[], guardarHistorico = true) => {
    if (guardarHistorico) registrar();
    tRef.current = novoT; ajustesRef.current = novosAjustes;
    setT(novoT); setAjustes(novosAjustes);
    redesenhar(novoT, ocultosRef.current);
  }, [redesenhar, registrar]);

  const aplicar = useCallback((novo: Transform, guardarHistorico = true) => {
    definir(novo, ajustesRef.current, guardarHistorico);
  }, [definir]);

  /** Muda o ajuste da parte ativa. */
  const aplicarParte = useCallback((mudar: (t: Transform) => Transform, guardarHistorico = true) => {
    const id = ativaRef.current;
    const selecionada = ajustesRef.current.find(a => a.id === id);
    if (!selecionada) return;
    const t = mudar(selecionada.t);
    definir(tRef.current, ajustesRef.current.map(a => mesmaPeca(a, selecionada) ? { ...a, t } : a), guardarHistorico);
  }, [definir]);

  const desenharPares = useCallback((lista: ParDeControle[], meio: [number, number] | null) => {
    const map = mapRef.current;
    if (!map || !map.getSource("controle")) return;
    const feats: GeoJSON.Feature[] = [];
    lista.forEach((p, i) => {
      feats.push({ type: "Feature", geometry: { type: "Point", coordinates: p.planta }, properties: { tipo: "planta", i: i + 1 } });
      feats.push({ type: "Feature", geometry: { type: "Point", coordinates: p.satelite }, properties: { tipo: "satelite", i: i + 1 } });
      feats.push({ type: "Feature", geometry: { type: "LineString", coordinates: [p.planta, p.satelite] }, properties: { tipo: "liga" } });
    });
    if (meio) feats.push({ type: "Feature", geometry: { type: "Point", coordinates: meio }, properties: { tipo: "planta", i: lista.length + 1 } });
    (map.getSource("controle") as GeoJSONSource).setData({ type: "FeatureCollection", features: feats });
  }, []);

  const desenharLinhaSelecionada = useCallback((s: LinhaSelecionada | null, coordsOverride?: [number, number][]) => {
    const map = mapRef.current, bruto = brutoRef.current;
    const fonte = map?.getSource("edicao") as GeoJSONSource | undefined;
    if (!fonte || !bruto || !s) { fonte?.setData(VAZIO); return; }
    const coords = coordsOverride ?? coordenadasLinha(bruto, s);
    if (!coords) { fonte.setData(VAZIO); return; }
    const g = afim(centroRef.current, tRef.current);
    const k = membrosRef.current.m[s.feature]?.[s.linha] ?? -1;
    const a = k >= 0 ? ajustesRef.current[k] : null;
    const m = a ? compor(g, matrizParte(a)) : g;
    const tela = coords.map((p) => aplicarMatrizPonto(m, p));
    fonte.setData({ type: "FeatureCollection", features: [
      { type: "Feature", geometry: { type: "LineString", coordinates: tela }, properties: { tipo: "linha" } },
      ...tela.map((p, i) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: p }, properties: { tipo: "vertice", i } })),
    ] });
  }, []);

  // ---------- monta o mapa uma vez ----------
  useEffect(() => {
    if (!containerRef.current || mapRef.current || !camada.geojson) return;
    let cancelado = false;
    let mapa: MLMap | undefined;

    (async () => {
      const maplibregl = await carregarMaplibre();
      if (cancelado || !containerRef.current) return;
      const map = new maplibregl.Map({
        container: containerRef.current,
        // calibrar é olhar telhado e meio-fio: a camada de perto entra a partir do z18
        style: estiloSatelite(),
        center: [-50.196, -19.728],
        zoom: 15,
        attributionControl: { compact: true },
      });
      mapa = map;
      mapRef.current = map;
      // só em desenvolvimento: o teste de ponta a ponta lê as fontes do mapa
      if (process.env.NODE_ENV !== "production") (window as unknown as { __mapaCalibracao?: MLMap }).__mapaCalibracao = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      // régua: calibrar é julgar distância, e "isso aí é uns 20 m?" precisa de
      // referência na tela, não de conta de cabeça
      map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 120 }), "bottom-left");

      const original = (await fetch(camada.geojson!).then((r) => r.json()).catch(() => null)) as GeoJSON.FeatureCollection | null;
      // lista própria de objetos: corrigir uma linha troca o objeto inteiro em
      // `bruto`, sem nunca mexer no original (é dele que o desfazer refaz a linha)
      const editado = original ? aplicarEdicoesGeoJSON(original, camada.edicoes ?? []) : null;
      const bruto = editado ? { ...editado, features: [...editado.features] } : null;
      originalRef.current = original;
      if (cancelado) return;
      if (!bruto) {
        setErro({
          mensagem: "Não consegui carregar o desenho da planta.",
          motivo: "O arquivo GeoJSON no armazenamento não respondeu.",
          solucao: "Recarregue a página; se repetir, republique a planta.",
          codigo: "geojson_indisponivel", status: 0,
        });
        setCarregando(false);
        return;
      }
      brutoRef.current = bruto;
      centroRef.current = centroDe(original ?? bruto);

      const aoCarregar = () => {
        // a primeira montagem já separa as partes; daqui em diante é o redesenhar()
        membrosRef.current = { chave: ajustesRef.current.map((a) => a.id).join("|"), m: calcularMembros(bruto, ajustesRef.current) };
        const d0 = montar(bruto, centroRef.current, inicial, new Set(camada.layers_ocultos ?? []), ajustesRef.current, null, membrosRef.current.m, excluidasRef.current);
        const k0 = camada.espessura ?? 1;
        map.addSource("planta", { type: "geojson", data: d0.resto });
        // contorno escuro embaixo, linha clara em cima: sobre telhado de
        // cerâmica o amarelo sozinho some, e é justamente ali que a divisa
        // precisa ser lida para calibrar
        map.addLayer({
          id: "planta-contorno", type: "line", source: "planta",
          paint: {
            "line-color": "#120C02",
            "line-width": largura(LARGURA.contorno, k0) as never,
            "line-opacity": 0.5,
          },
        });
        map.addLayer({
          id: "planta", type: "line", source: "planta",
          paint: {
            "line-color": "#FFE299",
            "line-width": largura(LARGURA.linha, k0) as never,
            "line-opacity": camada.opacidade ?? 0.85,
          },
        });

        // contorno de cada parte ajustada; a ativa em destaque
        map.addSource("partes", { type: "geojson", data: d0.contornos });
        map.addLayer({
          id: "partes-fundo", type: "fill", source: "partes",
          // Áudio do Carlos (30/11/2026, 19h35): de longe a peça em edição
          // sumia no meio do amarelo. A ativa fica em CIANO; as já montadas,
          // em verde; as que faltam, no dourado de antes.
          paint: {
            "fill-color": ["case", ["get", "ativa"], COR_ATIVA, ["get", "montada"], COR_MONTADA, "#D9BD6F"] as never,
            "fill-opacity": ["case", ["get", "ativa"], 0.22, ["get", "montada"], 0.08, 0.04] as never,
          },
        });
        map.addLayer({
          id: "partes-linha", type: "line", source: "partes",
          paint: {
            "line-color": ["case", ["get", "ativa"], COR_ATIVA, ["get", "montada"], COR_MONTADA, "#D9BD6F"] as never,
            "line-width": ["case", ["get", "ativa"], 3.5, 1.4] as never,
          },
        });

        // a parte ativa numa fonte só dela: o arraste empurra só estas linhas
        map.addSource("planta-parte", { type: "geojson", data: VAZIO });
        map.addLayer({
          id: "planta-parte-contorno", type: "line", source: "planta-parte",
          paint: {
            "line-color": "#120C02",
            "line-width": largura(LARGURA.contorno, k0) as never,
            "line-opacity": 0.5,
          },
        });
        map.addLayer({
          id: "planta-parte", type: "line", source: "planta-parte",
          paint: {
            "line-color": COR_ATIVA,
            "line-width": largura(LARGURA.parte, k0) as never,
            "line-opacity": 0.95,
          },
        });

        // área sendo desenhada
        map.addSource("desenho", { type: "geojson", data: VAZIO });
        map.addLayer({
          id: "desenho-linha", type: "line", source: "desenho",
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": "#D9BD6F", "line-width": 2, "line-dasharray": [2, 1] },
        });
        map.addLayer({
          id: "desenho-pontos", type: "circle", source: "desenho",
          filter: ["==", ["geometry-type"], "Point"],
          paint: { "circle-radius": 5, "circle-color": "#D9BD6F", "circle-stroke-width": 2, "circle-stroke-color": "#0B140F" },
        });

        // Uma única linha em edição fica isolada: arrastar um vértice atualiza
        // só esta fonte pequena; a planta inteira é refeita apenas ao soltar.
        map.addSource("edicao", { type: "geojson", data: VAZIO });
        map.addLayer({
          id: "edicao-linha", type: "line", source: "edicao",
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": "#FF8A3D", "line-width": 4 },
        });
        map.addLayer({
          id: "edicao-vertices", type: "circle", source: "edicao",
          filter: ["==", ["geometry-type"], "Point"],
          paint: { "circle-radius": 6, "circle-color": "#FFF4D6", "circle-stroke-width": 2.5, "circle-stroke-color": "#FF6B1A" },
        });

        // editar perímetro de uma peça (áudio do Carlos, 23/11/2026): contorno,
        // vértices para arrastar e pontos do meio de cada lado para criar vértice
        map.addSource("perimetro", { type: "geojson", data: VAZIO });
        map.addLayer({
          id: "perimetro-linha", type: "line", source: "perimetro",
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": "#FFD400", "line-width": 2.5 },
        });
        map.addLayer({
          id: "perimetro-meio", type: "circle", source: "perimetro",
          filter: ["==", ["get", "tipo"], "m"],
          paint: { "circle-radius": 4, "circle-color": "#FFD400", "circle-opacity": 0.55, "circle-stroke-width": 1, "circle-stroke-color": "#120C02" },
        });
        map.addLayer({
          id: "perimetro-vertice", type: "circle", source: "perimetro",
          filter: ["==", ["get", "tipo"], "v"],
          paint: { "circle-radius": 6, "circle-color": "#FFF4D6", "circle-stroke-width": 2.5, "circle-stroke-color": "#FFB000" },
        });

        // linhas pegas pela seleção em caixa
        map.addSource("selecao", { type: "geojson", data: VAZIO });
        map.addLayer({
          id: "selecao-linha", type: "line", source: "selecao",
          paint: { "line-color": "#FF8A3D", "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.6, 17, 3.2] as never, "line-opacity": 0.95 },
        });

        map.addSource("controle", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({
          id: "controle-liga", type: "line", source: "controle",
          filter: ["==", ["get", "tipo"], "liga"],
          paint: { "line-color": "#D9BD6F", "line-width": 1.5, "line-dasharray": [2, 2] },
        });
        map.addLayer({
          id: "controle-pontos", type: "circle", source: "controle",
          filter: ["!=", ["get", "tipo"], "liga"],
          paint: {
            "circle-radius": 6,
            "circle-color": ["case", ["==", ["get", "tipo"], "planta"], "#FFE299", "#6FB08F"],
            "circle-stroke-width": 2, "circle-stroke-color": "#0B140F",
          },
        });

        map.jumpTo({ center: centroRef.current, zoom: 15.5 });
        setCarregando(false);
      };
      // o GeoJSON chega depois do mapa criado: se o satélite já carregou, o
      // "load" já passou e esperar por ele deixaria a tela em "carregando a planta…"
      if (map.isStyleLoaded()) aoCarregar();
      else map.once("load", aoCarregar);

      /* ---- arrastar a planta ----
       *
       * O arraste NÃO refaz o desenho. Ele empurra a camada em pixels com
       * `line-translate`, que o MapLibre resolve na GPU sem tocar no GeoJSON —
       * antes, cada pixel de mouse recalculava as 207 mil linhas de Iturama e a
       * planta andava aos solavancos, meio segundo atrás do cursor. Ao soltar,
       * a geometria é recalculada UMA vez, na posição final, e o empurrão
       * visual volta a zero: o que fica gravado é o dado, não o truque.
       *
       * Com Shift o movimento anda a 15% — é o ajuste de centímetro, para
       * encostar a divisa no meio-fio sem precisar do teclado.
       *
       * Os eventos de movimento e soltura ficam na JANELA, não no mapa: soltar
       * o botão fora do canvas (no painel de baixo, comum quando se arrasta
       * para cima) deixava a planta grudada no cursor.
       */
      const FINO = 0.15;
      let arrastando: {
        px: number; py: number; base: Transform; ultimo: [number, number];
        parte: AjusteLocal | null; camadas: string[];
      } | null = null;
      let quadroArraste: number | null = null;
      // i = -1: a linha inteira anda (arrastada pelo traço, não por um vértice)
      let verticeArrastando: {
        s: LinhaSelecionada; i: number; coords: [number, number][]; inversa: ReturnType<typeof inverter>;
        base?: [number, number][]; inicio?: [number, number];
      } | null = null;
      // vértice do perímetro de uma peça sendo arrastado (anel k, vértice j)
      let perimetroArrastando: { id: string; k: number; j: number; anel: [number, number][]; inversa: ReturnType<typeof inverter>; matriz: ReturnType<typeof compor>; mexeu: boolean } | null = null;
      // seleção em caixa: canto onde o arraste começou (pixels do mapa)
      let caixa: { x: number; y: number; somar: boolean } | null = null;
      const canvas = map.getCanvas();

      const emMetros = (dxPx: number, dyPx: number, origem: { px: number; py: number }): [number, number] => {
        const a = map.unproject([origem.px, origem.py]);
        const b = map.unproject([origem.px + dxPx, origem.py + dyPx]);
        const lat = centroRef.current[1];
        return [
          (b.lng - a.lng) * 111_320 * Math.cos((lat * Math.PI) / 180),
          (b.lat - a.lat) * 110_540,
        ];
      };

      map.on("mousedown", (e: MapMouseEvent) => {
        if (modoRef.current === "perimetro") {
          const parte = ajustesRef.current.find((a) => a.id === ativaRef.current);
          if (!parte) return;
          const hit = map.queryRenderedFeatures([[e.point.x - 9, e.point.y - 9], [e.point.x + 9, e.point.y + 9]], { layers: ["perimetro-vertice", "perimetro-meio"] })
            .sort((x, y) => (x.properties?.tipo === "v" ? 0 : 1) - (y.properties?.tipo === "v" ? 0 : 1))[0];
          if (!hit) return;
          const k = Number(hit.properties?.k), j = Number(hit.properties?.j);
          const anel = aneisParte(parte)[k]?.map((p) => [...p] as [number, number]);
          if (!anel || !Number.isInteger(j)) return;
          const matriz = compor(afim(centroRef.current, tRef.current), matrizParte(parte));
          const inversa = inverter(matriz);
          // ponto do meio: cria o vértice novo entre j e j+1 e já arrasta ele
          if (hit.properties?.tipo === "m") anel.splice(j + 1, 0, aplicarMatrizPonto(inversa, [e.lngLat.lng, e.lngLat.lat]));
          perimetroArrastando = { id: parte.id, k, j: hit.properties?.tipo === "m" ? j + 1 : j, anel, inversa, matriz, mexeu: hit.properties?.tipo === "m" };
          map.dragPan.disable(); e.preventDefault(); canvas.style.cursor = "grabbing";
          return;
        }
        if (modoRef.current === "selecao") {
          e.preventDefault();
          caixa = { x: e.point.x, y: e.point.y, somar: e.originalEvent.shiftKey };
          const el = caixaRef.current;
          if (el) { el.style.display = "block"; el.style.left = `${e.point.x}px`; el.style.top = `${e.point.y}px`; el.style.width = "0px"; el.style.height = "0px"; }
          return;
        }
        if (modoRef.current === "vertices" && linhaSelecionadaRef.current && ferramentaLinhaRef.current === "vertices") {
          const hits = map.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ["edicao-vertices"] });
          const i = Number(hits[0]?.properties?.i);
          const s = linhaSelecionadaRef.current, coords = brutoRef.current ? coordenadasLinha(brutoRef.current, s) : null;
          // sem vértice no clique, mas em cima da linha laranja: a linha inteira anda
          const naLinha = !Number.isInteger(i) &&
            map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ["edicao-linha"] }).length > 0;
          if (coords && ((Number.isInteger(i) && coords[i]) || naLinha)) {
            const global = afim(centroRef.current, tRef.current);
            const k = membrosRef.current.m[s.feature]?.[s.linha] ?? -1;
            const a = k >= 0 ? ajustesRef.current[k] : null;
            const matriz = a ? compor(global, matrizParte(a)) : global;
            const inversa = inverter(matriz);
            const copia = coords.map((p) => [...p] as [number, number]);
            verticeArrastando = naLinha
              ? { s, i: -1, coords: copia, inversa, base: coords.map((p) => [...p] as [number, number]), inicio: aplicarMatrizPonto(inversa, [e.lngLat.lng, e.lngLat.lat]) }
              : { s, i, coords: copia, inversa };
            map.dragPan.disable(); e.preventDefault(); canvas.style.cursor = "grabbing";
          }
          return;
        }
        if (modoRef.current !== "mover") return;
        e.preventDefault();
        // com uma parte ativa, só ela e o seu contorno andam
        const parte = ajustesRef.current.find((a) => a.id === ativaRef.current) ?? null;
        arrastando = {
          px: e.point.x, py: e.point.y, base: tRef.current, ultimo: [0, 0], parte,
          camadas: parte ? ["planta-parte", "planta-parte-contorno"] : ["planta", "planta-contorno", "partes-linha"],
        };
        // o zoom durante o arraste invalidaria a conversão pixel→metro
        map.scrollZoom.disable();
        canvas.style.cursor = "grabbing";
      });

      const aoMover = (ev: MouseEvent) => {
        if (perimetroArrastando) {
          const r = canvas.getBoundingClientRect();
          const ll = map.unproject([ev.clientX - r.left, ev.clientY - r.top]);
          perimetroArrastando.anel[perimetroArrastando.j] = aplicarMatrizPonto(perimetroArrastando.inversa, [ll.lng, ll.lat]);
          perimetroArrastando.mexeu = true;
          const tela = perimetroArrastando.anel.map((p) => aplicarMatrizPonto(perimetroArrastando!.matriz, p));
          (map.getSource("perimetro") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [
            { type: "Feature", geometry: { type: "LineString", coordinates: [...tela, tela[0]] }, properties: {} },
            ...tela.map((c, j) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: c }, properties: { tipo: "v", k: perimetroArrastando!.k, j } })),
          ] });
          return;
        }
        if (caixa) {
          const r = canvas.getBoundingClientRect();
          const x = Math.max(0, Math.min(r.width, ev.clientX - r.left)), y = Math.max(0, Math.min(r.height, ev.clientY - r.top));
          const el = caixaRef.current;
          if (el) {
            el.style.left = `${Math.min(x, caixa.x)}px`; el.style.top = `${Math.min(y, caixa.y)}px`;
            el.style.width = `${Math.abs(x - caixa.x)}px`; el.style.height = `${Math.abs(y - caixa.y)}px`;
          }
          return;
        }
        if (verticeArrastando) {
          const r = canvas.getBoundingClientRect();
          const ll = map.unproject([ev.clientX - r.left, ev.clientY - r.top]);
          const novo = aplicarMatrizPonto(verticeArrastando.inversa, [ll.lng, ll.lat]);
          if (verticeArrastando.i < 0 && verticeArrastando.base && verticeArrastando.inicio) {
            const dx = novo[0] - verticeArrastando.inicio[0], dy = novo[1] - verticeArrastando.inicio[1];
            verticeArrastando.coords = verticeArrastando.base.map((p) => [p[0] + dx, p[1] + dy] as [number, number]);
            desenharLinhaSelecionada(verticeArrastando.s, verticeArrastando.coords);
            return;
          }
          const coords = verticeArrastando.coords, ultimo = coords.length - 1;
          const fechada = ultimo > 1 && Math.hypot(coords[0][0] - coords[ultimo][0], coords[0][1] - coords[ultimo][1]) < 1e-8;
          coords[verticeArrastando.i] = novo;
          if (fechada && verticeArrastando.i === 0) coords[ultimo] = [...novo];
          else if (fechada && verticeArrastando.i === ultimo) coords[0] = [...novo];
          desenharLinhaSelecionada(verticeArrastando.s, verticeArrastando.coords);
          return;
        }
        if (!arrastando) return;
        const r = canvas.getBoundingClientRect();
        const k = ev.shiftKey ? FINO : 1;
        const dx = (ev.clientX - r.left - arrastando.px) * k;
        const dy = (ev.clientY - r.top - arrastando.py) * k;
        arrastando.ultimo = [dx, dy];
        if (quadroArraste === null) quadroArraste = requestAnimationFrame(() => {
          quadroArraste = null;
          if (!arrastando) return;
          for (const id of arrastando.camadas) {
            if (map.getLayer(id)) map.setPaintProperty(id, "line-translate", arrastando.ultimo);
          }
        });
        // Não chama setState aqui. Mesmo com o traço na GPU, renderizar este
        // componente React a cada mousemove era o gargalo percebido pelo Carlos.
        // O painel numérico consolida o valor uma única vez, ao soltar.
      };

      const aoSoltar = (ev: MouseEvent) => {
        if (perimetroArrastando) {
          const { id, k, anel, mexeu } = perimetroArrastando;
          perimetroArrastando = null;
          canvas.style.cursor = "crosshair";
          if (modoRef.current === "perimetro") map.dragPan.enable();
          if (mexeu) gravarPerimetroRef.current(id, k, anel);
          return;
        }
        if (caixa) {
          const r = canvas.getBoundingClientRect();
          const x = Math.max(0, Math.min(r.width, ev.clientX - r.left)), y = Math.max(0, Math.min(r.height, ev.clientY - r.top));
          const c0 = caixa;
          caixa = null;
          if (caixaRef.current) caixaRef.current.style.display = "none";
          if (Math.abs(x - c0.x) < 4 || Math.abs(y - c0.y) < 4) {
            if (!c0.somar) { setMsg("Arraste para desenhar o retângulo em volta das linhas."); }
            return;
          }
          const cantos = ([[c0.x, c0.y], [x, c0.y], [x, y], [c0.x, y]] as [number, number][])
            .map(([px, py]) => { const ll = map.unproject([px, py]); return [ll.lng, ll.lat] as [number, number]; });
          selecionarNaCaixaRef.current(cantos, c0.somar);
          return;
        }
        if (verticeArrastando) {
          const { s, coords, i } = verticeArrastando;
          verticeArrastando = null;
          map.dragPan.disable(); canvas.style.cursor = "crosshair";
          const antes = brutoRef.current ? coordenadasLinha(brutoRef.current, s) : null;
          const parado = antes?.length === coords.length &&
            coords.every((p, k) => Math.abs(antes[k][0] - p[0]) < 1e-12 && Math.abs(antes[k][1] - p[1]) < 1e-12);
          if (parado) return; // clique sem arrastar
          registrar();
          gravarEdicaoRef.current({ feature: s.feature, linha: s.linha, coordinates: coords });
          desenharLinhaSelecionada(s, coords);
          setMsg(i < 0 ? "Linha movida inteira. Ctrl+Z desfaz." : "Linha reajustada. Ctrl+Z desfaz.");
          return;
        }
        if (!arrastando) return;
        const { base, ultimo, parte, camadas } = arrastando;
        const [dLeste, dNorte] = emMetros(ultimo[0], ultimo[1], arrastando);
        arrastando = null;
        if (quadroArraste !== null) { cancelAnimationFrame(quadroArraste); quadroArraste = null; }
        map.scrollZoom.enable();
        canvas.style.cursor = modoRef.current === "mover" ? "grab" : "";

        // o desfazer volta ao estado de ANTES do arraste
        const antesDoArraste: Estado = {
          t: base,
          ajustes: ajustesRef.current,
          excluidas: excluidasRef.current,
          edicoes: edicoesRef.current,
        };
        setHistorico((h) => [...h.slice(-50), antesDoArraste]);
        if (parte) {
          const [pl, pn] = telaParaParte(dLeste, dNorte, base);
          const novos = antesDoArraste.ajustes.map((a) => (mesmaPeca(a, parte)
            ? { ...a, t: { ...parte.t, offsetLesteM: parte.t.offsetLesteM + pl, offsetNorteM: parte.t.offsetNorteM + pn } } : a));
          ajustesRef.current = novos;
          setAjustes(novos);
          redesenhar(base, ocultosRef.current);
        } else {
          const novo: Transform = {
            ...base,
            offsetLesteM: base.offsetLesteM + dLeste,
            offsetNorteM: base.offsetNorteM + dNorte,
          };
          tRef.current = novo;
          setT(novo);
          // a geometria assume a posição e o empurrão visual zera no mesmo quadro
          redesenhar(novo, ocultosRef.current);
        }
        for (const id of camadas) {
          if (map.getLayer(id)) map.setPaintProperty(id, "line-translate", [0, 0]);
        }
      };

      window.addEventListener("mousemove", aoMover);
      window.addEventListener("mouseup", aoSoltar);
      limparArrasteRef.current = () => {
        if (quadroArraste !== null) cancelAnimationFrame(quadroArraste);
        window.removeEventListener("mousemove", aoMover);
        window.removeEventListener("mouseup", aoSoltar);
      };

      // ---- área de uma parte nova: um clique por vértice; fecha clicando no
      // primeiro ponto (ou duplo clique). O MapLibre manda dois "click" antes
      // do "dblclick", então o duplo clique só fecha — o vértice já entrou.
      map.on("click", (e: MapMouseEvent) => {
        if (modoRef.current === "quadra") { numerarQuadraRef.current(e.lngLat.lng, e.lngLat.lat); return; }
        if (modoRef.current === "lote") {
          const seq = ++buscaLote.current;
          const { lng, lat } = e.lngLat;
          setLoteAlvo(null);
          void enviarJson<LoteAlvo>(`/api/admin/cartografia/${camada.id}/lote`, "POST", { lng, lat }).then((r) => {
            if (seq !== buscaLote.current || modoRef.current !== "lote") return;
            if (r.ok) { setLoteAlvo({ ...r.dados, lng, lat }); setErro(null); }
            else setErro(r.erro);
          });
          return;
        }
        // dividir ou apagar um trecho da linha já escolhida
        if (modoRef.current === "vertices" && ferramentaLinhaRef.current !== "vertices" && linhaSelecionadaRef.current) {
          if (editarLinhaNoPontoRef.current(e)) return;
        }
        if (modoRef.current === "objeto" || modoRef.current === "vertices") {
          if (modoRef.current === "objeto") {
            const parteHit = map.queryRenderedFeatures(e.point, { layers: ["partes-fundo"] })[0];
            const id = String(parteHit?.properties?.id ?? "");
            if (id && ajustesRef.current.some((a) => a.id === id)) {
              ativaRef.current = id; setAtiva(id); setModo("mover");
              setMsg(`“${parteHit.properties?.nome ?? "Peça"}” selecionada. Arraste para mover só ela.`);
              return;
            }
          }
          const hit = linhaVisivelRef.current(e);
          const s = hit ? { feature: hit.feature, linha: hit.linha } : null;
          if (!s) { setMsg("Clique mais perto de uma linha da planta."); return; }
          linhaSelecionadaRef.current = s; setLinhaSelecionada(s);
          if (modoRef.current === "objeto") criarParteDaLinhaRef.current(s);
          else { desenharLinhaSelecionada(s); setMsg("Arraste os pontos laranja para reajustar esta linha."); }
          return;
        }
        if (modoRef.current !== "parte") return;
        const atual = desenhoRef.current;
        if (atual.length >= 3) {
          const p0 = map.project(atual[0] as [number, number]);
          if (Math.hypot(p0.x - e.point.x, p0.y - e.point.y) < 12) { fecharAreaRef.current(); return; }
        }
        const novo = [...atual, [e.lngLat.lng, e.lngLat.lat] as [number, number]];
        desenhoRef.current = novo;
        setDesenho(novo);
      });
      map.on("dblclick", (e: MapMouseEvent) => {
        if (modoRef.current !== "parte") return;
        e.preventDefault();
        fecharAreaRef.current();
      });

      // ---- editar perímetro: botão direito num vértice tira o ponto ----
      map.on("contextmenu", (e: MapMouseEvent) => {
        if (modoRef.current !== "perimetro") return;
        const parte = ajustesRef.current.find((a) => a.id === ativaRef.current);
        const hit = map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ["perimetro-vertice"] })[0];
        if (!parte || !hit) return;
        e.preventDefault();
        const k = Number(hit.properties?.k), j = Number(hit.properties?.j);
        const anel = aneisParte(parte)[k];
        if (!anel || anel.length <= 3) { setMsg("O perímetro precisa de pelo menos três pontos."); return; }
        gravarPerimetroRef.current(parte.id, k, anel.filter((_, i) => i !== j));
      });

      // ---- apagar linha ----
      map.on("click", (e: MapMouseEvent) => {
        if (modoRef.current !== "apagar") return;
        apagarNoPontoRef.current(e);
      });

      // ---- pontos de controle ----
      map.on("click", (e: MapMouseEvent) => {
        if (modoRef.current !== "pontos") return;
        const p: [number, number] = [e.lngLat.lng, e.lngLat.lat];
        if (!pendenteRef.current) {
          pendenteRef.current = p;
          setPendente(p);
          setPares((atuais) => { desenharPares(atuais, p); return atuais; });
        } else {
          const par = { planta: pendenteRef.current, satelite: p };
          pendenteRef.current = null;
          setPendente(null);
          setPares((atuais) => { const novo = [...atuais, par]; desenharPares(novo, null); return novo; });
        }
      });
    })();

    return () => {
      cancelado = true;
      limparArrasteRef.current?.();
      limparArrasteRef.current = null;
      mapa?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camada.id]);

  // o modo controla o pan do mapa e o cursor
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (modo === "perimetro") {
      // o mapa ainda anda arrastando fora dos pontos; o ponto pego trava o pan no mousedown
      map.dragPan.enable(); map.getCanvas().style.cursor = "crosshair";
    } else if (modo === "mover" || modo === "vertices" || modo === "selecao") {
      map.dragPan.disable(); map.getCanvas().style.cursor = modo === "mover" ? "grab" : "crosshair";
    } else {
      map.dragPan.enable(); map.getCanvas().style.cursor = modo === "pontos" || modo === "parte" || modo === "objeto" || modo === "apagar" ? "crosshair" : "";
    }
    // no desenho da área o duplo clique fecha a área, não aproxima o mapa
    if (modo === "parte") map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
    // Shift + arrastar soma caixas na seleção; o zoom por caixa do MapLibre usa o mesmo gesto
    if (modo === "selecao") map.boxZoom.disable(); else map.boxZoom.enable();
    // a seleção só vale dentro do próprio modo: em outro modo ela confundiria o que vai ser movido
    if (modo !== "selecao" && selecaoRef.current.size) limparSelecao();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, carregando]);

  // a área em desenho aparece no mapa enquanto é desenhada
  useEffect(() => {
    const map = mapRef.current;
    const fonte = map?.getSource("desenho") as GeoJSONSource | undefined;
    if (!fonte) return;
    const feats: GeoJSON.Feature[] = desenho.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: p }, properties: {} }));
    if (desenho.length >= 2) {
      feats.push({ type: "Feature", geometry: { type: "LineString", coordinates: desenho.length >= 3 ? [...desenho, desenho[0]] : desenho }, properties: {} });
    }
    fonte.setData({ type: "FeatureCollection", features: feats });
  }, [desenho, carregando]);

  // trocar a parte ativa muda o que vai para a fonte que o arraste empurra
  useEffect(() => { redesenhar(tRef.current, ocultosRef.current); }, [ativa, redesenhar]);
  // o mapa ganha (ou devolve) a altura do painel de baixo
  const temSelecao = selecao.size > 0;
  useEffect(() => { mapRef.current?.resize(); }, [painelAberto, modo, temSelecao, erro, ajustes.length, mapaGrande]);
  useEffect(() => { desenharLinhaSelecionada(modo === "vertices" ? linhaSelecionada : null); }, [linhaSelecionada, modo, carregando, desenharLinhaSelecionada]);

  /** Contorno da peça ativa com vértices e pontos do meio (modo "Editar perímetro"). */
  const desenharPerimetro = useCallback(() => {
    const fonte = mapRef.current?.getSource("perimetro") as GeoJSONSource | undefined;
    if (!fonte) return;
    const parte = modoRef.current === "perimetro" ? ajustesRef.current.find((a) => a.id === ativaRef.current) : null;
    if (!parte) { fonte.setData(VAZIO); return; }
    const m = compor(afim(centroRef.current, tRef.current), matrizParte(parte));
    const feats: GeoJSON.Feature[] = [];
    aneisParte(parte).forEach((anel, k) => {
      const tela = anel.map((p) => aplicarMatrizPonto(m, p));
      feats.push({ type: "Feature", geometry: { type: "LineString", coordinates: [...tela, tela[0]] }, properties: { k } });
      tela.forEach((c, j) => {
        const d = tela[(j + 1) % tela.length];
        feats.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: { tipo: "v", k, j } });
        feats.push({ type: "Feature", geometry: { type: "Point", coordinates: [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2] }, properties: { tipo: "m", k, j } });
      });
    });
    fonte.setData({ type: "FeatureCollection", features: feats });
  }, []);
  useEffect(() => { desenharPerimetro(); }, [modo, ativa, ajustes, t, carregando, desenharPerimetro]);
  // sem peça escolhida não há perímetro para editar
  useEffect(() => { if (modo === "perimetro" && !ativa) setModo("mover"); }, [modo, ativa]);

  gravarPerimetroRef.current = (id, k, anel) => {
    const lista = ajustesRef.current;
    const parte = lista.find((a) => a.id === id);
    if (!parte || anel.length < 3) return;
    // o pivô fica onde estava: sem isso a peça inteira "pularia" junto com o centro do contorno novo
    const pivo = parte.pivo ?? centroParte(parte);
    const editada: AjusteLocal = k === 0 ? { ...parte, pivo, area: anel }
      : { ...parte, pivo, areasExtras: (parte.areasExtras ?? []).map((x, i) => (i === k - 1 ? anel : x)) };
    const novos = lista.map((a) => (a.id === id ? editada : a));
    // as linhas da planta são redistribuídas entre as peças pelo contorno novo
    membrosRef.current = { chave: "", m: [] };
    definir(tRef.current, novos);
    const vizinha = novos.find((a) => !mesmaPeca(a, editada) && partesSobrepostas(a, editada));
    setErro(null);
    setMsg(vizinha ? `Contorno ajustado, mas ainda passa por cima de “${vizinha.nome}”. Puxe os pontos para dentro antes de salvar.`
      : "Contorno ajustado. Ctrl+Z desfaz.");
  };

  criarParteDaLinhaRef.current = (s) => {
    const bruto = brutoRef.current;
    if (!bruto) return;
    const existente = membrosRef.current.m[s.feature]?.[s.linha] ?? -1;
    if (existente >= 0 && ajustesRef.current[existente]) {
      const id = ajustesRef.current[existente].id;
      ativaRef.current = id; setAtiva(id); setModo("mover");
      setMsg(`“${ajustesRef.current[existente].nome}” selecionada. Arraste para mover só esta peça.`);
      return;
    }
    const linha = coordenadasLinha(bruto, s);
    if (!linha?.length) return;
    const fechada = linha.length >= 4 && Math.hypot(linha[0][0] - linha.at(-1)![0], linha[0][1] - linha.at(-1)![1]) < 1e-8;
    let area: [number, number][];
    if (fechada) area = linha.slice(0, -1);
    else {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of linha) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const folga = Math.max((x1 - x0) * 0.08, (y1 - y0) * 0.08, 0.000003);
      area = [[x0 - folga, y0 - folga], [x1 + folga, y0 - folga], [x1 + folga, y1 + folga], [x0 - folga, y1 + folga]];
    }
    const encosta = ajustesRef.current.find((a) => partesSobrepostas(a, { area }));
    if (encosta) { setMsg(`Essa peça encosta em “${encosta.nome}”. Selecione essa parte ou remova-a primeiro.`); return; }
    const numero = ajustesRef.current.length + 1;
    const id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).slice(0, 13);
    const nomeCad = String(bruto.features[s.feature].properties?.layer || "").trim();
    const nova: AjusteLocal = { id, nome: `${nomeCad || "Peça"} ${numero}`.slice(0, 60), nomeCad, area, t: { ...TRANSFORM_ZERO } };
    ativaRef.current = id; setAtiva(id);
    definir(tRef.current, [...ajustesRef.current, nova]);
    setModo("mover");
    setMsg(`${nova.nome} selecionada diretamente. Arraste para mover só ela.`);
  };

  /**
   * Refaz um objeto da planta a partir do ORIGINAL com as correções da lista,
   * na ordem. Toda correção de linha passa por aqui (nunca altera o objeto no
   * lugar), e é isso que deixa o desfazer voltar uma linha dividida ou movida.
   */
  function reconstruir(i: number, lista: EdicaoGeometria[]) {
    const original = originalRef.current, bruto = brutoRef.current;
    const o = original?.features[i];
    if (!original || !bruto) return;
    if (!o) {
      const manuais = lista.filter((e) => e.feature >= original.features.length)
        .map((e) => ({ ...e, feature: e.feature - original.features.length }));
      bruto.features.splice(original.features.length, Infinity, ...aplicarEdicoesGeoJSON<GeoJSON.FeatureCollection>({ type: "FeatureCollection", features: [] }, manuais).features);
      return;
    }
    const minhas = lista.filter((e) => e.feature === i).map((e) => ({ ...e, feature: 0 }));
    bruto.features[i] = aplicarEdicoesGeoJSON({ type: "FeatureCollection", features: [o] }, minhas).features[0];
  }

  function trocarEdicoes(lista: EdicaoGeometria[], tocados: Iterable<number>) {
    edicoesRef.current = lista; setEdicoes(lista);
    const indices = new Set(tocados);
    let manuaisRefeitos = false;
    for (const i of indices) {
      if (i >= (originalRef.current?.features.length ?? Infinity)) {
        if (manuaisRefeitos) continue;
        manuaisRefeitos = true;
      }
      reconstruir(i, lista);
    }
    membrosRef.current.chave = "";
    redesenhar(tRef.current, ocultosRef.current);
  }

  /**
   * Grava a correção de uma linha. Substitui a ÚLTIMA correção da mesma linha
   * se ela não criou pedaços; senão entra no fim — as correções valem na ordem,
   * e tirar uma que dividiu a linha apagaria os pedaços (e mudaria as chaves
   * "i:j" das linhas que vieram depois).
   */
  gravarEdicaoRef.current = (nova: EdicaoGeometria) => {
    const lista = [...edicoesRef.current];
    let ultima = -1;
    lista.forEach((x, k) => { if (x.feature === nova.feature && x.linha === nova.linha) ultima = k; });
    if (!nova.extras?.length && ultima >= 0 && !lista[ultima].extras?.length && !lista[ultima].criar) lista[ultima] = nova;
    else lista.push(nova);
    trocarEdicoes(lista, [nova.feature]);
  };

  /**
   * "Dividir" e "Apagar trecho" na linha escolhida (áudio do Carlos, 10/11:
   * "a ponta dela não era necessária, a outra já era necessária"). O clique é
   * levado ao desenho cru pela matriz da linha e cai no segmento mais próximo.
   */
  editarLinhaNoPontoRef.current = (e: MapMouseEvent) => {
    const map = mapRef.current, bruto = brutoRef.current, s = linhaSelecionadaRef.current;
    if (!map || !bruto || !s) return false;
    const coords = coordenadasLinha(bruto, s);
    if (!coords) return false;
    const g = afim(centroRef.current, tRef.current);
    const k = membrosRef.current.m[s.feature]?.[s.linha] ?? -1;
    const a = k >= 0 ? ajustesRef.current[k] : null;
    const inv = inverter(a ? compor(g, matrizParte(a)) : g);
    const cru = aplicarMatrizPonto(inv, [e.lngLat.lng, e.lngLat.lat]);
    const lado = map.unproject([e.point.x + 12, e.point.y]);
    const limite = Math.hypot(...(aplicarMatrizPonto(inv, [lado.lng, lado.lat]).map((v, n) => v - cru[n]) as [number, number]));
    const alvo = segmentoMaisProximo(coords, cru);
    // fora da linha laranja: deixa o clique escolher outra linha
    if (!alvo || Math.sqrt(alvo.d2) > limite) return false;
    const multi = bruto.features[s.feature]?.geometry?.type === "MultiLineString";
    const ferramenta = ferramentaLinhaRef.current;
    let primeira: [number, number][], segunda: [number, number][];
    if (ferramenta === "dividir") {
      primeira = [...coords.slice(0, alvo.j), alvo.ponto];
      segunda = [alvo.ponto, ...coords.slice(alvo.j)];
    } else {
      primeira = coords.slice(0, alvo.j);
      segunda = coords.slice(alvo.j);
    }
    const ok1 = primeira.length >= 2, ok2 = segunda.length >= 2;
    if (!ok1 && !ok2) {
      // linha de um segmento só: apagar o trecho é apagar a linha
      registrar();
      const chave = multi ? `${s.feature}:${s.linha}` : String(s.feature);
      const novo = new Set(excluidasRef.current); novo.add(chave);
      excluidasRef.current = novo; setExcluidas(novo);
      linhaSelecionadaRef.current = null; setLinhaSelecionada(null);
      redesenhar(tRef.current, ocultosRef.current);
      setMsg("A linha tinha um trecho só e foi apagada inteira. Ctrl+Z desfaz.");
      return true;
    }
    registrar();
    const fica = ok1 ? primeira : segunda;
    const extras = ok1 && ok2 ? [segunda] : undefined;
    gravarEdicaoRef.current({ feature: s.feature, linha: s.linha, coordinates: fica, ...(extras ? { extras } : {}) });
    desenharLinhaSelecionada(s, fica);
    setMsg(ferramenta === "dividir"
      ? "Linha dividida em duas. Escolha o pedaço que quer apagar ou mover. Ctrl+Z desfaz."
      : extras ? "Trecho apagado; a linha virou duas. Ctrl+Z desfaz." : "Ponta apagada. Ctrl+Z desfaz.");
    return true;
  };

  /**
   * Seleção em caixa: pega as linhas cujo centro cai dentro do retângulo, na
   * posição em que aparecem (com a calibração e a parte de cada uma). É o
   * mesmo critério que decide a parte de uma linha, então "Mover juntas" leva
   * exatamente o que ficou destacado.
   */
  selecionarNaCaixaRef.current = (cantos, somar) => {
    const bruto = brutoRef.current;
    if (!bruto) return;
    const g = afim(centroRef.current, tRef.current);
    const ms = ajustesRef.current.map((a) => compor(g, matrizParte(a)));
    const membros = membrosRef.current.m;
    const esconder = ocultosRef.current, apagadas = excluidasRef.current;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of cantos) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const dentro = (c: [number, number] | null, k: number) => {
      if (!c) return false;
      const p = aplicarMatrizPonto(k >= 0 ? ms[k] : g, c);
      return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && pontoNaArea(p, cantos);
    };
    const novo = new Set(somar ? selecaoRef.current : []);
    bruto.features.forEach((f, i) => {
      if (!f.geometry || apagadas.has(String(i))) return;
      if (esconder.size && esconder.has(String(f.properties?.layer ?? ""))) return;
      if (f.geometry.type === "MultiLineString") {
        f.geometry.coordinates.forEach((l, j) => {
          const chave = `${i}:${j}`;
          if (!apagadas.has(chave) && dentro(centroLinha(l), membros[i]?.[j] ?? -1)) novo.add(chave);
        });
      } else if (dentro(centroFeature(f), membros[i]?.[0] ?? -1)) novo.add(String(i));
    });
    // a área fica guardada no desenho cru (sem a calibração da planta), como a das partes
    const invG = inverter(g);
    const cru = cantos.map((p) => aplicarMatrizPonto(invG, p));
    const caixas = somar ? [...caixasSelecaoRef.current, cru] : [cru];
    selecaoRef.current = novo; setSelecao(novo);
    caixasSelecaoRef.current = caixas; setCaixasSelecao(caixas);
    desenharSelecao(novo);
    setMsg(novo.size
      ? `${fmt(novo.size)} linha${novo.size === 1 ? "" : "s"} selecionada${novo.size === 1 ? "" : "s"}. Apague (Delete) ou mova juntas. Shift + arrastar soma outra área.`
      : "Nenhuma linha dentro do retângulo.");
  };

  /** Destaca em laranja as linhas selecionadas, na posição em que aparecem. */
  function desenharSelecao(chaves: Set<string>) {
    const map = mapRef.current, bruto = brutoRef.current;
    const fonte = map?.getSource("selecao") as GeoJSONSource | undefined;
    if (!fonte || !bruto) return;
    if (!chaves.size) { fonte.setData(VAZIO); return; }
    const g = afim(centroRef.current, tRef.current);
    const ms = ajustesRef.current.map((a) => compor(g, matrizParte(a)));
    const linhas: GeoJSON.Position[][] = [];
    for (const chave of chaves) {
      const [i, j] = chave.split(":").map(Number);
      const f = bruto.features[i];
      if (!f?.geometry) continue;
      const k = membrosRef.current.m[i]?.[Number.isInteger(j) ? j : 0] ?? -1;
      const m = k >= 0 ? ms[k] : g;
      const geo = f.geometry;
      const lista = geo.type === "MultiLineString" ? (Number.isInteger(j) && geo.coordinates[j] ? [geo.coordinates[j]] : [])
        : geo.type === "LineString" ? [geo.coordinates]
        : geo.type === "Polygon" ? geo.coordinates
        : geo.type === "MultiPolygon" ? geo.coordinates.flat() : [];
      for (const l of lista) linhas.push(l.map((p) => aplicarMatrizPonto(m, p as [number, number])));
      if (linhas.length > 60_000) break; // destaque é só visual; não trava a tela
    }
    fonte.setData({ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: linhas } }] });
  }

  function limparSelecao() {
    const vazio = new Set<string>();
    selecaoRef.current = vazio; setSelecao(vazio);
    caixasSelecaoRef.current = []; setCaixasSelecao([]);
    desenharSelecao(vazio);
  }

  function apagarSelecionadas() {
    const sel = selecaoRef.current;
    if (!sel.size) return;
    registrar();
    const novo = new Set(excluidasRef.current);
    for (const c of sel) novo.add(c);
    excluidasRef.current = novo; setExcluidas(novo);
    const n = sel.size;
    limparSelecao();
    redesenhar(tRef.current, ocultosRef.current);
    setMsg(`${fmt(n)} linha${n === 1 ? "" : "s"} apagada${n === 1 ? "" : "s"} de uma vez. Ctrl+Z desfaz.`);
  }

  /** As linhas selecionadas viram uma parte: andam, giram e esticam juntas. */
  function moverSelecionadasJuntas() {
    const caixas = caixasSelecaoRef.current;
    if (!selecaoRef.current.size || !caixas.length) return;
    const [area, ...extras] = caixas;
    const perimetros = { area, ...(extras.length ? { areasExtras: extras } : {}) };
    const bruto = brutoRef.current;
    const ajustes = ajustesRef.current;
    const existentes = new Set<number>();
    let todasEmPecas = true;
    for (const chave of selecaoRef.current) {
      const [i, j = 0] = chave.split(":").map(Number);
      const indice = membrosRef.current.m[i]?.[j] ?? -1;
      if (indice < 0) todasEmPecas = false;
      else existentes.add(indice);
    }
    if (todasEmPecas && existentes.size && bruto) {
      // Só reunir peças completas: uma seleção parcial nunca arrasta linhas que
      // não foram destacadas. Para uma peça de conjunto, respeita todos os membros.
      const tocadas = ajustes.filter((_, i) => existentes.has(i));
      const indices = new Set(ajustes.map((a, i) => tocadas.some(b => mesmaPeca(a, b)) ? i : -1));
      indices.delete(-1);
      const completas = membrosRef.current.m.every((linhas, i) => {
        if (excluidasRef.current.has(String(i))) return true;
        return linhas.every((k, j) => {
          const chave = bruto.features[i]?.geometry?.type === "MultiLineString" ? `${i}:${j}` : String(i);
          return !indices.has(k) || selecaoRef.current.has(chave) || excluidasRef.current.has(chave);
        });
      });
      if (completas) {
        if (tocadas.every(a => mesmaPeca(a, tocadas[0]))) {
          limparSelecao(); setErro(null); selecionarParte(tocadas[0].id); setModo("mover");
        } else reunirSelecionadas(tocadas);
        return;
      }
    }
    // Retângulo que encosta em peça vizinha (pedido do Carlos, 17/11/2026):
    // em vez de travar pedindo para ajustar uma peça que nem aparece na vista,
    // a parte nova fica só com o que está fora das peças existentes. As linhas
    // selecionadas que já são de outra peça continuam nela.
    let contorno: Pick<AjusteLocal, "area" | "areasExtras"> = perimetros;
    let ficaram = 0;
    const vizinhas = ajustes.filter((a) => partesSobrepostas(a, perimetros));
    if (vizinhas.length) {
      const aneis = recortarFora(aneisParte(perimetros), vizinhas.flatMap(aneisParte));
      if (!aneis.length || aneis.length > 40 || aneis.some((a) => a.length > 300)) {
        setParteConflito(vizinhas[0].id);
        setErro({
          mensagem: !aneis.length ? `A seleção cai inteira dentro da peça “${vizinhas[0].nome}”.` : "O recorte da seleção ficou complexo demais.",
          motivo: "Cada linha da planta só pode pertencer a uma parte.",
          solucao: !aneis.length ? "Use Localizar peça para abrir e ajustar a peça existente." : "Selecione um trecho menor, ou use Desenhar perímetro em volta das quadras.",
          codigo: "partes_sobrepostas", status: 0,
        });
        return;
      }
      contorno = { area: aneis[0], ...(aneis.length > 1 ? { areasExtras: aneis.slice(1) } : {}) };
      if (bruto) {
        let livres = 0;
        for (const chave of selecaoRef.current) {
          const [i, j] = chave.split(":").map(Number);
          if ((membrosRef.current.m[i]?.[Number.isInteger(j) ? j : 0] ?? -1) >= 0) { ficaram++; continue; }
          const f = bruto.features[i];
          const c = f?.geometry?.type === "MultiLineString" && Number.isInteger(j)
            ? centroLinha(f.geometry.coordinates[j] as [number, number][]) : f ? centroFeature(f) : null;
          if (c && pertenceParte(c, contorno)) livres++;
        }
        if (!livres) {
          setParteConflito(vizinhas[0].id);
          setErro({
            mensagem: `As linhas selecionadas já pertencem à peça “${vizinhas[0].nome}”.`,
            motivo: "Cada linha da planta só pode pertencer a uma parte.",
            solucao: "Use Localizar peça para abrir e ajustar a peça existente.",
            codigo: "partes_sobrepostas", status: 0,
          });
          return;
        }
      }
    }
    const numero = ajustesRef.current.reduce((n, a) => Math.max(n, Number(a.nome.match(/(\d+)$/)?.[1] ?? 0)), 0) + 1;
    const id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).slice(0, 13);
    const nova: AjusteLocal = { id, nome: `Parte ${numero}`, ...contorno, t: { ...TRANSFORM_ZERO } };
    const n = selecaoRef.current.size - ficaram;
    limparSelecao();
    setErro(null);
    ativaRef.current = id; setAtiva(id);
    definir(tRef.current, [...ajustesRef.current, nova]);
    setModo("mover");
    setPainelAberto(true); setAba("posicao");
    setMsg(`${nova.nome} criada com ${fmt(n)} linhas. Arraste para mover juntas; gire ou mude o tamanho no painel de baixo.` +
      (vizinhas.length ? ` O que já era de ${vizinhas.map((a) => `“${a.nome}”`).slice(0, 3).join(", ")}${vizinhas.length > 3 ? "…" : ""} ficou na peça de origem.` : ""));
  }

  fecharAreaRef.current = () => {
    const map = mapRef.current, bruto = brutoRef.current;
    // o duplo clique deixa vértices repetidos no fim: fora
    const pts: [number, number][] = [];
    for (const p of desenhoRef.current) {
      const ult = pts[pts.length - 1];
      if (ult && map) {
        const a = map.project(ult), b = map.project(p);
        if (Math.hypot(a.x - b.x, a.y - b.y) < 4) continue;
      }
      pts.push(p);
    }
    if (pts.length < 3 || !bruto) {
      setErro({
        mensagem: "A área precisa de pelo menos três pontos.",
        solucao: "Clique em volta da quadra ou do trecho que quer mover e feche clicando no primeiro ponto.",
        codigo: "area_curta", status: 0,
      });
      return;
    }
    // seleção por pontos (item 10 do PDF de 17/11): o contorno marcado soma
    // as linhas de dentro à seleção, como o retângulo do Selecionar área
    if (laco) {
      if (pts.length > 300) { setMsg("Use até 300 pontos no contorno."); return; }
      desenhoRef.current = []; setDesenho([]); setLaco(false);
      setModo("selecao");
      selecionarNaCaixaRef.current(pts, true);
      return;
    }
    // a área é guardada no desenho cru: desfaz a calibração da planta inteira
    const inv = inverter(afim(centroRef.current, tRef.current));
    let area = pts.map((p) => aplicarMatrizPonto(inv, p));
    const atuais = ajustesRef.current;
    if (novoPoligono) {
      // O mesmo critério de pertencimento usado na publicação e no worker.
      const g = afim(centroRef.current, tRef.current);
      const candidatos = atuais.map((a) => pts.map((p) => aplicarMatrizPonto(inverter(compor(g, matrizParte(a))), p)));
      const k = candidatos.findIndex((cru, i) => pertenceParte(centroArea(cru), atuais[i]));
      const cru = k >= 0 ? candidatos[k] : area;
      if (k < 0 && atuais.some((a) => pertenceParte(centroArea(cru), a))) {
        setMsg("Essa parte foi deslocada. Desenhe no local atual da parte ou ajuste sua posição primeiro."); return;
      }
      if (new Set(cru.map((p) => p.join(","))).size < 3) { setMsg("Marque três cantos diferentes."); return; }
      registrar();
      const feature = bruto.features.length;
      gravarEdicaoRef.current({ criar: true, feature, linha: 0, coordinates: [...cru, cru[0]] });
      desenhoRef.current = []; setDesenho([]); setNovoPoligono(false);
      const alvo = { feature, linha: 0 };
      linhaSelecionadaRef.current = alvo; setLinhaSelecionada(alvo); setFerramentaLinha("vertices"); setModo("vertices");
      setErro(null); setMsg("Polígono desenhado. Ajuste os vértices ou salve a planta."); return;
    }
    // perímetro que cruza outra peça: fica só a parte de fora (17/11/2026)
    const vizinhas = atuais.filter((a) => partesSobrepostas(a, { area }));
    let areasExtras: [number, number][][] | undefined;
    if (vizinhas.length) {
      const aneis = recortarFora([area], vizinhas.flatMap(aneisParte));
      if (!aneis.length || aneis.length > 40 || aneis.some((a) => a.length > 300)) {
        setParteConflito(vizinhas[0].id);
        setErro({
          mensagem: !aneis.length ? `A área nova cai inteira dentro de “${vizinhas[0].nome}”.` : "O recorte da área ficou complexo demais.",
          motivo: "Cada linha da planta só pode pertencer a uma parte.",
          solucao: !aneis.length ? "Use Localizar peça para abrir e ajustar a peça existente." : "Desenhe uma área menor, sem cruzar o contorno laranja da outra parte.",
          codigo: "partes_sobrepostas", status: 0,
        });
        return;
      }
      area = aneis[0];
      if (aneis.length > 1) areasExtras = aneis.slice(1);
    }
    // linhas que a área nova pega e que ainda não são de outra parte
    const linhas = bruto.features.reduce((n, f, i) => {
      const novas = partesDasLinhas(f, [{ area, areasExtras }]);
      const ja = membrosRef.current.m[i];
      return n + novas.reduce((s, k, j) => s + (k === 0 && (ja?.[j] ?? -1) < 0 ? 1 : 0), 0);
    }, 0);
    if (!linhas) {
      setErro({
        mensagem: "Nenhuma linha da planta caiu dentro da área.",
        solucao: "Desenhe a área em volta das linhas amarelas que quer mover.",
        codigo: "area_vazia", status: 0,
      });
      return;
    }
    const numero = atuais.reduce((n, a) => Math.max(n, Number(a.nome.match(/(\d+)$/)?.[1] ?? 0)), 0) + 1;
    const id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).slice(0, 13);
    const nova: AjusteLocal = { id, nome: `Parte ${numero}`, area, ...(areasExtras ? { areasExtras } : {}), t: { ...TRANSFORM_ZERO } };
    setErro(null);
    desenhoRef.current = [];
    setDesenho([]);
    ativaRef.current = id;
    setAtiva(id);
    definir(tRef.current, [...atuais, nova]);
    setModo("mover");
    setMsg(`${nova.nome} criada com ${fmt(linhas)} linhas. Arraste para encaixar só este trecho.`);
  };

  /**
   * Apagar: acha a linha da planta mais perto do clique e tira da lista do mapa.
   * O ponto clicado volta para as coordenadas do desenho cru (desfazendo a
   * calibração da planta ou da parte daquela linha) e a distância é medida lá,
   * sem projetar as dezenas de milhares de vértices na tela a cada clique.
   */
  linhaVisivelRef.current = (e, somenteLinhas = true) => {
    const map = mapRef.current, bruto = brutoRef.current;
    if (!map || !bruto) return null;
    const tol = 9;
    const achados = map.queryRenderedFeatures(
      [[e.point.x - tol, e.point.y - tol], [e.point.x + tol, e.point.y + tol]],
      { layers: ["planta", "planta-parte"].filter((id) => map.getLayer(id)) }
    );
    const indices = [...new Set(achados.map((f) => Number(f.properties?.__i)).filter((n) => Number.isInteger(n)))];
    if (!indices.length) return null;
    const g = afim(centroRef.current, tRef.current);
    const ajs = ajustesRef.current;
    const invs = ajs.map((a) => inverter(compor(g, matrizParte(a))));
    const invG = inverter(g);
    const clique: [number, number] = [e.lngLat.lng, e.lngLat.lat];
    const cosLat = Math.cos((clique[1] * Math.PI) / 180);
    // distância ponto–segmento em graus, com a longitude encolhida pela latitude
    const dist = (p: [number, number], a: GeoJSON.Position, b: GeoJSON.Position) => {
      const ax = a[0] * cosLat, ay = a[1], bx = b[0] * cosLat, by = b[1], px = p[0] * cosLat, py = p[1];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const u = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
      return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
    };
    const pontoCru = (k: number) => aplicarMatrizPonto(k >= 0 ? invs[k] : invG, clique) as [number, number];
    let melhor: (HitLinha & { d: number }) | null = null;
    for (const i of indices) {
      const f = bruto.features[i];
      if (!f?.geometry) continue;
      if (somenteLinhas && f.geometry.type !== "MultiLineString" && f.geometry.type !== "LineString") continue;
      const camadaCad = String(f.properties?.layer ?? "");
      const linhas: GeoJSON.Position[][] =
        f.geometry.type === "MultiLineString" ? f.geometry.coordinates
        : f.geometry.type === "LineString" ? [f.geometry.coordinates]
        : f.geometry.type === "Polygon" ? f.geometry.coordinates
        : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates.flat()
        : [];
      const multi = f.geometry.type === "MultiLineString";
      linhas.forEach((l, j) => {
        const chave = multi ? `${i}:${j}` : String(i);
        if (excluidasRef.current.has(chave)) return;
        const k = multi ? (membrosRef.current.m[i]?.[j] ?? -1) : (membrosRef.current.m[i]?.[0] ?? -1);
        const p = pontoCru(k);
        for (let v = 1; v < l.length; v++) {
          const d = dist(p, l[v - 1], l[v]);
          if (!melhor || d < melhor.d) melhor = { feature: i, linha: j, chave, d, camada: camadaCad };
        }
      });
    }
    // aceita até ~2× a tolerância do clique, convertida de pixels para graus
    const a = map.unproject([e.point.x, e.point.y]), b = map.unproject([e.point.x + tol * 2, e.point.y]);
    const limite = Math.abs(b.lng - a.lng) * cosLat;
    const achado = melhor as (HitLinha & { d: number }) | null;
    return achado && achado.d <= limite ? achado : null;
  };

  apagarNoPontoRef.current = (e) => {
    const achado = linhaVisivelRef.current(e, false);
    if (!achado) {
      setMsg("Nenhuma linha da planta neste ponto. Aproxime o mapa e clique em cima da linha.");
      return;
    }
    registrar();
    const novo = new Set(excluidasRef.current);
    novo.add(achado.chave);
    excluidasRef.current = novo;
    setExcluidas(novo);
    redesenhar(tRef.current, ocultosRef.current);
    setMsg(`Linha apagada${achado.camada ? ` (camada ${achado.camada})` : ""}. Ctrl+Z desfaz.`);
  };

  function restaurarApagadas() {
    if (!excluidasRef.current.size) return;
    registrar();
    const vazio = new Set<string>();
    excluidasRef.current = vazio;
    setExcluidas(vazio);
    redesenhar(tRef.current, ocultosRef.current);
  }

  function mudarEspessura(k: number) {
    setEspessura(k);
    const map = mapRef.current;
    if (!map) return;
    for (const [id, base] of [["planta", LARGURA.linha], ["planta-contorno", LARGURA.contorno], ["planta-parte", LARGURA.parte], ["planta-parte-contorno", LARGURA.contorno]] as const) {
      if (map.getLayer(id)) map.setPaintProperty(id, "line-width", largura(base, k));
    }
  }

  /** "Mais e menos" do mapa (áudio do Carlos, 18/11): tamanho em % da peça ativa ou da planta inteira. */
  function escalarPasso(d: number) {
    const lim = (v: number) => Math.min(2, Math.max(0.5, Math.round(v * 1e5) / 1e5));
    if (parteAtual) aplicarParte((pt) => ({ ...pt, escala: lim((pt.escala || 1) + d / 100) }));
    else aplicar({ ...tRef.current, escala: lim(tRef.current.escala + d / 100) });
  }
  function girarAtual(d: number) {
    if (parteAtual) aplicarParte((pt) => ({ ...pt, rotacaoGraus: girarPasso(pt.rotacaoGraus, d) }));
    else aplicar({ ...tRef.current, rotacaoGraus: girarPasso(tRef.current.rotacaoGraus, d) });
  }

  function cancelarDesenho() {
    setLaco(false);
    desenhoRef.current = [];
    setDesenho([]);
    setModo("mover");
  }

  function selecionarParte(id: string | null) {
    if (id !== ativaRef.current) {
      pendenteRef.current = null; setPendente(null); setPares([]); setResiduo(null); desenharPares([], null);
    }
    ativaRef.current = id;
    setAtiva(id);
    if (modo === "parte") cancelarDesenho();
    if (id && modo === "pontos") setModo("mover");
  }

  function localizarParte(id: string) {
    const parte = ajustesRef.current.find(p => p.id === id);
    if (!parte) return;
    selecionarParte(id);
    setModo("mover");
    setErro(null);
    const posicao = compor(afim(centroRef.current, tRef.current), matrizParte(parte));
    const pontos = aneisParte(parte).flat().map(p => aplicarMatrizPonto(posicao, p));
    const xs = pontos.map(p => p[0]), ys = pontos.map(p => p[1]);
    mapRef.current?.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 50, maxZoom: 20 });
    redesenhar(tRef.current, ocultosRef.current);
  }

  function reunirSelecionadas(membros: AjusteLocal[]) {
    if (!membros.length) return;
    const idGrupo = crypto.randomUUID();
    limparSelecao();
    setErro(null);
    selecionarParte(membros[0].id);
    setModo("mover");
    definir(tRef.current, reunirPecas(ajustesRef.current, membros, idGrupo));
    setMsg("Peças reunidas. Os próximos ajustes movem o conjunto. Você pode voltar a separá-las.");
  }

  function removerParte(id: string) {
    const restantes = ajustesRef.current.filter((a) => a.id !== id);
    ativaRef.current = null;
    setAtiva(null);
    definir(tRef.current, restantes);
  }

  function renomearParte(id: string, nome: string) {
    setAjustes((lista) => lista.map((a) => (a.id === id ? { ...a, nome: nome.slice(0, 60) } : a)));
  }

  const mover = useCallback((dLeste: number, dNorte: number) => {
    if (ativaRef.current) {
      // as setas falam em direção da tela (norte, leste); a parte guarda o
      // deslocamento antes do giro da planta
      const [pl, pn] = telaParaParte(dLeste, dNorte, tRef.current);
      aplicarParte((pt) => ({ ...pt, offsetLesteM: pt.offsetLesteM + pl, offsetNorteM: pt.offsetNorteM + pn }));
      return;
    }
    aplicar({ ...tRef.current, offsetLesteM: tRef.current.offsetLesteM + dLeste, offsetNorteM: tRef.current.offsetNorteM + dNorte });
  }, [aplicar, aplicarParte]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && ["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName)) return;
      const p = e.shiftKey ? 1 : passo;
      if (e.key === "ArrowUp") { e.preventDefault(); mover(0, p); }
      else if (e.key === "ArrowDown") { e.preventDefault(); mover(0, -p); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); mover(-p, 0); }
      else if (e.key === "ArrowRight") { e.preventDefault(); mover(p, 0); }
      else if (e.key === "z" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); desfazer(); }
      else if (e.key === "Enter" && modo === "parte") { e.preventDefault(); fecharAreaRef.current(); }
      else if (e.key === "Backspace" && modo === "parte" && desenhoRef.current.length) {
        e.preventDefault(); const v = desenhoRef.current.slice(0, -1); desenhoRef.current = v; setDesenho(v);
      }
      else if ((e.key === "+" || e.key === "=" || e.key === "-" || e.key === "_") && modo === "mover" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault(); escalarPasso((e.key === "+" || e.key === "=" ? 1 : -1) * (e.shiftKey ? 0.1 : 1));
      }
      else if ((e.key === "[" || e.key === "]") && modo === "mover") { e.preventDefault(); girarAtual(e.key === "[" ? 1 : -1); }
      else if ((e.key === "Delete" || e.key === "Backspace") && selecaoRef.current.size) { e.preventDefault(); apagarSelecionadas(); }
      // no desenho da área, Esc desiste da área; não fecha a calibração
      else if (e.key === "Escape") {
        if (modo === "parte") cancelarDesenho();
        else if (selecaoRef.current.size) limparSelecao();
        else if (pedirConfirmacao) setPedirConfirmacao(false);
        else fechar();
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  function desfazer() {
    const h = historico;
    if (!h.length) return;
    const anterior = h[h.length - 1];
    setHistorico(h.slice(0, -1));
    // a parte ativa pode ter sumido no passo desfeito (ex.: desfazer a criação)
    if (ativaRef.current && !anterior.ajustes.some((a) => a.id === ativaRef.current)) {
      ativaRef.current = null;
      setAtiva(null);
    }
    if (anterior.excluidas !== excluidasRef.current) {
      excluidasRef.current = anterior.excluidas;
      setExcluidas(anterior.excluidas);
    }
    if (anterior.edicoes !== edicoesRef.current) {
      const tocados = [...edicoesRef.current, ...anterior.edicoes].map((e) => e.feature);
      trocarEdicoes(anterior.edicoes, tocados);
      const s = linhaSelecionadaRef.current;
      if (s && brutoRef.current && !coordenadasLinha(brutoRef.current, s)) { linhaSelecionadaRef.current = null; setLinhaSelecionada(null); }
      else desenharLinhaSelecionada(modoRef.current === "vertices" ? s : null);
    }
    if (selecaoRef.current.size) limparSelecao();
    definir(anterior.t, anterior.ajustes, false);
  }

  function alternarLayer(nome: string) {
    setOcultos((atual) => {
      const novo = new Set(atual);
      if (novo.has(nome)) novo.delete(nome); else novo.add(nome);
      redesenhar(tRef.current, novo);
      return novo;
    });
  }

  /**
   * Leva a peça ativa (ou a planta inteira) para onde os pares mandam: os
   * marcados à mão e os que o "Encaixar pelas ruas" calcula seguem o mesmo caminho.
   */
  function aplicarPares(lista: ParDeControle[]): (Transform & { residuoM: number }) | string {
    const parte = ajustesRef.current.find(a => a.id === ativaRef.current);
    const inv = inverter(afim(centroRef.current, tRef.current));
    const locais = parte ? lista.map(p => ({ planta: aplicarMatrizPonto(inv, p.planta), satelite: aplicarMatrizPonto(inv, p.satelite) })) : lista;
    const ajuste = ajustarPorPontos(locais, parte ? parte.pivo ?? centroParte(parte) : centroRef.current, parte?.t ?? tRef.current);
    if (!ajuste) return "degenerado";
    if (parte && (Math.abs(ajuste.offsetLesteM) > 2_000 || Math.abs(ajuste.offsetNorteM) > 2_000 ||
      Math.abs(ajuste.rotacaoGraus) > 360 || ajuste.escala < 0.5 || ajuste.escala > 2)) {
      return "Os pontos excedem os limites do ajuste da quadra. Confira se os pares indicam os mesmos cantos.";
    }
    const novo = {
      offsetLesteM: ajuste.offsetLesteM, offsetNorteM: ajuste.offsetNorteM,
      rotacaoGraus: ajuste.rotacaoGraus, escala: ajuste.escala,
    };
    if (parte) aplicarParte(() => novo); else aplicar(novo);
    return ajuste;
  }

  function aplicarPontos() {
    const parte = ajustesRef.current.find(a => a.id === ativaRef.current);
    const ajuste = aplicarPares(pares);
    if (ajuste === "degenerado") {
      setErro({
        mensagem: "Não deu para calcular o ajuste com esses pontos.",
        motivo: "Os pontos marcados na planta estão praticamente no mesmo lugar — sem distância entre eles não há como medir giro nem escala.",
        solucao: "Marque o segundo par num ponto distante do primeiro, de preferência em cantos opostos da cidade.",
        codigo: "pontos_degenerados", status: 0,
      });
      return;
    }
    if (typeof ajuste === "string") { setMsg(ajuste); return; }
    setErro(null);
    setResiduo(ajuste.residuoM);
    setPares([]); setPendente(null); pendenteRef.current = null; desenharPares([], null);
    setMsg(`Pontos aplicados em ${parte?.nome ?? "toda a planta"}. Erro médio ${ajuste.residuoM.toFixed(2)} m.`);
  }

  /** Linhas como estão na tela: a peça ativa (que vai se mexer) e o resto (referência do outro lado da rua). */
  function linhasNaTela(idParte: string | null) {
    const bruto = brutoRef.current;
    if (!bruto) return null;
    const lista = ajustesRef.current;
    const chave = lista.map((a) => a.id).join("|");
    if (membrosRef.current.chave !== chave || membrosRef.current.m.length !== bruto.features.length) {
      membrosRef.current = { chave, m: calcularMembros(bruto, lista) };
    }
    const d = montar(bruto, centroRef.current, tRef.current, ocultosRef.current, lista, idParte, membrosRef.current.m, excluidasRef.current);
    if (!idParte) return { movel: linhasParaEncaixe({ type: "FeatureCollection", features: [...d.resto.features, ...d.parte.features] }), fixo: [] as Linha[] };
    const movel = linhasParaEncaixe(d.parte);
    // só as vizinhas interessam: o resto da cidade pesaria no cálculo à toa
    const [x0, y0, x1, y1] = caixaRobusta(movel, 0, 1);
    const folgaX = 150 / (111_320 * Math.cos((y0 * Math.PI) / 180)), folgaY = 150 / 110_540;
    const fixo = linhasParaEncaixe(d.resto).filter((l) => l.some((p) => p[0] > x0 - folgaX && p[0] < x1 + folgaX && p[1] > y0 - folgaY && p[1] < y1 + folgaY));
    return { movel, fixo };
  }

  const workerEncaixeRef = useRef<Worker | null>(null);
  useEffect(() => () => { workerEncaixeRef.current?.terminate(); workerEncaixeRef.current = null; }, []);
  function calcularEncaixe(movel: Linha[], fixo: Linha[], ruas: Linha[], aoPassar?: (n: number) => void): Promise<ResultadoEncaixe | FalhaEncaixe> {
    if (!workerEncaixeRef.current) workerEncaixeRef.current = new Worker(new URL("./encaixeRuas.worker.ts", import.meta.url));
    const w = workerEncaixeRef.current;
    return new Promise((resolve) => {
      w.onmessage = (e: MessageEvent<{ ok?: boolean; passada?: number; resultado?: ResultadoEncaixe | FalhaEncaixe; erro?: string }>) => {
        if (e.data.passada) { aoPassar?.(e.data.passada); return; }
        resolve(e.data.ok && e.data.resultado ? e.data.resultado : { erro: e.data.erro ?? "O cálculo do encaixe falhou.", amostras: 0 });
      };
      w.onerror = () => resolve({ erro: "O navegador interrompeu o cálculo do encaixe.", amostras: 0 });
      w.postMessage({ movel, fixo, ruas });
    });
  }

  async function buscarRuas(linhas: Linha[], pIni = 0.01, pFim = 0.99): Promise<Linha[] | null> {
    // 1% a 99% dos vértices: moldura e linha solta longe da cidade não alargam a busca
    const [x0, y0, x1, y1] = caixaRobusta(linhas, pIni, pFim);
    const fx = 150 / (111_320 * Math.cos((y0 * Math.PI) / 180)), fy = 150 / 110_540;
    const bbox = [x0 - fx, y0 - fy, x1 + fx, y1 + fy].map((v) => v.toFixed(5)).join(",");
    try {
      const r = await fetch(`/api/admin/cartografia/ruas?bbox=${bbox}`);
      const j = await r.json().catch(() => null) as { ruas?: Linha[]; error?: string; motivo?: string; solucao?: string; codigo?: string } | null;
      if (r.ok && j?.ruas) return j.ruas;
      setErro({ mensagem: j?.error ?? "Não foi possível buscar as ruas do OpenStreetMap.", motivo: j?.motivo, solucao: j?.solucao, codigo: j?.codigo ?? "ruas", status: r.status });
    } catch {
      setErro({ mensagem: "Não foi possível buscar as ruas do OpenStreetMap.", solucao: "Confira a internet e tente de novo.", codigo: "ruas", status: 0 });
    }
    return null;
  }

  const descreverEncaixe = (r: ResultadoEncaixe) =>
    `${Math.round(r.acertoAntes * 100)}% → ${Math.round(r.acertoDepois * 100)}% das ruas no meio do vão; ` +
    `moveu ${r.deslocamentoM.toFixed(1)} m` + (r.soDeslocamento ? "" : `, girou ${r.giroGraus.toFixed(2)}° e ficou com ${(r.escala * 100).toFixed(2)}% do tamanho`);

  /** "Encaixar pelas ruas": a peça ativa ou a planta inteira, sobre os eixos do OpenStreetMap. */
  async function encaixarPelasRuasDaPlanta() {
    if (encaixando) return;
    const alvo = ativaRef.current;
    const nome = ajustesRef.current.find((a) => a.id === alvo)?.nome ?? "toda a planta";
    const linhas = linhasNaTela(alvo);
    if (!linhas || !linhas.movel.length) { setMsg("Não há linhas visíveis para encaixar."); return; }
    setErro(null); setEncaixando(`Buscando as ruas do OpenStreetMap…`);
    try {
      const ruas = await buscarRuas([...linhas.movel, ...linhas.fixo]);
      if (!ruas) return;
      setEncaixando(`Encaixando ${nome} em ${fmt(ruas.length)} ruas…`);
      const r = await calcularEncaixe(linhas.movel, linhas.fixo, ruas,
        (n) => setEncaixando(`Encaixando ${nome} em ${fmt(ruas.length)} ruas (passada ${n} de 3)…`));
      if (ativaRef.current !== alvo) return;
      if (ehFalhaEncaixe(r)) { setMsg(r.erro); return; }
      const ajuste = aplicarPares(r.pares);
      if (typeof ajuste === "string") { setMsg(ajuste === "degenerado" ? "O encaixe não conseguiu medir esta peça." : ajuste); return; }
      setResiduo(null);
      setMsg(`Encaixe pelas ruas aplicado em ${nome}: ${descreverEncaixe(r)}. Confira sobre o satélite; Ctrl+Z desfaz.`);
    } finally {
      setEncaixando(null);
    }
  }

  /** Encaixa, uma a uma, as peças separadas que aparecem na vista (ex.: depois de "Separar quadras na vista"). */
  async function encaixarPecasDaVista() {
    const map = mapRef.current;
    if (encaixando || !map) return;
    const vista = map.getBounds(), global = afim(centroRef.current, tRef.current);
    const pecas: AjusteLocal[] = [];
    for (const a of ajustesRef.current) {
      if (pecas.some((p) => mesmaPeca(p, a))) continue;
      const centro = aplicarMatrizPonto(compor(global, matrizParte(a)), centroParte(a));
      if (vista.contains(centro)) pecas.push(a);
    }
    if (!pecas.length) { setMsg("Nenhuma peça separada nesta vista. Use “Separar quadras na vista” ou desenhe o perímetro de um bairro antes."); return; }
    const anterior = ativaRef.current;
    setErro(null); setEncaixando("Buscando as ruas do OpenStreetMap…");
    let feitas = 0, iguais = 0, falhas = 0;
    try {
      // Áudio do Carlos (27/11/2026, 12h47): "encaixar peças da vista não está
      // funcionando". As ruas eram buscadas para a planta INTEIRA: numa cidade
      // grande o retângulo passava do limite do OpenStreetMap (ou demorava
      // demais) e nada se mexia; e o corte de 1% nas pontas deixava sem ruas as
      // peças da beirada. Agora a busca cobre só as peças da tela e as vizinhas,
      // como no "Encaixar peça pelas ruas", que funciona.
      const porPeca = new Map(pecas.map((p) => [p.id, linhasNaTela(p.id)]));
      const daVista = [...porPeca.values()].flatMap((l) => l ? [...l.movel, ...l.fixo] : []);
      if (!daVista.length) { setMsg("As peças desta vista não têm linhas visíveis para encaixar."); return; }
      const ruas = await buscarRuas(daVista, 0, 1);
      if (!ruas) return;
      for (const [i, p] of pecas.entries()) {
        setEncaixando(`Encaixando peça ${i + 1} de ${pecas.length} (${p.nome})…`);
        ativaRef.current = p.id; setAtiva(p.id);
        // a peça anterior já se mexeu: a vizinhança desta é lida de novo
        const linhas = i === 0 ? porPeca.get(p.id) : linhasNaTela(p.id);
        if (!linhas?.movel.length) { falhas++; continue; }
        const r = await calcularEncaixe(linhas.movel, linhas.fixo, ruas);
        if (ehFalhaEncaixe(r)) { if (r.jaEncaixada) iguais++; else falhas++; continue; }
        if (typeof aplicarPares(r.pares) === "string") { falhas++; continue; }
        feitas++;
      }
    } finally {
      ativaRef.current = anterior; setAtiva(anterior);
      redesenhar(tRef.current, ocultosRef.current);
      setEncaixando(null);
    }
    setMsg(`Encaixe pelas ruas: ${feitas} peça(s) ajustada(s)` + (iguais ? `, ${iguais} já estava(m) no lugar` : "") +
      (falhas ? `, ${falhas} sem ruas suficientes em volta (ajuste à mão)` : "") + ". Confira sobre o satélite; Ctrl+Z desfaz uma peça por vez.");
  }

  function sugerirPontos() {
    const map = mapRef.current;
    if (!map || !map.areTilesLoaded() || !map.getLayer("planta-parte")) {
      setMsg("Aguarde o carregamento do satélite e enquadre as quadras."); return;
    }
    const canvas = map.getCanvas(), escala = Math.min(1, 720 / Math.max(canvas.clientWidth, canvas.clientHeight));
    const imagem = document.createElement("canvas");
    imagem.width = Math.round(canvas.clientWidth * escala); imagem.height = Math.round(canvas.clientHeight * escala);
    const contexto = imagem.getContext("2d", { willReadFrequently:true });
    if (!contexto) { setMsg("O navegador não disponibilizou a leitura da imagem."); return; }
    const vertices: [number, number][] = [];
    const coletar = (linha: GeoJSON.Position[]) => {
      for (let i=0; i<linha.length; i++) {
        const [x, y] = linha[i];
        if (i > 0 && i+1 < linha.length) {
          const a=linha[i-1], b=linha[i+1], ax=x-a[0], ay=y-a[1], bx=b[0]-x, by=b[1]-y;
          if (Math.abs(ax*by-ay*bx) < .35*Math.hypot(ax,ay)*Math.hypot(bx,by)) continue;
        }
        const tela = map.project([x,y]);
        vertices.push([tela.x * escala, tela.y * escala]);
      }
    };
    for (const f of map.queryRenderedFeatures({layers:[ativaRef.current ? "planta-parte" : "planta"]})) {
      if (f.geometry.type === "LineString") coletar(f.geometry.coordinates);
      if (f.geometry.type === "MultiLineString" || f.geometry.type === "Polygon") f.geometry.coordinates.forEach(coletar);
    }
    if (!vertices.length) { setMsg("Enquadre os cantos das quadras da peça escolhida."); return; }
    const vetores = (map.getStyle().layers ?? []).filter(l => l.type !== "background" && l.type !== "raster" &&
      map.getLayoutProperty(l.id,"visibility") !== "none");
    const alvo = ativaRef.current;
    setBuscandoPontos(true);
    for (const camada of vetores) map.setLayoutProperty(camada.id,"visibility","none");
    map.once("render", () => {
      if (mapRef.current !== map) return;
      try {
        contexto.drawImage(canvas,0,0,imagem.width,imagem.height);
        const candidatos = sugerirParesVisuais(contexto.getImageData(0,0,imagem.width,imagem.height),vertices);
        if (ativaRef.current !== alvo || modoRef.current !== "pontos") return;
        const coord = (p:[number,number]): [number,number] => {
          const { lng, lat }=map.unproject([p[0]/escala,p[1]/escala]); return [lng,lat];
        };
        const novos = candidatos.map(p => ({ planta:coord(p.planta), satelite:coord(p.satelite) }));
        if (!novos.length) { setMsg("Sem cruzamentos compatíveis nesta vista. Aproxime uma quadra ou marque os pares manualmente."); return; }
        setPares(novos); desenharPares(novos,null); setResiduo(null);
        setMsg("Confira cada par sobre o satélite. Remova coincidências incorretas antes de aplicar o ajuste.");
      } catch { setMsg("A imagem desta vista não pôde ser analisada. Os pontos podem ser marcados manualmente."); }
      finally {
        for (const camada of vetores) if (map.getLayer(camada.id)) map.setLayoutProperty(camada.id,"visibility","visible");
        setBuscandoPontos(false);
      }
    });
    map.triggerRepaint();
  }

  /** Separa as quadras inteiras da vista. Devolve quantas separou (−1 = parou com aviso). */
  function separarQuadras(paraEncaixar = false): number {
    const bruto = brutoRef.current, mapa = mapRef.current;
    if (!bruto || !mapa) return 0;
    const vista = mapa.getBounds(), global = afim(centroRef.current, tRef.current);
    const candidatos = detectarBlocosCad(bruto, ocultos, excluidas, p => vista.contains(aplicarMatrizPonto(global, p)));
    const novas: AjusteLocal[] = [];
    const atuais = ajustesRef.current;
    for (const c of candidatos) {
      if (c.area.length > 300 || [...atuais, ...novas].some(a => partesSobrepostas(a, c))) continue;
      if (atuais.length + novas.length >= 100) {
        setMsg("A planta comporta 100 partes. Aproxime o mapa para separar apenas as quadras do trecho desejado."); return -1;
      }
      novas.push({ id: crypto.randomUUID(), nomeCad: c.nomeCad,
        nome: `${c.nomeCad} · ${atuais.length + novas.length + 1}`.slice(0, 60), area: c.area, t: { ...TRANSFORM_ZERO } });
    }
    if (!novas.length) {
      if (!paraEncaixar) setMsg("Nenhuma quadra inteira disponível nesta vista. Enquadre as quadras ou delimite uma peça pelo perímetro.");
      return 0;
    }
    definir(tRef.current, [...atuais, ...novas]);
    if (paraEncaixar) return novas.length;
    selecionarParte(novas[0].id); setPainelAberto(true); setAba("posicao"); setModo("mover");
    setMsg(`${novas.length} quadra(s) separada(s). Selecione uma peça para ajustar sua posição.`);
    return novas.length;
  }

  /**
   * Áudio do Carlos (26/11/2026): "a IA enquadrar as linhas sozinha", quadra a
   * quadra, aumentando ou diminuindo sem mudar o desenho. Um clique separa as
   * quadras inteiras da vista e encaixa cada uma nas ruas (deslocamento e
   * tamanho; as peças grandes também giram).
   */
  async function encaixarQuadraAQuadra() {
    if (encaixando) return;
    if (separarQuadras(true) < 0) return;
    await encaixarPecasDaVista();
  }

  /**
   * Põe na planta as peças do quebra-cabeça (bairros do DXF ou partes da
   * divisão). O que já é de outra peça continua nela; nada é salvo sozinho.
   */
  function adicionarPecas(pecas: PecaGerada[], origem: string) {
    const { novas, puladas } = pecasParaAjustes(pecas, ajustesRef.current);
    if (!novas.length) {
      setMsg(puladas.length ? `Nenhuma peça nova: ${puladas.length} ficaria(m) inteira(s) dentro de peças que já existem, ou passaria(m) do limite de 100 peças.` : "Nenhuma peça encontrada.");
      return;
    }
    definir(tRef.current, [...ajustesRef.current, ...novas]);
    setErro(null); setModo("mover"); setQuebraAberto(true);
    selecionarParte(null);
    setMsg(`${origem}: ${novas.length} peça(s) no quebra-cabeça` +
      (puladas.length ? ` (${puladas.length} não coube(ram): ${puladas.slice(0, 4).join(", ")}${puladas.length > 4 ? "…" : ""})` : "") +
      ". Clique numa peça da lista para ir até ela e montar. Salve quando quiser; Ctrl+Z desfaz.");
  }

  /** Áudio do Carlos (30/11/2026, 19h16): "desmontar em quebra-cabeça por bairro", do jeito que o arquivo traz. */
  async function separarPorBairro(arquivo: File | undefined) {
    if (!arquivo || quebraOcupado) return;
    if (!/\.dxf$/i.test(arquivo.name)) { setMsg("Escolha o arquivo .dxf desta planta (no CAD: Salvar como → DXF)."); return; }
    setQuebraOcupado("Enviando o DXF… 0%");
    const r = await enviarArquivo<{ pecas: PecaGerada[]; linhasSoltas: number }>(
      `/api/admin/cartografia/${camada.id}/bairros`, arquivo, {},
      (pct) => setQuebraOcupado(pct < 100 ? `Enviando o DXF… ${pct}%` : "Separando os bairros do desenho…"));
    setQuebraOcupado(null);
    if (!r.ok) { setErro(r.erro); return; }
    adicionarPecas(r.dados.pecas, "Separado por bairro");
    if (r.dados.linhasSoltas > 0) setMsg(m => `${m} As ${fmt(r.dados.linhasSoltas)} linhas fora dos bairros (centro antigo, por exemplo) seguem com a planta inteira; use “Dividir em partes” para elas.`);
  }

  /**
   * Áudio do Carlos (30/11/2026, 20h03): cidade quase toda centro, "desmembre
   * em 20 partes" sem cortar quadra. Só entram as linhas que ainda não são de
   * nenhuma peça e que estão à vista (camadas ligadas, não apagadas).
   */
  function dividirPlanta(n: number) {
    const bruto = brutoRef.current;
    if (!bruto || quebraOcupado) return;
    const membros = membrosRef.current.m;
    const ruas = /arruamento|eixo|meio fio|logradouro|via publica|cota|texto|paisag|veget|curva|selo|folha|prancha/;
    const linhas: [number, number][][] = [];
    bruto.features.forEach((f, i) => {
      const nome = String(f.properties?.layer ?? "");
      if (ocultosRef.current.has(nome) || ruas.test(normalizarCad(nome))) return;
      const g = f.geometry;
      const ls = g?.type === "MultiLineString" ? g.coordinates : g?.type === "LineString" ? [g.coordinates] : [];
      ls.forEach((l, j) => {
        const chave = g?.type === "MultiLineString" ? `${i}:${j}` : String(i);
        if (excluidasRef.current.has(chave) || (membros[i]?.[g?.type === "MultiLineString" ? j : 0] ?? -1) >= 0) return;
        linhas.push(l as [number, number][]);
      });
    });
    if (!linhas.length) { setMsg("Todas as linhas já estão em peças. Remova peças ou use a planta inteira."); return; }
    setQuebraOcupado(`Dividindo ${fmt(linhas.length)} linhas em ${n} partes…`);
    // deixa a tela mostrar o aviso antes da conta
    setTimeout(() => {
      try {
        const numero = ajustesRef.current.reduce((m, a) => Math.max(m, Number(a.nome.match(/^Parte (\d+)$/)?.[1] ?? 0)), 0);
        const pecas = dividirEmPartes(linhas, n, "Parte", ajustesRef.current.flatMap(aneisParte)).map((p, i) => ({ ...p, nome: `Parte ${numero + i + 1}` }));
        adicionarPecas(pecas, `Dividido em ${pecas.length} partes`);
      } finally { setQuebraOcupado(null); }
    }, 30);
  }

  function selecionarDescricao(sugeridas?: Set<string>) {
    const bruto = brutoRef.current, termos = termosDescricaoCad(descricao);
    if (!bruto) return;
    if (!termos.length) { limparSelecao(); setMsg("Indique a descrição da linha ou da camada."); return; }
    const selecao = new Set<string>();
    bruto.features.forEach((f, i) => {
      const p = f.properties ?? {}, layer = String(p.layer ?? "");
      if (ocultos.has(layer) || excluidas.has(String(i))) return;
      const texto = normalizarCad([layer, apelidos[layer], p.descricao, p.nome, p.name, p.text, p.texto, p.label].filter(Boolean).join(" "));
      if (sugeridas ? !sugeridas.has(layer) : !termos.every(termo => texto.includes(termo))) return;
      if (f.geometry.type === "MultiLineString") f.geometry.coordinates.forEach((_, j) => {
        const k = `${i}:${j}`; if (!excluidas.has(k)) selecao.add(k);
      });
      else if (["Polygon", "MultiPolygon", "LineString"].includes(f.geometry.type)) selecao.add(String(i));
    });
    caixasSelecaoRef.current = []; setCaixasSelecao([]);
    selecaoRef.current = selecao; setSelecao(selecao); desenharSelecao(selecao); setModo("selecao");
    setMsg(`${fmt(selecao.size)} linha(s) encontrada(s) em toda a planta. Confira a seleção destacada antes de apagar.`);
  }

  /**
   * "Limpar com a Ari" (vídeo do Carlos, 26/11/2026): esconde as camadas que
   * não são cadastro (pelo nome, e pela Ari quando ela responde) e seleciona as
   * linhas soltas no vazio para o operador conferir e apagar. Nada é apagado
   * sozinho: camada oculta volta com um clique e a seleção só some com
   * "Apagar selecionadas".
   */
  async function limparComAri() {
    const visiveis = layersCad.filter(l => !ocultos.has(l.nome)).sort((a, b) => b.linhas - a.linhas);
    const esconder = new Set(camadasNaoCadastro(visiveis.map(l => l.nome)));
    let avisoAri = "";
    setConsultandoAri(true);
    const r = await enviarJson<{ camadas: string[] }>("/api/admin/cartografia/sugerir-camadas", "POST", {
      pedido: "Camadas que NÃO são quadra nem lote e podem ser escondidas: vegetação, paisagismo, árvores, textos, números, cotas, dimensões, hachuras, grid, carimbo, legenda, mobiliário, piso, defpoints, curvas de nível, raio ou círculo de referência, e as linhas paralelas do arruamento (guia, meio-fio, calçada, sarjeta, eixo, canteiro, ciclovia). NUNCA indique camadas de quadra, lote, divisa, perímetro de loteamento ou a camada 0.",
      camadas: visiveis.slice(0, 160).map(l => l.nome),
    });
    setConsultandoAri(false);
    if (r.ok) for (const nome of r.dados.camadas ?? []) { if (nome !== "0" && visiveis.some(l => l.nome === nome)) esconder.add(nome); }
    else avisoAri = " (a Ari não respondeu; usei só os nomes das camadas)";
    const novosOcultos = new Set([...ocultos, ...esconder]);
    if (esconder.size) { setOcultos(novosOcultos); redesenhar(t, novosOcultos); }

    const bruto = brutoRef.current, linhas: LinhaChave[] = [];
    bruto?.features.forEach((f, i) => {
      const layer = String(f.properties?.layer ?? "");
      if (novosOcultos.has(layer) || excluidas.has(String(i))) return;
      const g = f.geometry;
      if (g.type === "MultiLineString") g.coordinates.forEach((c, j) => { if (!excluidas.has(`${i}:${j}`)) linhas.push({ chave: `${i}:${j}`, coords: c }); });
      else if (g.type === "LineString") linhas.push({ chave: String(i), coords: g.coordinates });
      else if (g.type === "Polygon") linhas.push({ chave: String(i), coords: g.coordinates[0] ?? [] });
    });
    const soltas = new Set(linhasSoltas(linhas));
    const nomes = [...esconder].slice(0, 6).join(", ") + (esconder.size > 6 ? "…" : "");
    const parte1 = esconder.size ? `Escondi ${fmt(esconder.size)} camada(s) que não são cadastro (${nomes})${avisoAri}.` : `Nenhuma camada a esconder${avisoAri}.`;
    if (soltas.size) {
      caixasSelecaoRef.current = []; setCaixasSelecao([]);
      selecaoRef.current = soltas; setSelecao(soltas); desenharSelecao(soltas); setModo("selecao");
      setMsg(`${parte1} Destaquei ${fmt(soltas.size)} linha(s) soltas no vazio: confira e clique "Apagar selecionadas".`);
    } else setMsg(`${parte1} Não achei linhas soltas no vazio.`);
  }

  async function sugerirComAri() {
    if (!descricao.trim()) return limparComAri();
    const camadas = layersCad.filter(l => !ocultos.has(l.nome))
      .sort((a, b) => b.linhas - a.linhas).slice(0, 160).map(l => l.nome);
    setConsultandoAri(true);
    const r = await enviarJson<{ camadas: string[] }>("/api/admin/cartografia/sugerir-camadas", "POST", { pedido: descricao, camadas });
    setConsultandoAri(false);
    if (!r.ok) { setMsg(`Ari indisponível. ${r.erro.mensagem} A seleção por descrição continua disponível.`); return; }
    const nomes = new Set((r.dados.camadas ?? []).filter(nome => camadas.includes(nome)));
    selecionarDescricao(nomes);
  }

  function aplicarDatum(chave: string) {
    const d = DESLOCAMENTO_DATUM[chave];
    if (!d) return;
    aplicar({ ...t, offsetLesteM: d.leste, offsetNorteM: d.norte });
  }

  /**
   * O aviso de sucesso repete o que o BANCO respondeu, não o que a tela tem.
   * É de propósito: a queixa era "calibro e não salva", e uma mensagem genérica
   * não distingue gravou de não gravou. Aqui, se o número ecoado bate com o
   * painel, gravou; se não bate, o operador vê na hora.
   */
  async function salvar(auto = false) {
    setSalvando(true); if (!auto) setMsg(""); setErro(null);
    const r = await enviarJson<{
      aplicado?: Record<string, number | string[]>;
      publico?: { bytes: number; linhas: number; linhas_total: number } | null;
      aviso_publico?: string | null;
      lotes_movidos?: number | null;
      aviso_lotes?: string | null;
    }>(
      `/api/admin/cartografia/${camada.id}`, "PATCH", {
        offset_leste_m: Math.round(t.offsetLesteM * 100) / 100,
        offset_norte_m: Math.round(t.offsetNorteM * 100) / 100,
        rotacao_graus: Math.round(t.rotacaoGraus * 1e4) / 1e4,
        escala: Math.round(t.escala * 1e6) / 1e6,
        opacidade,
        layers_ocultos: [...ocultos],
        apelidos_cad: apelidos,
        ...(!ativa ? { pontos_controle: pares } : {}),
        ajustes_locais: ajustes,
        ajustes_base: JSON.parse(salvo.ajustes),
        transform_base: { offset_leste_m: Number(salvo.t.offsetLesteM.toFixed(2)), offset_norte_m: Number(salvo.t.offsetNorteM.toFixed(2)),
          rotacao_graus: Number(salvo.t.rotacaoGraus.toFixed(4)), escala: Number(salvo.t.escala.toFixed(6)) },
        linhas_excluidas: [...excluidas],
        espessura_linha: espessura,
        edicoes_geometria: edicoes,
      });
    setSalvando(false);
    if (!r.ok) {
      setErro(r.erro);
      // erro no automático desliga o automático: repetir o mesmo pedido a cada 12 s não resolve
      if (auto) { mudarAutoSalvar(false); setMsg("O salvamento automático falhou e foi desligado. Veja o erro abaixo."); }
      return;
    }

    // o que acabou de ser gravado passa a ser a referência de "sem pendência"
    // as partes voltam arredondadas do servidor (cm e 1e-4°): a tela passa a
    // usar o que foi gravado, senão acusaria pendência logo depois de salvar
    const gravadas = (r.dados.aplicado as { ajustes_locais?: AjusteLocal[] } | undefined)?.ajustes_locais;
    if (gravadas && ajustesRef.current === ajustes) { ajustesRef.current = gravadas; setAjustes(gravadas); }
    setSalvo({
      t, ocultos: [...ocultos].sort(), opacidade, ajustes: JSON.stringify(gravadas ?? ajustes),
      apelidos: JSON.stringify(apelidos),
      excluidas: [...excluidas].sort().join(","), espessura, edicoes: JSON.stringify(edicoes),
    });

    const g = r.dados.aplicado ?? {};
    if (auto) {
      const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      setMsg(`Salvo automaticamente às ${hora}. Já vale no mapa público.` +
        (r.dados.aviso_publico ? ` Atenção: o arquivo filtrado não foi gerado (${r.dados.aviso_publico}).` : "") +
        (r.dados.aviso_lotes ? ` Atenção: ${r.dados.aviso_lotes}.` : ""));
      return;
    }
    const n = (v: unknown, casas: number) => (typeof v === "number" ? v.toFixed(casas) : "—");
    setMsg(
      `Gravado: leste ${n(g.offset_leste_m, 1)} m · norte ${n(g.offset_norte_m, 1)} m · ` +
      `giro ${n(g.rotacao_graus, 3)}° · escala ${typeof g.escala === "number" ? (g.escala * 100).toFixed(2) + "%" : "—"} · ` +
      `${ocultos.size} camada${ocultos.size === 1 ? "" : "s"} do CAD oculta${ocultos.size === 1 ? "" : "s"}. Já vale no mapa público.` +
      (r.dados.publico?.bytes
        ? ` O mapa público passa a baixar ${(r.dados.publico.bytes / 1048576).toFixed(1)} MB ` +
          `(${r.dados.publico.linhas.toLocaleString("pt-BR")} de ${r.dados.publico.linhas_total.toLocaleString("pt-BR")} linhas).`
        : "") +
      (r.dados.aviso_publico ? ` Atenção: o arquivo filtrado não foi gerado (${r.dados.aviso_publico}); o mapa filtra no navegador.` : "") +
      (ajustes.length ? ` ${ajustes.length} parte${ajustes.length === 1 ? "" : "s"} com ajuste próprio.` : "") +
      (excluidas.size ? ` ${fmt(excluidas.size)} linha${excluidas.size === 1 ? "" : "s"} apagada${excluidas.size === 1 ? "" : "s"}.` : "") +
      (espessura !== 1 ? ` Espessura das linhas ${espessura.toFixed(2).replace(".", ",")}×.` : "") +
      (edicoes.length ? ` ${edicoes.length} linha${edicoes.length === 1 ? "" : "s"} reajustada${edicoes.length === 1 ? "" : "s"} e publicada${edicoes.length === 1 ? "" : "s"}.` : "") +
      (r.dados.lotes_movidos ? ` ${fmt(r.dados.lotes_movidos)} lotes clicáveis acompanharam as partes.` : "") +
      (r.dados.aviso_lotes ? ` Atenção: ${r.dados.aviso_lotes}.` : "")
    );
  }

  /**
   * "Já salvei isso?" — a tela não respondia, e a queixa de que a calibração
   * não salvava vinha em parte daí. `salvo` guarda o último estado GRAVADO (o
   * que veio do banco ao abrir, depois o que o PATCH confirmou), e a barra do
   * rodapé compara com o que está na tela.
   *
   * A tolerância de 1 cm em metros e de 1e-6 em escala existe porque o valor
   * volta arredondado do banco (`salvar` manda 2 casas em metros): comparar por
   * igualdade exata acusaria pendência logo depois de salvar com sucesso.
   */
  const [salvo, setSalvo] = useState<{ t: Transform; ocultos: string[]; opacidade: number; ajustes: string; excluidas: string; espessura: number; edicoes: string; apelidos: string }>({
    t: inicial,
    apelidos: JSON.stringify(camada.apelidos_cad ?? {}),
    excluidas: [...(camada.linhas_excluidas ?? [])].sort().join(","),
    espessura: camada.espessura ?? 1,
    ajustes: JSON.stringify(camada.ajustes ?? []),
    edicoes: JSON.stringify(camada.edicoes ?? []),
    ocultos: [...(camada.layers_ocultos ?? [])].sort(),
    opacidade: camada.opacidade ?? 0.85,
  });

  const haMudancaNaoSalva = useMemo(() => {
    if (!ehIgualAoSalvo(salvo.t, t)) return true;
    if (Math.abs(salvo.opacidade - opacidade) > 1e-6) return true;
    if (salvo.ajustes !== JSON.stringify(ajustes)) return true;
    if (salvo.excluidas !== [...excluidas].sort().join(",")) return true;
    if (Math.abs(salvo.espessura - espessura) > 1e-6) return true;
    if (salvo.edicoes !== JSON.stringify(edicoes)) return true;
    if (salvo.apelidos !== JSON.stringify(apelidos)) return true;
    const atuais = [...ocultos].sort();
    return atuais.length !== salvo.ocultos.length || atuais.some((n, i) => n !== salvo.ocultos[i]);
  }, [salvo, t, ocultos, opacidade, ajustes, excluidas, espessura, edicoes, apelidos]);

  /**
   * Fechar com calibração pendente perdia o trabalho sem aviso (X, clique fora
   * ou Esc). Agora a barra de edição pergunta antes; sem pendência, fecha direto.
   */
  const [pedirConfirmacao, setPedirConfirmacao] = useState(false);

  /**
   * Salvamento automático (áudio do Carlos, 10/11/2026: "alterou, salvou (...)
   * um deslize e a gente perde todo o trabalho"). Salva sozinho alguns segundos
   * depois da ÚLTIMA alteração — cada salvamento regrava o arquivo do mapa
   * público, então salvar a cada clique pesaria. Não salva no meio de um
   * desenho de área nem com a pergunta de sair aberta.
   */
  const salvarRef = useRef(salvar); salvarRef.current = salvar;
  useEffect(() => {
    if (!autoSalvar || !haMudancaNaoSalva || salvando || carregando || modo === "parte" || pedirConfirmacao) return;
    const id = window.setTimeout(() => { void salvarRef.current(true); }, ESPERA_AUTOSALVAR_MS);
    return () => window.clearTimeout(id);
  }, [autoSalvar, haMudancaNaoSalva, salvando, carregando, modo, pedirConfirmacao, t, ajustes, excluidas, edicoes, ocultos, opacidade, espessura]);
  numerarQuadraRef.current = async (lng, lat) => {
    const quadra = numeroQuadraRef.current.trim();
    if (!quadra) { setMsg("Digite o número da quadra antes de clicar nela."); return; }
    setMsg(`Numerando a quadra ${quadra}…`);
    const r = await enviarJson<{ quadra: string; lotes: number }>(`/api/admin/cartografia/${camada.id}/quadra`, "POST", { lng, lat, quadra });
    if (!r.ok) { setErro(r.erro); setMsg(""); return; }
    setErro(null);
    setMsg(`Quadra ${r.dados.quadra}: ${fmt(r.dados.lotes)} lote(s) numerado(s). Troque o número e clique na próxima quadra; o mapa público mostra em seguida.`);
  };

  async function excluirLote() {
    if (!loteAlvo || excluindoLote) return;
    setExcluindoLote(true);
    const { id, versao, lng, lat } = loteAlvo;
    const r = await enviarJson(`/api/admin/cartografia/${camada.id}/lote`, "POST", { confirmar: id, versao, lng, lat });
    setExcluindoLote(false);
    setLoteAlvo(null);
    if (!r.ok) { setErro(r.erro); return; }
    setErro(null); setMsg("Lote clicável excluído. As linhas do CAD foram preservadas."); setModo("navegar");
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getSource("planta")) return;
    if (!map.getSource("lote-alvo")) {
      map.addSource("lote-alvo", { type: "geojson", data: VAZIO });
      map.addLayer({ id: "lote-alvo", type: "fill", source: "lote-alvo", paint: { "fill-color": "#f97316", "fill-opacity": 0.55 } });
    }
    (map.getSource("lote-alvo") as GeoJSONSource).setData(modo === "lote" && loteAlvo ? loteAlvo.geometria : VAZIO);
  }, [modo, loteAlvo, carregando]);

  function fechar() {
    if (salvando) return;
    if (haMudancaNaoSalva) setPedirConfirmacao(true);
    else onFechar();
  }

  const btn = "grid w-11 h-11 place-items-center rounded-xl bg-superficie border border-linha-forte hover:bg-verde hover:border-verde hover:text-white transition-colors text-base font-semibold";
  const chip = (ativo: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold border transition-colors ${ativo ? "bg-verde text-white border-verde" : "border-linha-forte text-texto-2 hover:text-texto hover:bg-superficie-2"}`;
  const deslocamentoTotal = Math.hypot(t.offsetLesteM, t.offsetNorteM);

  return (
    /*
      TELA CHEIA (10/11/2026, pedido do Carlos: "deixar a tela de edição
      maior"). Antes era um modal de 1.152 px com o mapa em 50% da altura; agora
      ocupa a janela, o mapa fica com todo o espaço que sobra e o painel de
      baixo pode ser recolhido.
    */
    <div className="fixed inset-0 z-50 bg-black/70 flex items-stretch justify-center sm:p-2" onClick={fechar}>
      <div className="bg-superficie border border-linha sm:rounded-xl w-full h-full flex flex-col overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {!mapaGrande && <div className="shrink-0 px-5 py-2.5 border-b border-linha flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-texto-2">Calibrar sobre o satélite</p>
            <p className="lp-display text-lg leading-tight text-texto">{camada.nome}</p>
            <p className="mt-0.5 text-[13px] leading-snug text-texto-2">
              {modo === "mover" && !parteAtual && "Arraste a planta com o mouse até bater no satélite. Segure Shift enquanto arrasta para andar devagar; setas do teclado para o ajuste fino (Shift = 1 m). Ctrl+Z desfaz."}
              {modo === "mover" && parteAtual && `Movendo só “${parteAtual.nome}” (linhas em ciano). O resto da planta fica parado. Arraste, use as setas ou gire no painel abaixo. Para voltar a mover tudo, escolha “Planta inteira”.`}
              {modo === "parte" && novoPoligono && "Clique nos cantos do novo polígono. Enter fecha o contorno."}
              {modo === "parte" && laco && (desenho.length < 3
                ? "Marque pontos em volta do que quer selecionar — quadras, lotes, linhas — em qualquer formato."
                : "Feche no primeiro ponto, com duplo clique ou Enter: tudo o que ficou dentro entra na seleção. Esc desiste.")}
              {modo === "parte" && !novoPoligono && !laco && (desenho.length < 3
                ? "Clique em volta da quadra ou do trecho que quer mover separado — um clique por canto."
                : "Feche a área clicando no primeiro ponto, com duplo clique ou Enter. Esc desiste.")}
              {modo === "perimetro" && parteAtual && `Editando o contorno de “${parteAtual.nome}”. Arraste um ponto para movê-lo; arraste um ponto do meio de um lado para criar um vértice novo; botão direito num ponto o remove. Ctrl+Z desfaz.`}
              {modo === "objeto" && "Clique diretamente numa quadra, lote ou polilinha fechada. Ela vira uma peça independente e já fica pronta para arrastar."}
              {modo === "vertices" && !linhaSelecionada && "Clique na linha que quer reajustar."}
              {modo === "vertices" && linhaSelecionada && ferramentaLinha === "vertices" && "Arraste um ponto laranja para mover só aquele vértice, ou arraste a linha laranja para mover a linha inteira."}
              {modo === "vertices" && linhaSelecionada && ferramentaLinha === "dividir" && "Clique no ponto da linha laranja onde ela deve ser dividida em duas."}
              {modo === "vertices" && linhaSelecionada && ferramentaLinha === "trecho" && "Clique no trecho da linha laranja que deve sumir (entre dois vértices). O resto da linha fica."}
              {modo === "selecao" && "Arraste um retângulo em volta das linhas, como num recorte de tela. Shift + arrastar soma outra área. Depois apague ou mova todas juntas."}
              {modo === "quadra" && "Digite o número da quadra no campo da barra e clique dentro da quadra: todos os lotes dela, até a rua, recebem o número. Clicar de novo troca o número."}
              {modo === "navegar" && "Arraste para navegar no mapa. Volte para “mover planta” quando quiser ajustar."}
              {modo === "apagar" && "Clique em cima de uma linha para apagá-la do mapa (aproxime para acertar a linha certa). Ctrl+Z desfaz; nada muda no mapa público antes de salvar."}
              {modo === "pontos" && (pendente
                ? "Agora clique no MESMO ponto no satélite."
                : "Clique num ponto da planta (um cruzamento, um canto de quadra).")}
            </p>
          </div>
          <button onClick={fechar} aria-label="Fechar" className="grid w-9 h-9 place-items-center rounded-lg text-texto-2 hover:bg-superficie-2 hover:text-texto shrink-0"><X className="size-5" /></button>
        </div>}

        {/*
          BARRA DE EDIÇÃO — modo, desfazer e salvar no mesmo lugar.

          Antes, "Salvar calibração" e "Desfazer" ficavam no fim do modal.
          Medido em 17/09/2026 numa janela de 778 px: o modal pede 1.180 px de
          rolagem e o salvar caía em y=1135 — 357 px abaixo da dobra. Dava para
          calibrar a planta inteira sem nunca ver como gravar.

          Ficam aqui, colados nos botões de modo, porque é a mesma tarefa:
          escolher a ferramenta, mexer, desfazer se errou, gravar quando bateu.
          Desde a tela cheia (10/11/2026) nada rola: a barra fica sempre no alto.
        */}
        <div className="shrink-0 z-10 bg-superficie border-b border-linha px-5 py-2 space-y-2">
          {pedirConfirmacao && (
            <div role="alertdialog" aria-label="Sair sem salvar?"
              className="flex flex-wrap items-center gap-3 rounded-xl border border-ouro/50 bg-ouro/10 px-4 py-3 text-sm">
              <span className="font-semibold text-texto">Esta calibração tem alterações que ainda não foram salvas.</span>
              <span className="ml-auto flex flex-wrap gap-2">
                <button onClick={() => setPedirConfirmacao(false)} className="rounded-lg btn-contorno px-3 py-1.5 hover:bg-superficie-2">
                  Continuar editando
                </button>
                <button onClick={() => { setPedirConfirmacao(false); void salvar(); }} className="btn-ouro px-3 py-1.5">
                  Salvar agora
                </button>
                <button onClick={onFechar} className="rounded-lg px-3 py-1.5 font-semibold text-critico hover:bg-critico/10">
                  Sair sem salvar
                </button>
              </span>
            </div>
          )}
          <div className={`flex items-center gap-2 ${mapaGrande ? "flex-nowrap overflow-x-auto pb-1 [&>*]:shrink-0" : "flex-wrap"}`}>
            {mapaGrande && <span className="max-w-40 truncate text-sm font-semibold text-texto" title={camada.nome}>{camada.nome}</span>}
            <button className={chip(false)} onClick={() => mudarMapaGrande(!mapaGrande)}
              title={mapaGrande ? "Mostra o cabeçalho e as instruções" : "Esconde o cabeçalho e põe os botões numa linha só, para o mapa ocupar a tela"}>
              {mapaGrande ? <><Minimize2 className="size-4" /> Mostrar instruções</> : <><Maximize2 className="size-4" /> Mapa grande</>}</button>
            <button className={chip(quebraAberto)} onClick={() => setQuebraAberto(v => !v)}
              title="Desmonta a planta em peças (por bairro do DXF ou em N partes sem cortar quadra) e lista as peças para montar uma a uma">
              <Puzzle className="size-4" /> Quebra-cabeça{ajustes.length ? ` (${ajustes.filter(pecaMontada).length}/${ajustes.length})` : ""}</button>
            <button className={chip(modo === "mover")} onClick={() => setModo("mover")}><Move className="size-4" /> Mover planta</button>
            <button className={chip(modo === "objeto")} onClick={() => setModo("objeto")}
              title="Clique numa peça fechada para separá-la e mover só ela"><MousePointer2 className="size-4" /> Selecionar peça</button>
            <button className={chip(modo === "vertices")} onClick={() => setModo("vertices")}
              title="Selecione uma linha e arraste seus vértices"><Pencil className="size-4" /> Ajustar linha</button>
            <button className={chip(modo === "navegar")} onClick={() => setModo("navegar")}><Hand className="size-4" /> Navegar</button>
            <button className={chip(false)} disabled={carregando || !!encaixando} onClick={encaixarPelasRuasDaPlanta}
              title="Calcula sozinho o deslocamento, o giro e o tamanho que põem as ruas da planta em cima das ruas do mapa (OpenStreetMap). Vale para a peça selecionada ou, sem peça, para a planta inteira.">
              <Wand2 className="size-4" /> {encaixando ? "Encaixando…" : parteAtual ? "Encaixar peça pelas ruas" : "Encaixar planta pelas ruas"}</button>
            <button className={chip(false)} disabled={carregando || !!encaixando} onClick={encaixarQuadraAQuadra}
              title="Separa sozinho as quadras inteiras que aparecem na tela e encaixa cada uma nas ruas, ajustando posição e tamanho sem mudar o desenho. Aproxime o bairro antes; Ctrl+Z desfaz uma quadra por vez.">
              <Wand2 className="size-4" /> Encaixar quadra a quadra</button>
            <button className={chip(false)} disabled={carregando} onClick={() => separarQuadras()}>Separar quadras na vista</button>
            {ajustes.length > 0 && (
              <button className={chip(false)} disabled={carregando || !!encaixando} onClick={encaixarPecasDaVista}
                title="Encaixa pelas ruas, uma a uma, todas as peças separadas que aparecem na tela">
                <Wand2 className="size-4" /> Encaixar peças da vista</button>
            )}
            <button className={chip(modo === "pontos")} onClick={() => { setModo("pontos"); setAba("posicao"); setPainelAberto(true); }}
              title="Calibra a peça selecionada ou a planta inteira por pares de pontos"><Crosshair className="size-4" /> Pontos de controle</button>
            <button className={chip(modo === "selecao")} onClick={() => { if (modo === "parte") cancelarDesenho(); setMsg(""); setModo("selecao"); }}
              title="Arraste um retângulo para pegar várias linhas de uma vez — apagar ou mover juntas"><BoxSelect className="size-4" /> Selecionar área</button>
            <button className={chip(modo === "parte" && laco)} onClick={() => { setNovoPoligono(false); setLaco(true); desenhoRef.current = []; setDesenho([]); setModo("parte"); }}
              title="Marque pontos em volta das quadras, lotes ou linhas (formato regular ou irregular); feche no primeiro ponto para selecionar tudo o que ficou dentro"><PenLine className="size-4" /> Selecionar por pontos</button>
            <button className={chip(modo === "parte" && novoPoligono)} onClick={() => { setNovoPoligono(true); setLaco(false); desenhoRef.current = []; setDesenho([]); setModo("parte"); }}>
              <PenLine className="size-4" /> Desenhar polígono</button>
            <button className={chip(modo === "parte" && !novoPoligono && !laco)} onClick={() => { setNovoPoligono(false); setLaco(false); desenhoRef.current = []; setDesenho([]); setModo("parte"); }}
              title="Clique em volta de um lote, quadra ou bairro, com quantos pontos quiser (curvas também), para mover, girar e aumentar ou diminuir só aquele trecho"><PenLine className="size-4" /> Desenhar perímetro livre</button>
            <button className={chip(modo === "apagar")} onClick={() => { if (modo === "parte") cancelarDesenho(); setMsg(""); setModo("apagar"); }}
              title="Clique numa linha para apagá-la da planta (o arquivo original não muda)"><Eraser className="size-4" /> Apagar linhas</button>
            <button className={chip(modo === "lote")} disabled={carregando || salvando || haMudancaNaoSalva}
              onClick={() => { setLoteAlvo(null); setModo("lote"); setMsg("Clique dentro do lote para conferir a divisa antes de excluir."); }}>
              <Trash2 className="size-4" /> Excluir lote clicável
            </button>
            <button className={chip(modo === "quadra")} disabled={carregando || salvando || haMudancaNaoSalva}
              title={haMudancaNaoSalva ? "Salve a calibração antes: o número vai nos lotes da planta salva" : "Digite o número e clique dentro da quadra: todos os lotes dela recebem o número"}
              onClick={() => { setModo("quadra"); setMsg("Digite o número da quadra e clique dentro dela no mapa."); }}>
              <Hash className="size-4" /> Numerar quadra
            </button>
            {modo === "quadra" && (
              <label className="inline-flex items-center gap-2 text-sm">
                Quadra nº
                <input value={numeroQuadra} onChange={(e) => setNumeroQuadra(e.target.value.slice(0, 20))} autoFocus
                  placeholder="ex.: 5" className="campo w-24 py-1" aria-label="Número da quadra" />
              </label>
            )}
            {modo === "lote" && loteAlvo && (
              <div role="alert" className="flex items-center gap-2 text-sm">
                <span>Lote {loteAlvo.numero ?? "sem número"} · {fmt(loteAlvo.area)} m². Excluir o lote destacado?</span>
                <button disabled={excluindoLote} onClick={excluirLote} className="btn-contorno px-2 py-1">Confirmar exclusão</button>
                <button disabled={excluindoLote} onClick={() => { setLoteAlvo(null); setModo("navegar"); }}>Cancelar</button>
              </div>
            )}
            {excluidas.size > 0 && (
              <button onClick={restaurarApagadas}
                className="inline-flex items-center gap-1.5 rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2 transition"
                title="Volta todas as linhas apagadas">
                <RotateCcw className="size-4" /> Restaurar {fmt(excluidas.size)} apagada{excluidas.size === 1 ? "" : "s"}
              </button>
            )}

            <span className="w-px self-stretch bg-linha mx-1" aria-hidden />

            <button onClick={desfazer} disabled={!historico.length}
              className="inline-flex items-center gap-1.5 rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2 transition disabled:opacity-40"
              title="Volta o último movimento (Ctrl+Z)">
              <Undo2 className="size-4" /> Desfazer
            </button>
            <button onClick={() => (parteAtual ? aplicarParte(() => ({ ...TRANSFORM_ZERO })) : aplicar({ offsetLesteM: 0, offsetNorteM: 0, rotacaoGraus: 0, escala: 1 }))}
              disabled={ehIgualAoSalvo(TRANSFORM_ZERO, parteAtual?.t ?? t)}
              className="rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2 transition disabled:opacity-40"
              title="Zera deslocamento, giro e escala">
              Zerar posição
            </button>

            <label className="ml-auto inline-flex items-center gap-1.5 text-sm text-texto-2 cursor-pointer select-none"
              title="Salva sozinho alguns segundos depois da última alteração">
              <input type="checkbox" checked={autoSalvar} onChange={(e) => mudarAutoSalvar(e.target.checked)} />
              Salvar automaticamente
            </label>
            <button onClick={() => void salvar()} disabled={salvando || !haMudancaNaoSalva}
              className="btn-ouro inline-flex items-center gap-1.5 px-5 py-2 text-sm disabled:opacity-60">
              <Save className="size-4" />
              {salvando ? "Salvando…" : "Salvar calibração"}
            </button>
            {mapaGrande && <button onClick={fechar} aria-label="Fechar" className="grid w-9 h-9 place-items-center rounded-lg text-texto-2 hover:bg-superficie-2 hover:text-texto"><X className="size-5" /></button>}
          </div>

          {modo === "selecao" && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs font-semibold uppercase tracking-wider text-texto-2 mr-1">Seleção</span>
              <span className="text-texto tabular-nums">{selecao.size ? `${fmt(selecao.size)} linha${selecao.size === 1 ? "" : "s"}` : "nenhuma linha — arraste no mapa"}</span>
              <button onClick={apagarSelecionadas} disabled={!selecao.size}
                className="inline-flex items-center gap-1.5 rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2 text-critico disabled:opacity-40">
                <Eraser className="size-4" /> Apagar selecionadas
              </button>
              <button onClick={moverSelecionadasJuntas} disabled={!selecao.size}
                className="btn-verde inline-flex items-center gap-1.5 px-3 py-1.5 text-sm disabled:opacity-50">
                <Move className="size-4" /> Mover, girar ou redimensionar juntas
              </button>
              <button onClick={limparSelecao} disabled={!selecao.size}
                className="rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2 disabled:opacity-40">Limpar seleção</button>
            </div>
          )}

          {modo === "vertices" && (
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-xs font-semibold uppercase tracking-wider text-texto-2 mr-1">Na linha</span>
              <button className={chip(ferramentaLinha === "vertices")} onClick={() => setFerramentaLinha("vertices")}
                title="Arraste um vértice, ou a linha inteira"><Pencil className="size-4" /> Mover pontos</button>
              <button className={chip(ferramentaLinha === "dividir")} onClick={() => setFerramentaLinha("dividir")}
                title="Clique na linha para parti-la em duas"><Scissors className="size-4" /> Dividir</button>
              <button className={chip(ferramentaLinha === "trecho")} onClick={() => setFerramentaLinha("trecho")}
                title="Clique num trecho para apagar só ele"><Eraser className="size-4" /> Apagar trecho</button>
              {linhaSelecionada && (
                <button onClick={() => { linhaSelecionadaRef.current = null; setLinhaSelecionada(null); }}
                  className="rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2">Escolher outra linha</button>
              )}
            </div>
          )}

          {(ajustes.length > 0 || modo === "parte") && (
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-xs font-semibold uppercase tracking-wider text-texto-2 mr-1">Ajustar</span>
              <button className={chip(!ativa)} onClick={() => selecionarParte(null)}>Planta inteira</button>
              {ajustes.map((a) => (
                <button key={a.id} className={chip(ativa === a.id)} onClick={() => { selecionarParte(a.id); setModo("mover"); }}
                  title={`Mover só ${a.nome}`}>
                  <span className="size-2 rounded-full bg-[#D9BD6F]" aria-hidden /> {a.nome}
                </button>
              ))}
              {modo === "parte" && (
                <span className="inline-flex items-center gap-1.5 ml-1">
                  <button onClick={() => fecharAreaRef.current()} disabled={desenho.length < 3}
                    className="btn-verde px-3 py-1.5 text-sm disabled:opacity-50">{laco ? "Selecionar o que está dentro" : novoPoligono ? "Concluir polígono" : "Concluir área"} ({desenho.length} pontos)</button>
                  <button onClick={cancelarDesenho} className="rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2">Cancelar</button>
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            {encaixando && <span role="status" className="inline-flex items-center gap-1.5 font-semibold text-verde"><Wand2 className="size-4 animate-pulse" /> {encaixando}</span>}
            {/* a pendência vem antes do "salvo com sucesso": mexer na planta
                depois de salvar não pode continuar mostrando confirmação */}
            {haMudancaNaoSalva
              ? <span className="inline-flex items-center gap-1.5 font-semibold text-ouro"><span className="size-2 rounded-full bg-ouro" aria-hidden /> Alterações não salvas
                  {/* o retorno de cada ação aparece junto (o de um salvamento antigo, não) */}
                  {msg && !/^(Gravado|Salvo)/.test(msg) && <span className="font-normal text-texto-2"> · {msg}</span>}</span>
              : msg
                ? <span className="text-verde">{msg}</span>
                : <span className="text-texto-2">Nada para salvar — a planta está como está gravada.</span>}
            <span className="ml-auto text-texto-2 tabular-nums">
              {carregando ? "carregando a planta…" : `${fmt(Math.max(0, linhasVisiveis - excluidas.size))} de ${fmt(totalLinhas)} linhas no mapa`}
            </span>
          </div>
        </div>

        {erro && <div className="shrink-0 px-5 py-2"><AvisoErro erro={erro} aoFechar={() => setErro(null)} />
          {erro.codigo === "partes_sobrepostas" && parteConflito && <button className="btn-contorno rounded-lg px-3 py-2 text-sm" onClick={() => localizarParte(parteConflito)}>Localizar peça</button>}
        </div>}

        {/* o MapLibre põe "position: relative" no contêiner: a altura vem do flex, não de inset-0 */}
        <div className="relative flex-1 min-h-[260px] flex flex-col">
          <div ref={containerRef} className="flex-1 min-h-0 w-full" />
          {/* retângulo da seleção em caixa, desenhado por cima do mapa */}
          <div ref={caixaRef} aria-hidden className="pointer-events-none absolute hidden border-2 border-dashed border-[#FF8A3D] bg-[#FF8A3D]/10" />
          {/* Áudio do Carlos (18/11/2026, 9h26): o perímetro aceita quantos pontos
              quiser (curvas inclusive) e, depois de fechado, "um mais e menos" no
              próprio mapa para aumentar ou diminuir a peça até encaixar. */}
          {modo === "parte" && (
            <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-linha bg-superficie/95 px-3 py-2 text-sm shadow-lg">
              <span className="text-texto-2"><strong className="text-texto tabular-nums">{desenho.length}</strong> {desenho.length === 1 ? "ponto" : "pontos"} · sem limite, contorne as curvas com vários cliques</span>
              <button type="button" disabled={!desenho.length} className="rounded-lg btn-contorno px-2.5 py-1 text-xs disabled:opacity-50"
                onClick={() => { const v = desenhoRef.current.slice(0, -1); desenhoRef.current = v; setDesenho(v); }}>Desfazer ponto</button>
              <button type="button" disabled={desenho.length < 3} onClick={() => fecharAreaRef.current()}
                className="btn-verde px-3 py-1 text-xs disabled:opacity-50">Fechar a área</button>
            </div>
          )}
          {quebraAberto && modo !== "parte" && (
            <div role="dialog" aria-label="Quebra-cabeça da planta"
              className="absolute left-3 top-3 z-10 flex max-h-[calc(100%-1.5rem)] w-72 flex-col gap-2 rounded-xl border border-linha bg-superficie/95 p-3 text-sm shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <strong className="flex items-center gap-1.5"><Puzzle className="size-4" /> Quebra-cabeça</strong>
                <button type="button" aria-label="Fechar" onClick={() => setQuebraAberto(false)} className="rounded p-1 text-texto-2 hover:bg-superficie-2"><X className="size-4" /></button>
              </div>
              <label className={"btn-contorno cursor-pointer rounded-lg px-3 py-1.5 text-center " + (quebraOcupado ? "pointer-events-none opacity-50" : "")}
                title="Envie o mesmo DXF desta planta: cada bairro/loteamento que o arquivo traz em bloco vira uma peça">
                Separar por bairro (do DXF)
                <input type="file" accept=".dxf" className="sr-only" disabled={!!quebraOcupado}
                  onChange={(e) => { void separarPorBairro(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn-contorno flex-1 rounded-lg px-3 py-1.5" disabled={!!quebraOcupado || carregando}
                  onClick={() => dividirPlanta(nPartes)}
                  title="Reparte o que ainda não é peça em regiões vizinhas, cada quadra inteira numa região só">Dividir em</button>
                <input type="number" min={2} max={60} value={nPartes} aria-label="Número de partes"
                  onChange={(e) => setNPartes(Math.max(2, Math.min(60, Math.round(Number(e.target.value) || 2))))}
                  className="w-16 rounded-lg border border-linha-forte bg-superficie px-2 py-1.5 text-right tabular-nums" />
                <span className="text-texto-2">partes</span>
              </div>
              {quebraOcupado && <p role="status" className="text-xs text-texto-2">{quebraOcupado}</p>}
              {ajustes.length > 0 ? <>
                <p className="text-xs text-texto-2">
                  <span className="mr-2 inline-block size-2.5 rounded-sm align-middle" style={{ background: COR_ATIVA }} />em edição
                  <span className="mx-2 inline-block size-2.5 rounded-sm align-middle" style={{ background: COR_MONTADA }} />montada
                  <span className="mx-2 inline-block size-2.5 rounded-sm align-middle bg-[#D9BD6F]" />falta
                </p>
                <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
                  {ajustes.map((a) => {
                    const ativaAqui = !!parteAtual && mesmaPeca(a, parteAtual), feita = pecaMontada(a);
                    return <li key={a.id}>
                      <button type="button" onClick={() => localizarParte(a.id)}
                        className={"flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-superficie-2 " + (ativaAqui ? "bg-superficie-2 font-semibold" : "")}>
                        <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: ativaAqui ? COR_ATIVA : feita ? COR_MONTADA : "#D9BD6F" }} />
                        <span className="truncate">{a.nome}</span>
                      </button>
                    </li>;
                  })}
                </ul>
                <button type="button" className="btn-contorno rounded-lg px-3 py-1" onClick={() => {
                  selecionarParte(null);
                  const b = brutoRef.current, mapa = mapRef.current;
                  if (b && mapa) {
                    const g = afim(centroRef.current, tRef.current);
                    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
                    for (const f of b.features) if (f.geometry?.type === "MultiLineString") for (const l of f.geometry.coordinates) {
                      const [x, y] = aplicarMatrizPonto(g, l[0] as [number, number]);
                      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
                    }
                    if (x0 < x1) mapa.fitBounds([[x0, y0], [x1, y1]], { padding: 40 });
                  }
                }}>Ver a planta inteira</button>
              </> : <p className="text-xs text-texto-2">Ainda não há peças. Separe por bairro ou divida a planta; cada peça aparece aqui para você clicar e montar.</p>}
            </div>
          )}
          {modo === "mover" && (
            <div role="group" aria-label="Tamanho e giro" className="absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-xl border border-linha bg-superficie/95 px-2 py-1.5 text-sm shadow-lg">
              <span className="px-1 text-xs text-texto-2 max-w-28 truncate">{parteAtual ? parteAtual.nome : "Planta inteira"}</span>
              <button type="button" title="Diminuir 1% (tecla −; Shift = 0,1%)" aria-label="Diminuir"
                className="grid size-9 place-items-center rounded-lg btn-contorno text-lg font-bold" onClick={() => escalarPasso(-1)}>−</button>
              <span className="w-14 text-center tabular-nums text-xs font-semibold">{(((parteAtual ? parteAtual.t.escala : t.escala) || 1) * 100).toFixed(1)}%</span>
              <button type="button" title="Aumentar 1% (tecla +; Shift = 0,1%)" aria-label="Aumentar"
                className="grid size-9 place-items-center rounded-lg btn-contorno text-lg font-bold" onClick={() => escalarPasso(1)}>+</button>
              <span className="mx-1 h-6 w-px bg-linha" aria-hidden />
              <button type="button" title="Girar 1° para a esquerda (tecla [)" aria-label="Girar para a esquerda"
                className="grid size-9 place-items-center rounded-lg btn-contorno text-base" onClick={() => girarAtual(1)}>↺</button>
              <button type="button" title="Girar 1° para a direita (tecla ])" aria-label="Girar para a direita"
                className="grid size-9 place-items-center rounded-lg btn-contorno text-base" onClick={() => girarAtual(-1)}>↻</button>
            </div>
          )}
        </div>

        <div className={`shrink-0 border-t border-linha ${painelAberto ? (mapaGrande ? "max-h-[28vh] overflow-auto" : "max-h-[34vh] overflow-auto") : ""}`}>
          <div className={`flex items-center gap-1.5 px-5 ${painelAberto ? "pt-3" : mapaGrande ? "py-1" : "py-2"}`}>
            <button className={chip(painelAberto && aba === "posicao")} onClick={() => { setAba("posicao"); setPainelAberto(true); }}>Posição</button>
            <button className={chip(painelAberto && aba === "camadas")} onClick={() => { setAba("camadas"); setPainelAberto(true); }}>
              Camadas do CAD {ocultos.size > 0 && `(${ocultos.size} ocultas)`}
            </button>
            <button onClick={() => setPainelAberto((v) => !v)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-texto-2 hover:bg-superficie-2 hover:text-texto"
              title={painelAberto ? "Recolher o painel e aumentar o mapa" : "Mostrar o painel de ajuste"}>
              {painelAberto ? <><ChevronDown className="size-4" /> Mais mapa</> : <><ChevronUp className="size-4" /> Mostrar painel</>}
            </button>
          </div>

          {painelAberto && aba === "posicao" && (
            <div className="p-6 flex flex-wrap items-start gap-8">
              <div className="grid grid-cols-3 gap-1.5 w-fit">
                <span />
                <button className={btn} onClick={() => mover(0, passo)} title="Norte" aria-label="Norte"><ArrowUp className="size-5" /></button>
                <span />
                <button className={btn} onClick={() => mover(-passo, 0)} title="Oeste" aria-label="Oeste"><ArrowLeft className="size-5" /></button>
                <button className={btn + " text-xs"} title={parteAtual ? `Zerar ${parteAtual.nome}` : "Zerar tudo"}
                  onClick={() => (parteAtual ? aplicarParte(() => ({ ...TRANSFORM_ZERO })) : aplicar({ offsetLesteM: 0, offsetNorteM: 0, rotacaoGraus: 0, escala: 1 }))}>0</button>
                <button className={btn} onClick={() => mover(passo, 0)} title="Leste" aria-label="Leste"><ArrowRight className="size-5" /></button>
                <span />
                <button className={btn} onClick={() => mover(0, -passo)} title="Sul" aria-label="Sul"><ArrowDown className="size-5" /></button>
                <span />
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-texto-2">Passo do ajuste</p>
                  <div className="flex gap-1.5">
                    {[1, 5, 10, 50].map((p) => (
                      <button key={p} onClick={() => setPasso(p)} className={chip(passo === p)}>{p} m</button>
                    ))}
                  </div>
                </div>
                {!parteAtual && <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-texto-2">Ponto de partida por datum da planta</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(DESLOCAMENTO_DATUM).map(([k, d]) => (
                      <button key={k} onClick={() => aplicarDatum(k)}
                        className="rounded-lg btn-contorno px-3 py-1.5 text-xs hover:bg-superficie-2 transition">
                        {d.rotulo}
                      </button>
                    ))}
                  </div>
                </div>}
              </div>

              {parteAtual && (
                <div className="space-y-3 min-w-64 max-w-md">
                  <label className="block space-y-1">
                    <span className="text-sm text-texto-2">Nome da parte</span>
                    {parteAtual.nomeCad && <span className="block text-xs text-texto-2">Nome original no CAD · {parteAtual.nomeCad}</span>}
                    <input value={parteAtual.nome} maxLength={60} onChange={(e) => renomearParte(parteAtual.id, e.target.value)}
                      className="w-full rounded-lg border border-linha-forte bg-superficie px-3 py-1.5 text-sm" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-sm text-texto-2">Giro da parte: <strong className="text-texto">{parteAtual.t.rotacaoGraus.toFixed(2)}°</strong></span>
                    <input type="range" min={-360} max={360} step={0.01} value={parteAtual.t.rotacaoGraus} className="w-full"
                      onPointerDown={registrar}
                      onChange={(e) => aplicarParte((pt) => ({ ...pt, rotacaoGraus: Number(e.target.value) }), false)} />
                  </label>
                  <AnguloExato valor={parteAtual.t.rotacaoGraus} definir={rotacaoGraus => aplicarParte(pt=>({...pt,rotacaoGraus}))} />
                  <BotoesPasso passos={[-90, -15, -1, -0.1, 0.1, 1, 15, 90]} sufixo="°"
                    aoClicar={(d) => aplicarParte((pt) => ({ ...pt, rotacaoGraus: girarPasso(pt.rotacaoGraus, d) }))} />
                  <label className="block space-y-1">
                    <span className="text-sm text-texto-2">Tamanho da parte: <strong className="text-texto">{((parteAtual.t.escala || 1) * 100).toFixed(1)}%</strong></span>
                    <input type="range" min={0.5} max={2} step={0.001} value={parteAtual.t.escala || 1} className="w-full"
                      onPointerDown={registrar}
                      onChange={(e) => aplicarParte((pt) => ({ ...pt, escala: Number(e.target.value) }), false)} />
                    <span className="flex gap-1.5">
                      {[-10, -1, -0.1, 0.1, 1, 10].map((d) => (
                        <button key={d} type="button" className="rounded-md btn-contorno px-2 py-0.5 text-xs hover:bg-superficie-2"
                          onClick={() => aplicarParte((pt) => ({ ...pt, escala: Math.min(2, Math.max(0.5, Math.round(((pt.escala || 1) + d / 100) * 1e4) / 1e4)) }))}>
                          {d > 0 ? "+" : "−"}{Math.abs(d).toString().replace(".", ",")}%
                        </button>
                      ))}
                    </span>
                  </label>
                  <p className="text-xs text-texto-2 leading-relaxed">
                    {parteAtual.grupo ? "As peças giram e mudam de tamanho em torno do centro do conjunto. " : "A peça gira e muda de tamanho em torno do próprio centro. "}
                    Ao salvar, os lotes acompanham a escala e conservam a numeração.
                  </p>
                  <button type="button" className={"inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm " + (modo === "perimetro" ? "btn-ouro" : "btn-contorno")}
                    onClick={() => { setMsg(""); setModo(modo === "perimetro" ? "mover" : "perimetro"); }}
                    title="Arraste os pontos do contorno desta peça, crie pontos novos e tire pontos que sobram">
                    <Spline className="size-4" /> {modo === "perimetro" ? "Terminar edição do perímetro" : "Editar perímetro (arrastar pontos)"}
                  </button>
                  {ajustes.some(a => !mesmaPeca(a, parteAtual)) && <label className="block space-y-1 text-sm text-texto-2">
                    Reunir com outra peça
                    <select value="" className="w-full rounded-md border border-linha bg-superficie p-2 text-texto" onChange={e => {
                      const outra = ajustes.find(a => a.id === e.target.value);
                      if (outra) reunirSelecionadas([parteAtual, outra]);
                    }}>
                      <option value="">Escolher peça</option>
                      {ajustes.filter(a => !mesmaPeca(a, parteAtual)).map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}
                    </select>
                  </label>}
                  {parteAtual.grupo && <button type="button" className="btn-contorno rounded-lg px-3 py-2 text-sm" onClick={() => {
                    definir(tRef.current, separarPecas(ajustes, parteAtual));
                    setMsg("Peças separadas com os encaixes preservados.");
                  }}>Separar conjunto mantendo os encaixes</button>}
                  <button onClick={() => removerParte(parteAtual.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg btn-contorno px-3 py-1.5 text-sm hover:bg-superficie-2 text-alerta">
                    <Trash2 className="size-4" /> Remover esta parte
                  </button>
                </div>
              )}

              {!parteAtual && <div className="space-y-3 min-w-56">
                <label className="block space-y-1">
                  <span className="text-sm text-texto-2">Giro: <strong className="text-texto">{t.rotacaoGraus.toFixed(3)}°</strong></span>
                  <input type="range" min={-360} max={360} step={0.001} value={t.rotacaoGraus} className="w-full"
                    onPointerDown={registrar}
                    onChange={(e) => aplicar({ ...t, rotacaoGraus: Number(e.target.value) }, false)} />
                </label>
                <AnguloExato valor={t.rotacaoGraus} definir={rotacaoGraus => aplicar({...t,rotacaoGraus})} />
                <BotoesPasso passos={[-90, -15, -1, -0.1, 0.1, 1, 15, 90]} sufixo="°"
                  aoClicar={(d) => aplicar({ ...t, rotacaoGraus: girarPasso(t.rotacaoGraus, d) })} />
                <label className="block space-y-1">
                  <span className="text-sm text-texto-2">Escala: <strong className="text-texto">{(t.escala * 100).toFixed(2)}%</strong></span>
                  <input type="range" min={0.5} max={2} step={0.0001} value={t.escala} className="w-full"
                    onPointerDown={registrar}
                    onChange={(e) => aplicar({ ...t, escala: Number(e.target.value) }, false)} />
                  <BotoesPasso passos={[-10, -1, -0.1, 0.1, 1, 10]} sufixo="%"
                    aoClicar={(d) => aplicar({ ...t, escala: Math.min(2, Math.max(0.5, Math.round((t.escala + d / 100) * 1e5) / 1e5)) })} />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm text-texto-2">Opacidade da planta: <strong className="text-texto">{Math.round(opacidade * 100)}%</strong></span>
                  <input type="range" min={0.15} max={1} step={0.05} value={opacidade} className="w-full"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setOpacidade(v);
                      mapRef.current?.setPaintProperty("planta", "line-opacity", v);
                    }} />
                </label>
                <label className="block space-y-1">
                  <span className="text-sm text-texto-2">Espessura das linhas: <strong className="text-texto">{espessura.toFixed(2).replace(".", ",")}×</strong></span>
                  <input type="range" min={0.5} max={4} step={0.25} value={espessura} className="w-full"
                    onChange={(e) => mudarEspessura(Number(e.target.value))} />
                  <span className="block text-xs text-texto-2">Vale também no mapa público depois de salvar.</span>
                </label>
              </div>}

              <div className="text-sm tabular-nums space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-texto-2">
                  {parteAtual ? `Ajuste de ${parteAtual.nome}` : "Ajuste aplicado"}
                </p>
                <p className="lp-display text-lg text-texto">
                  {parteAtual
                    ? `leste ${parteAtual.t.offsetLesteM.toFixed(1)} m · norte ${parteAtual.t.offsetNorteM.toFixed(1)} m`
                    : `leste ${t.offsetLesteM.toFixed(1)} m · norte ${t.offsetNorteM.toFixed(1)} m`}
                </p>
                {parteAtual && <p className="text-xs text-texto-2">em relação à planta inteira, que segue em leste {t.offsetLesteM.toFixed(1)} m · norte {t.offsetNorteM.toFixed(1)} m</p>}
                <p className="text-xs text-texto-2">
                  deslocamento total {deslocamentoTotal.toFixed(1)} m
                  {deslocamentoTotal > 40 && deslocamentoTotal < 90 && " — na faixa típica de erro de datum"}
                </p>
                {pares.length > 0 && (
                  <p className="text-xs text-texto-2">
                    {pares.length} par(es) de controle
                    {residuo != null && <> · erro médio <strong className="text-texto">{residuo.toFixed(2)} m</strong></>}
                  </p>
                )}
                {/* Desfazer e Salvar ficam na barra fixa do rodapé — ver lá embaixo */}
                {(pares.length > 0 || pendente) && (
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => { setPares([]); setPendente(null); setResiduo(null); desenharPares([], null); }}
                      className="rounded-lg btn-contorno px-3 py-1.5 text-xs hover:bg-superficie-2 transition">
                      Limpar pontos
                    </button>
                  </div>
                )}
              </div>

              {modo === "pontos" && (
                <div className="w-full rounded-2xl border border-linha bg-superficie-2 p-5 text-sm space-y-3">
                  <p className="font-semibold text-texto">Pontos de controle · {parteAtual?.nome ?? "Planta inteira"}</p>
                  <ol className="list-decimal ml-5 text-texto-2 space-y-1 text-sm leading-relaxed">
                    <li>Clique num cruzamento bem visível <strong>na planta</strong> (linha amarela).</li>
                    <li>Clique no <strong>mesmo cruzamento no satélite</strong>. Isso fecha um par.</li>
                    <li>Repita num ponto distante — o segundo par é o que corrige giro e escala.</li>
                    <li>Clique em <strong>Aplicar pontos</strong>.</li>
                  </ol>
                  <button type="button" className="btn-contorno rounded-lg px-3 py-2 text-sm" disabled={buscandoPontos || !!pares.length || !!pendente}
                    onClick={sugerirPontos}>{buscandoPontos ? "Analisando imagem…" : "Sugerir pontos pelo satélite"}</button>
                  {!!pares.length && <div className="flex flex-wrap gap-2">{pares.map((_,i) => <button key={i} type="button" className="btn-contorno rounded-lg px-3 py-2 text-sm"
                    onClick={() => { const novos=pares.filter((_,j)=>j!==i); setPares(novos); desenharPares(novos,pendente); }}>
                    Remover par {i+1}
                  </button>)}</div>}
                  <button onClick={aplicarPontos} disabled={!pares.length}
                    className="btn-verde px-4 py-2 text-sm disabled:opacity-50">
                    Aplicar {pares.length || ""} {pares.length === 1 ? "par" : "pares"}
                  </button>
                </div>
              )}
            </div>
          )}

          {painelAberto && aba === "camadas" && (
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-sm">Descrição no CAD<input value={descricao} onChange={e => setDescricao(e.target.value)}
                  placeholder="Apagar linhas de área verde…" className="campo block" /></label>
                <button className="btn-contorno px-3 py-2 text-sm" disabled={!descricao.trim()} onClick={() => selecionarDescricao()}>Selecionar por descrição</button>
                <button className="btn-contorno px-3 py-2 text-sm" disabled={consultandoAri || !layersCad.length}
                  title={descricao.trim() ? "A Ari escolhe as camadas que batem com a descrição" : "Sem descrição, a Ari esconde o que não é cadastro e destaca as linhas soltas para você apagar"}
                  onClick={sugerirComAri}>{consultandoAri ? "Consultando Ari…" : descricao.trim() ? "Sugerir camadas com a Ari" : "Limpar com a Ari"}</button>
                {selecao.size > 0 && <button className="btn-contorno px-3 py-2 text-sm"
                  onClick={() => { if (confirm(`Apagar ${fmt(selecao.size)} linhas destacadas da planta?`)) apagarSelecionadas(); }}>Apagar {fmt(selecao.size)} linhas selecionadas</button>}
              </div>
              {layersCad.length === 0 ? (
                <p className="text-sm text-texto-2">
                  Esta planta foi publicada antes do diagnóstico por camada. Reenvie o DXF para poder
                  escolher o que vai ao mapa.
                </p>
              ) : (
                <>
                  <p className="text-sm text-texto-2">
                    Desmarque o que não é cadastro — vegetação, paisagismo, cotas. A planta fica limpa no mapa
                    e mais leve no celular, sem reenviar o arquivo.
                  </p>
                  <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3 max-h-64 overflow-auto pr-1">
                    {layersCad.map((l) => (
                      <div key={l.nome} className="min-w-0 space-y-1 rounded-lg px-2 py-1.5 text-sm">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={!ocultos.has(l.nome)} onChange={() => alternarLayer(l.nome)} />
                          <span className="flex-1 truncate" title={l.nome}>{l.nome}</span>
                          <span className="text-xs text-texto-2 tabular-nums">{fmt(l.linhas)}</span>
                        </label>
                        <input aria-label={`Nome de exibição de ${l.nome}`} placeholder="Nome de exibição" className="campo w-full"
                          value={Object.hasOwn(apelidos, l.nome) ? apelidos[l.nome] : ""} maxLength={100}
                          onChange={e => {
                            const nome = e.target.value;
                            setApelidos(anterior => {
                              const novos = { ...anterior };
                              if (nome.trim()) novos[l.nome] = nome; else delete novos[l.nome];
                              return novos;
                            });
                          }} />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button className="rounded-lg btn-contorno px-3 py-1.5 text-xs hover:bg-superficie-2"
                      onClick={() => { const v = new Set<string>(); setOcultos(v); redesenhar(t, v); }}>
                      Mostrar todas
                    </button>
                    <button className="rounded-lg btn-contorno px-3 py-1.5 text-xs hover:bg-superficie-2"
                      onClick={() => {
                        const v = new Set(layersCad.filter((l) => l.linhas < 200).map((l) => l.nome));
                        setOcultos(v); redesenhar(t, v);
                      }}>
                      Esconder as menores (menos de 200 linhas)
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
