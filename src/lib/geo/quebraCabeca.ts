/**
 * QUEBRA-CABEÇA DA PLANTA (áudios do Carlos, 30/11/2026).
 *
 * "Na hora que você joga o mapa em DXF, tem uma opção de eu desmontar ele em
 * quebra-cabeça por bairro, porque todo o arquivo já vem separado por bairro
 * (...) eu vou clicando e vou remontando parte por parte." E, para cidade
 * pequena que é quase toda centro: "desmembre essa cidade em 20 partes (...)
 * de uma forma que não corte uma quadra, um terreno".
 *
 * As duas coisas viram PEÇAS (AjusteLocal) da calibração. Uma peça é um
 * contorno no desenho cru: as linhas cujo centro cai dentro dele andam juntas.
 * O contorno sai de uma grade em metros:
 *
 *  1. cada célula fica com o grupo que tem mais traço nela;
 *  2. as células vazias perto de um grupo (rua, praça) vão para o grupo mais
 *     próximo, até `alcanceM`; assim a divisa entre dois bairros passa no meio
 *     da rua, e as peças não se sobrepõem;
 *  3. o miolo vazio cercado por um grupo só é dele;
 *  4. a borda de cada grupo vira anel(éis), simplificado(s) até 300 vértices.
 *
 * Na divisão em N partes, os grupos são as quadras: linhas que se tocam
 * (a menos de ~2,5 m) formam uma "ilha"; a rua separa as ilhas. As ilhas são
 * repartidas em N regiões compactas (k-médias pelo centro, pesado pelo tamanho)
 * e cada ilha vai inteira para uma região, então a divisa não corta quadra.
 */
import { recortarFora, aneisParte, partesSobrepostas, TRANSFORM_ZERO, type AjusteLocal } from "./deslocar";

type P = [number, number];
export type GrupoLinhas = { nome: string; linhas: P[][] };
export type PecaGerada = { nome: string; aneis: P[][]; linhas: number };

const M_POR_GRAU_LAT = 111_320;
const MAX_CELULAS = 1_500_000;
const MAX_VERTICES = 300;
const MAX_ANEIS = 100;
/** Na divisão em partes, linha maior que isto não é de quadra (Iturama: moldura e quadriculado de 2 a 10 km). */
const MAX_EXTENSAO_LINHA_M = 600;

/** Diagonal da caixa das linhas, em metros. */
export function extensaoM(l: P[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of l) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const { kx, ky } = plano((y0 + y1) / 2);
  return Math.hypot((x1 - x0) * kx, (y1 - y0) * ky);
}

/** Projeção local plana (metros) em torno de um ponto; suficiente para uma cidade. */
function plano(lat0: number) {
  const kx = M_POR_GRAU_LAT * Math.cos((lat0 * Math.PI) / 180), ky = M_POR_GRAU_LAT;
  return { kx, ky };
}

function limites(grupos: GrupoLinhas[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of grupos) for (const l of g.linhas) for (const [x, y] of l) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

/** Distância de um ponto a um segmento (para o Douglas-Peucker). */
function distSeg(p: P, a: P, b: P) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function douglas(pts: P[], tol: number): P[] {
  if (pts.length < 4) return pts;
  const manter = new Uint8Array(pts.length);
  manter[0] = manter[pts.length - 1] = 1;
  const pilha: [number, number][] = [[0, pts.length - 1]];
  while (pilha.length) {
    const [i, j] = pilha.pop()!;
    let k = -1, d = tol;
    for (let m = i + 1; m < j; m++) { const dm = distSeg(pts[m], pts[i], pts[j]); if (dm > d) { d = dm; k = m; } }
    if (k >= 0) { manter[k] = 1; pilha.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => manter[i]);
}

/** Anel fechado em células → anel aberto simplificado (≤ 300 vértices), em metros da grade. */
function simplificarAnel(anel: P[], tol0: number, maximo = MAX_VERTICES): P[] | null {
  let tol = tol0, r = douglas([...anel, anel[0]], tol).slice(0, -1);
  while (r.length > maximo && tol < tol0 * 64) { tol *= 1.6; r = douglas([...anel, anel[0]], tol).slice(0, -1); }
  return r.length >= 3 && r.length <= maximo ? r : null;
}

function areaAssinada(a: P[]) {
  let s = 0;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += (a[j][0] - a[i][0]) * (a[j][1] + a[i][1]);
  return s / 2;
}

/**
 * Rotula a grade e devolve os anéis de cada grupo (em graus). `alcanceM`: até
 * onde o vazio em volta (rua) ainda é do grupo vizinho.
 */
export function pecasPorGrupos(grupos: GrupoLinhas[], opcoes: { alcanceM?: number; celulaM?: number; bloqueios?: P[][] } = {}): PecaGerada[] {
  const usados = grupos.filter(g => g.linhas.some(l => l.length >= 2));
  if (!usados.length) return [];
  const b = limites(usados);
  const { kx, ky } = plano((b.y0 + b.y1) / 2);
  const larguraM = (b.x1 - b.x0) * kx, alturaM = (b.y1 - b.y0) * ky;
  const alcanceM = opcoes.alcanceM ?? 40;
  let c = opcoes.celulaM ?? 5;
  while (((larguraM + 2 * alcanceM) / c + 3) * ((alturaM + 2 * alcanceM) / c + 3) > MAX_CELULAS) c *= 1.25;
  const W = Math.ceil((larguraM + 2 * alcanceM) / c) + 3, H = Math.ceil((alturaM + 2 * alcanceM) / c) + 3;
  const ox = b.x0 - (alcanceM + c) / kx, oy = b.y0 - (alcanceM + c) / ky;
  const gx = (x: number) => (x - ox) * kx / c, gy = (y: number) => (y - oy) * ky / c;
  const N = W * H;

  // 0. área de peça que já existe fica bloqueada: a peça nova não entra nela
  const dono = new Int32Array(N).fill(-1);
  for (const anel of opcoes.bloqueios ?? []) {
    const g = anel.map(([x, y]) => [gx(x), gy(y)] as P);
    for (let y = 0; y < H; y++) {
      const cy = y + 0.5, xs: number[] = [];
      for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
        const [x1, y1] = g[i], [x2, y2] = g[j];
        if ((y1 > cy) !== (y2 > cy)) xs.push(x1 + ((cy - y1) * (x2 - x1)) / (y2 - y1));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(W - 1, Math.floor(xs[k + 1] - 0.5)); x++) dono[y * W + x] = -2;
      }
    }
  }

  // 1. célula → grupo com mais traço nela
  const melhor = new Uint16Array(N);
  const golpes = new Uint16Array(N);
  const linhasPorGrupo = new Array<number>(usados.length).fill(0);
  usados.forEach((g, gi) => {
    const tocadas: number[] = [];
    const marcar = (i: number) => { if (golpes[i] === 0) tocadas.push(i); if (golpes[i] < 65535) golpes[i]++; };
    for (const l of g.linhas) {
      if (l.length < 2) continue;
      linhasPorGrupo[gi]++;
      for (let k = 1; k < l.length; k++) {
        const ax = gx(l[k - 1][0]), ay = gy(l[k - 1][1]), bx = gx(l[k][0]), by = gy(l[k][1]);
        const passos = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
        for (let s = 0; s <= passos; s++) {
          const x = Math.floor(ax + ((bx - ax) * s) / passos), y = Math.floor(ay + ((by - ay) * s) / passos);
          if (x >= 0 && y >= 0 && x < W && y < H) marcar(y * W + x);
        }
      }
    }
    for (const i of tocadas) { if (dono[i] !== -2 && golpes[i] > melhor[i]) { melhor[i] = golpes[i]; dono[i] = gi; } golpes[i] = 0; }
  });

  // 2. vazio perto de um grupo (rua) vai para o grupo mais próximo, até o alcance
  const passos = Math.max(1, Math.round(alcanceM / c));
  let frente: number[] = [];
  for (let i = 0; i < N; i++) if (dono[i] >= 0) frente.push(i);
  const vizinhos = (i: number, f: (j: number) => void) => {
    const x = i % W, y = (i / W) | 0;
    if (x > 0) f(i - 1); if (x < W - 1) f(i + 1); if (y > 0) f(i - W); if (y < H - 1) f(i + W);
  };
  for (let s = 0; s < passos && frente.length; s++) {
    const prox: number[] = [];
    for (const i of frente) vizinhos(i, j => { if (dono[j] < 0) { dono[j] = dono[i]; prox.push(j); } });
    frente = prox;
  }

  // 3. miolo vazio cercado (praça, lago, área verde): fica com quem o cerca
  const fora = new Uint8Array(N);
  const fila: number[] = [];
  for (let x = 0; x < W; x++) for (const y of [0, H - 1]) { const i = y * W + x; if (dono[i] < 0 && !fora[i]) { fora[i] = 1; fila.push(i); } }
  for (let y = 0; y < H; y++) for (const x of [0, W - 1]) { const i = y * W + x; if (dono[i] < 0 && !fora[i]) { fora[i] = 1; fila.push(i); } }
  while (fila.length) { const i = fila.pop()!; vizinhos(i, j => { if (dono[j] < 0 && !fora[j]) { fora[j] = 1; fila.push(j); } }); }
  frente = [];
  for (let i = 0; i < N; i++) if (dono[i] >= 0) frente.push(i);
  while (frente.length) {
    const prox: number[] = [];
    for (const i of frente) vizinhos(i, j => { if (dono[j] < 0 && !fora[j]) { dono[j] = dono[i]; prox.push(j); } });
    frente = prox;
  }

  // 4. borda de cada grupo → anéis
  const paraGraus = ([x, y]: P): P => [ox + (x * c) / kx, oy + (y * c) / ky];
  const resultado: PecaGerada[] = [];
  usados.forEach((g, gi) => {
    // arestas da borda com o grupo à esquerda (anel externo anti-horário)
    const saida = new Map<number, number[]>(); // vértice → vértices de chegada
    const chave = (x: number, y: number) => y * (W + 1) + x;
    let arestas = 0;
    const add = (x0: number, y0: number, x1: number, y1: number) => {
      const k = chave(x0, y0), v = chave(x1, y1);
      const l = saida.get(k); if (l) l.push(v); else saida.set(k, [v]);
      arestas++;
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (dono[i] !== gi) continue;
      if (y === 0 || dono[i - W] !== gi) add(x, y, x + 1, y);
      if (x === W - 1 || dono[i + 1] !== gi) add(x + 1, y, x + 1, y + 1);
      if (y === H - 1 || dono[i + W] !== gi) add(x + 1, y + 1, x, y + 1);
      if (x === 0 || dono[i - 1] !== gi) add(x, y + 1, x, y);
    }
    if (!arestas) return;
    const aneis: P[][] = [];
    for (const [inicio] of saida) {
      while ((saida.get(inicio)?.length ?? 0) > 0) {
        const anel: P[] = [];
        let atual = inicio, dirAnterior = -1;
        for (let guarda = 0; guarda < arestas + 2; guarda++) {
          const lista = saida.get(atual);
          if (!lista?.length) break;
          // num vértice com duas saídas (células encostadas pela quina) vira à esquerda
          let escolha = 0;
          if (lista.length > 1 && dirAnterior >= 0) {
            let melhorGiro = Infinity;
            lista.forEach((v, n) => {
              const d = direcao(atual, v, W + 1);
              const giro = (d - dirAnterior + 4) % 4; // 1 = esquerda, 0 = reto, 3 = direita
              const ordem = giro === 1 ? 0 : giro === 0 ? 1 : 2;
              if (ordem < melhorGiro) { melhorGiro = ordem; escolha = n; }
            });
          }
          const prox = lista.splice(escolha, 1)[0];
          const d = direcao(atual, prox, W + 1);
          if (d !== dirAnterior) anel.push([atual % (W + 1), Math.floor(atual / (W + 1))]);
          dirAnterior = d;
          atual = prox;
          if (atual === inicio) break;
        }
        if (anel.length >= 3 && areaAssinada(anel) > 0) aneis.push(anel);
      }
    }
    const finais = aneis
      .filter(a => areaAssinada(a) >= 4) // descarta farelo de 1 a 3 células
      .sort((a, b) => areaAssinada(b) - areaAssinada(a))
      .slice(0, MAX_ANEIS)
      .map(a => simplificarAnel(a, 0.75, 200)) // folga para o recorte com as vizinhas
      .filter((a): a is P[] => !!a)
      .map(a => a.map(paraGraus));
    if (finais.length) resultado.push({ nome: g.nome, aneis: finais, linhas: linhasPorGrupo[gi] });
  });
  return resultado;
}

/** 0 = leste, 1 = norte, 2 = oeste, 3 = sul. */
function direcao(de: number, para: number, largura: number) {
  const dx = (para % largura) - (de % largura), dy = Math.floor(para / largura) - Math.floor(de / largura);
  return dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3;
}

/**
 * "Ilhas" de linhas que se tocam (a menos de `toqueM`): quadras com seus lotes.
 * Uma linha que liga tudo (eixo de rua, contorno do perímetro urbano) juntaria
 * a cidade numa ilha só; por isso as camadas de rua ficam de fora antes.
 */
export function ilhasDeLinhas(linhas: P[][], toqueM = 2.5): number[][] {
  if (!linhas.length) return [];
  const b = limites([{ nome: "", linhas }]);
  const { kx, ky } = plano((b.y0 + b.y1) / 2);
  const raiz = linhas.map((_, i) => i);
  const achar = (i: number) => { while (raiz[i] !== i) { raiz[i] = raiz[raiz[i]]; i = raiz[i]; } return i; };
  const celula = new Map<number, number>();
  const W = Math.ceil(((b.x1 - b.x0) * kx) / toqueM) + 2;
  linhas.forEach((l, i) => {
    for (let k = 0; k < l.length; k++) {
      const a = l[k], z = l[Math.min(k + 1, l.length - 1)];
      const ax = ((a[0] - b.x0) * kx) / toqueM, ay = ((a[1] - b.y0) * ky) / toqueM;
      const bx = ((z[0] - b.x0) * kx) / toqueM, by = ((z[1] - b.y0) * ky) / toqueM;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
      for (let s = 0; s <= n; s++) {
        const id = Math.floor(ay + ((by - ay) * s) / n) * W + Math.floor(ax + ((bx - ax) * s) / n);
        const outra = celula.get(id);
        if (outra === undefined) celula.set(id, i);
        else if (outra !== i) raiz[achar(i)] = achar(outra);
      }
    }
  });
  const grupos = new Map<number, number[]>();
  linhas.forEach((_, i) => { const r = achar(i); const g = grupos.get(r); if (g) g.push(i); else grupos.set(r, [i]); });
  return [...grupos.values()];
}

/**
 * Divide as linhas em `n` regiões sem cortar quadra: cada ilha (quadra) vai
 * inteira para a região do centro mais próximo (k-médias com peso).
 */
export function dividirEmPartes(linhas: P[][], n: number, nomeBase = "Parte", bloqueios: P[][] = []): PecaGerada[] {
  // Linha comprida (moldura, quadriculado, círculo de raio, divisa do
  // município) atravessa a cidade e juntaria tudo: fica com a planta inteira.
  const validas = linhas.filter(l => l.length >= 2 && extensaoM(l) <= MAX_EXTENSAO_LINHA_M);
  if (!validas.length || n < 1) return [];
  const centroLinha = (l: P[]) => { let sx = 0, sy = 0; for (const [x, y] of l) { sx += x; sy += y; } return { x: sx / l.length, y: sy / l.length }; };
  const { kx, ky } = plano(centroLinha(validas[0]).y);
  const d2 = (a: { x: number; y: number }, b: { x: number; y: number }) => ((a.x - b.x) * kx) ** 2 + ((a.y - b.y) * ky) ** 2;
  // Ilha grande demais (o desenho do centro costuma vir todo ligado pelas
  // linhas de rua) é repartida pelas próprias linhas; as demais vão inteiras.
  const meta = validas.length / n;
  const ilhas = ilhasDeLinhas(validas).flatMap(ids => {
    if (ids.length <= meta * 1.5) return [ids];
    const partes = Math.ceil(ids.length / meta);
    const pontos = ids.map(i => ({ ...centroLinha(validas[i]), peso: 1 }));
    const r = kmedias(pontos, partes, d2);
    const sub: number[][] = Array.from({ length: partes }, () => []);
    ids.forEach((id, j) => sub[r[j]].push(id));
    return sub.filter(s => s.length);
  });
  const centros = ilhas.map(ids => {
    let sx = 0, sy = 0, m = 0;
    for (const i of ids) for (const [x, y] of validas[i]) { sx += x; sy += y; m++; }
    return { x: sx / m, y: sy / m, peso: ids.length };
  });
  const k = Math.max(1, Math.min(n, centros.length));
  const { rotulo, medias } = kmediasComMedias(centros, k, d2);
  const grupos: GrupoLinhas[] = medias.map(() => ({ nome: "", linhas: [] }));
  ilhas.forEach((ids, i) => { for (const id of ids) grupos[rotulo[i]].linhas.push(validas[id]); });
  // nome pela posição: de noroeste para sudeste, para a lista fazer sentido no mapa
  const ordem = grupos.map((g, i) => ({ g, m: medias[i] })).filter(o => o.g.linhas.length)
    .sort((a, b) => (b.m.y - a.m.y) || (a.m.x - b.m.x));
  ordem.forEach((o, i) => { o.g.nome = `${nomeBase} ${i + 1}`; });
  return pecasPorGrupos(ordem.map(o => o.g), { alcanceM: 60, bloqueios });
}

/**
 * Nome curto dos blocos de quadra soltos ("06 BS", "2-A BS", "D SH"): os que
 * terminam na mesma sigla viram uma peça só ("Quadras BS").
 */
export function agruparBlocosPorSigla<T extends { nome: string; linhas: P[][] }>(blocos: T[]): GrupoLinhas[] {
  const grupos = new Map<string, GrupoLinhas>();
  for (const b of blocos) {
    const nome = b.nome.trim();
    // "06 BS", "2-A BS", "D SH" agrupam; "JB II" (Jardim Botânico II) é bairro e fica com o nome
    const sigla = nome.match(/^(?:\d[\w-]{0,3}|[A-Za-z])\s+([A-Za-z]{1,3})$/)?.[1]?.toUpperCase();
    const chave = sigla ? `Quadras ${sigla}` : nome;
    const g = grupos.get(chave) ?? { nome: chave, linhas: [] };
    for (const l of b.linhas) g.linhas.push(l);
    grupos.set(chave, g);
  }
  return [...grupos.values()];
}

/**
 * Transforma as peças geradas em AjusteLocal, tirando o que já é de peça
 * existente (cada linha só pode ser de uma peça). As menores entram primeiro,
 * para a peça que envolve outra ficar com o recorte em volta dela.
 */
export function pecasParaAjustes(pecas: PecaGerada[], existentes: AjusteLocal[], limite = 100): { novas: AjusteLocal[]; puladas: string[] } {
  const novas: AjusteLocal[] = [], puladas: string[] = [];
  const area = (p: PecaGerada) => p.aneis.reduce((s, a) => s + Math.abs(areaAssinada(a)), 0);
  const ordenadas = [...pecas].sort((a, b) => area(a) - area(b));
  for (const p of ordenadas) {
    if (existentes.length + novas.length >= limite) { puladas.push(p.nome); continue; }
    let aneis = p.aneis;
    const vizinhas = () => [...existentes, ...novas].filter(a => aneisParte(a).some(x => aneis.some(y => caixasCruzam(x, y)))).flatMap(aneisParte);
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const ocupadas = vizinhas();
      if (ocupadas.length) {
        const r = recortarSeguro(aneis, ocupadas);
        if (!r) { aneis = []; break; }
        aneis = r;
      }
      const maior = Math.max(...aneis.map(a => Math.abs(areaAssinada(a))), 0);
      aneis = aneis.filter(a => Math.abs(areaAssinada(a)) > maior * 0.002).sort((a, b) => Math.abs(areaAssinada(b)) - Math.abs(areaAssinada(a)));
      if (aneis.every(a => a.length <= MAX_VERTICES)) break;
      aneis = aneis.map(a => (a.length > MAX_VERTICES ? simplificarGraus(a) : a)).filter((a): a is P[] => !!a);
    }
    const candidata = { area: aneis[0], areasExtras: aneis.slice(1) };
    if (!aneis.length || aneis.length > MAX_ANEIS || aneis.some(a => a.length > MAX_VERTICES) ||
      [...existentes, ...novas].some(a => partesSobrepostas(a, candidata))) { puladas.push(p.nome); continue; }
    const id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
    novas.push({ id, nome: p.nome.slice(0, 60), nomeCad: p.nome.slice(0, 100), area: aneis[0], ...(aneis.length > 1 ? { areasExtras: aneis.slice(1) } : {}), t: { ...TRANSFORM_ZERO } });
  }
  // a lista volta na ordem original (a do arquivo / a da divisão)
  const pos = new Map(pecas.map((p, i) => [p.nome.slice(0, 60), i]));
  novas.sort((a, b) => (pos.get(a.nome) ?? 0) - (pos.get(b.nome) ?? 0));
  return { novas, puladas };
}

/**
 * O recorte (polyclip) às vezes não fecha um anel com vértices quase iguais;
 * na segunda tentativa as coordenadas vão arredondadas a ~1 cm.
 */
function recortarSeguro(aneis: P[][], ocupadas: P[][]): P[][] | null {
  try { return recortarFora(aneis, ocupadas); } catch { /* tenta arredondado */ }
  const r = (l: P[][], casas: number) => l.map(a => a.map(([x, y]) => [Math.round(x * casas) / casas, Math.round(y * casas) / casas] as P));
  for (const casas of [1e7, 1e6]) {
    try { return recortarFora(r(aneis, casas), r(ocupadas, casas)); } catch { /* próxima */ }
  }
  return null;
}

function caixasCruzam(a: P[], b: P[]) {
  let ax0 = Infinity, ay0 = Infinity, ax1 = -Infinity, ay1 = -Infinity, bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const [x, y] of a) { ax0 = Math.min(ax0, x); ax1 = Math.max(ax1, x); ay0 = Math.min(ay0, y); ay1 = Math.max(ay1, y); }
  for (const [x, y] of b) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  return ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1;
}

function simplificarGraus(anel: P[]): P[] | null {
  const lat = anel[0][1], { kx, ky } = plano(lat);
  const m = anel.map(([x, y]) => [x * kx, y * ky] as P);
  const s = simplificarAnel(m, 1);
  return s ? s.map(([x, y]) => [x / kx, y / ky]) : null;
}

type Ponto = { x: number; y: number; peso: number };

function kmedias(pts: Ponto[], k: number, d2: (a: { x: number; y: number }, b: { x: number; y: number }) => number) {
  return kmediasComMedias(pts, k, d2).rotulo;
}

/** k-médias com peso, início determinístico (a maior e depois sempre a mais distante). */
function kmediasComMedias(pts: Ponto[], k: number, d2: (a: { x: number; y: number }, b: { x: number; y: number }) => number) {
  k = Math.max(1, Math.min(k, pts.length));
  const sementes = [pts.reduce((m, c) => (c.peso > m.peso ? c : m), pts[0])];
  const perto = pts.map(c => d2(c, sementes[0]));
  while (sementes.length < k) {
    let melhor = 0, dm = -1;
    pts.forEach((c, i) => { const d = perto[i] * Math.sqrt(c.peso); if (d > dm) { dm = d; melhor = i; } });
    sementes.push(pts[melhor]);
    pts.forEach((c, i) => { perto[i] = Math.min(perto[i], d2(c, pts[melhor])); });
  }
  let medias = sementes.map(s => ({ x: s.x, y: s.y }));
  let rotulo = new Int32Array(pts.length).fill(-1);
  for (let it = 0; it < 30; it++) {
    const novo = new Int32Array(pts.length);
    pts.forEach((c, i) => {
      let best = 0, bd = Infinity;
      medias.forEach((m, j) => { const d = d2(c, m); if (d < bd) { bd = d; best = j; } });
      novo[i] = best;
    });
    const soma = medias.map(() => ({ x: 0, y: 0, p: 0 }));
    pts.forEach((c, i) => { const s = soma[novo[i]]; s.x += c.x * c.peso; s.y += c.y * c.peso; s.p += c.peso; });
    const mudou = novo.some((v, i) => v !== rotulo[i]);
    rotulo = novo;
    medias = soma.map((s, j) => (s.p ? { x: s.x / s.p, y: s.y / s.p } : medias[j]));
    if (!mudou) break;
  }
  return { rotulo, medias };
}
