/**
 * Editor de documentos do Jurídico (etapa 2, 03/12/2026). Funções puras,
 * usadas na tela (navegador) e no servidor (PDF, assinatura).
 *
 * Um documento é uma lista de cláusulas: { id, titulo, texto }. O texto aceita
 * **negrito**, quebras de linha e campos {{assim}}. Campo conhecido
 * (contrato, imóvel, proprietário, data) é preenchido sozinho com o dado do
 * sistema; campo desconhecido vira um espaço para a equipe digitar.
 */

export type Bloco = { id: string; titulo: string; texto: string };

export const novoId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** Confere e limpa o que vem da tela: no máximo 200 cláusulas de 20 mil caracteres. */
export function blocosValidos(v: unknown): Bloco[] | null {
  if (!Array.isArray(v) || v.length > 200) return null;
  const out: Bloco[] = [];
  const ids = new Set<string>();
  for (const b of v) {
    if (!b || typeof b !== "object") return null;
    const { id, titulo, texto } = b as Record<string, unknown>;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || ids.has(id)) return null;
    if (typeof titulo !== "string" || typeof texto !== "string" || titulo.length > 300 || texto.length > 20_000) return null;
    ids.add(id);
    out.push({ id, titulo: titulo.trim(), texto: texto.replace(/\r\n/g, "\n") });
  }
  return out;
}

/** Campos que o sistema preenche sozinho (o resto a equipe digita). */
export const CAMPOS_AUTOMATICOS: { chave: string; rotulo: string }[] = [
  { chave: "contrato.codigo", rotulo: "Código do contrato" },
  { chave: "contrato.partes", rotulo: "Partes do contrato" },
  { chave: "contrato.tipo", rotulo: "Tipo do contrato" },
  { chave: "contrato.valor", rotulo: "Valor do contrato" },
  { chave: "contrato.inicio", rotulo: "Início" },
  { chave: "contrato.validade", rotulo: "Validade" },
  { chave: "imovel.codigo", rotulo: "Código do imóvel" },
  { chave: "imovel.titulo", rotulo: "Imóvel" },
  { chave: "imovel.municipio", rotulo: "Município do imóvel" },
  { chave: "imovel.area", rotulo: "Área do imóvel" },
  { chave: "imovel.valor", rotulo: "Valor anunciado" },
  { chave: "proprietario.nome", rotulo: "Nome do proprietário" },
  { chave: "proprietario.telefone", rotulo: "Telefone do proprietário" },
  { chave: "arini.nome", rotulo: "Razão social da Arini" },
  { chave: "arini.cnpj", rotulo: "CNPJ da Arini" },
  { chave: "arini.creci", rotulo: "CRECI da Arini" },
  { chave: "arini.endereco", rotulo: "Endereço da Arini" },
  { chave: "foro", rotulo: "Comarca do foro" },
  { chave: "comissao", rotulo: "Comissão padrão" },
  { chave: "data.hoje", rotulo: "Data de hoje por extenso" },
];
export const ROTULO_CAMPO = Object.fromEntries(CAMPOS_AUTOMATICOS.map((c) => [c.chave, c.rotulo])) as Record<string, string>;
export const ehAutomatico = (chave: string) => chave in ROTULO_CAMPO;

const CAMPO = /\{\{\s*([A-Za-z0-9_.]{1,60})\s*\}\}/g;

/** Todos os campos usados no documento, na ordem em que aparecem. */
export function camposDoDocumento(blocos: Bloco[]): string[] {
  const vistos = new Set<string>();
  for (const b of blocos) for (const m of `${b.titulo}\n${b.texto}`.matchAll(CAMPO)) vistos.add(m[1]);
  return [...vistos];
}

/** Rótulo legível de um campo: "forma_pagamento" → "Forma pagamento". */
export const rotuloCampo = (chave: string) =>
  ROTULO_CAMPO[chave] ?? (chave.replace(/[._]+/g, " ").replace(/^\w/, (c) => c.toUpperCase()));

export type Trecho = { texto: string; negrito?: boolean; campo?: string; faltando?: boolean };

/** Troca os campos pelos valores e separa o **negrito**; campo sem valor fica marcado. */
export function trechos(texto: string, valores: Record<string, string>): Trecho[] {
  const out: Trecho[] = [];
  const partes = texto.split(/(\*\*[^*]+\*\*)/g);
  for (const p of partes) {
    if (!p) continue;
    const negrito = p.startsWith("**") && p.endsWith("**") && p.length > 4;
    const corpo = negrito ? p.slice(2, -2) : p;
    let ultimo = 0;
    for (const m of corpo.matchAll(CAMPO)) {
      if (m.index! > ultimo) out.push({ texto: corpo.slice(ultimo, m.index), negrito });
      const v = valores[m[1]]?.trim();
      out.push(v ? { texto: v, negrito, campo: m[1] } : { texto: `[${rotuloCampo(m[1])}]`, negrito, campo: m[1], faltando: true });
      ultimo = m.index! + m[0].length;
    }
    if (ultimo < corpo.length) out.push({ texto: corpo.slice(ultimo), negrito });
  }
  return out;
}

/** Texto final, sem marcação (para o PDF e a assinatura). */
export function preencher(texto: string, valores: Record<string, string>) {
  return trechos(texto, valores).map((t) => (t.negrito ? `**${t.texto}**` : t.texto)).join("");
}

export const camposFaltando = (blocos: Bloco[], valores: Record<string, string>) =>
  camposDoDocumento(blocos).filter((c) => !valores[c]?.trim());

const ORDINAIS = ["PRIMEIRA", "SEGUNDA", "TERCEIRA", "QUARTA", "QUINTA", "SEXTA", "SÉTIMA", "OITAVA", "NONA", "DÉCIMA"];
const DEZENAS = ["", "DÉCIMA", "VIGÉSIMA", "TRIGÉSIMA", "QUADRAGÉSIMA"];
/** 1 → "CLÁUSULA PRIMEIRA"; 12 → "CLÁUSULA DÉCIMA SEGUNDA". */
export function numeroClausula(n: number) {
  if (n <= 10) return `CLÁUSULA ${ORDINAIS[n - 1]}`;
  const d = Math.floor(n / 10), u = n % 10;
  if (d < DEZENAS.length) return `CLÁUSULA ${DEZENAS[d]}${u ? ` ${ORDINAIS[u - 1]}` : ""}`;
  return `CLÁUSULA ${n}ª`;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function dataExtenso(d = new Date()) {
  const [a, m, dia] = d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).split("-").map(Number);
  return `${dia} de ${MESES[m - 1]} de ${a}`;
}

// ------------------------------------------------------------ comparação
export type PedacoDiff = { tipo: "igual" | "novo" | "removido"; texto: string };

/** Diferença palavra a palavra (LCS). Texto muito grande cai para "tudo trocado". */
export function diffPalavras(a: string, b: string): PedacoDiff[] {
  if (a === b) return a ? [{ tipo: "igual", texto: a }] : [];
  const pa = a.split(/(\s+)/).filter(Boolean), pb = b.split(/(\s+)/).filter(Boolean);
  if (pa.length * pb.length > 4_000_000) return [...(a ? [{ tipo: "removido" as const, texto: a }] : []), ...(b ? [{ tipo: "novo" as const, texto: b }] : [])];
  const n = pa.length, m = pb.length;
  const t: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    t[i][j] = pa[i] === pb[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: PedacoDiff[] = [];
  const add = (tipo: PedacoDiff["tipo"], texto: string) => {
    const u = out[out.length - 1];
    if (u && u.tipo === tipo) u.texto += texto; else out.push({ tipo, texto });
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (pa[i] === pb[j]) { add("igual", pa[i]); i++; j++; }
    else if (t[i + 1][j] >= t[i][j + 1]) add("removido", pa[i++]);
    else add("novo", pb[j++]);
  }
  while (i < n) add("removido", pa[i++]);
  while (j < m) add("novo", pb[j++]);
  return out;
}

export type DiffBloco = { id: string; situacao: "igual" | "alterada" | "nova" | "removida"; titulo: PedacoDiff[]; texto: PedacoDiff[] };

/** Compara duas versões cláusula a cláusula (pela identidade da cláusula). */
export function compararVersoes(antes: Bloco[], depois: Bloco[]): DiffBloco[] {
  const mapaAntes = new Map(antes.map((b) => [b.id, b]));
  const idsDepois = new Set(depois.map((b) => b.id));
  const out: DiffBloco[] = [];
  for (const b of depois) {
    const a = mapaAntes.get(b.id);
    if (!a) out.push({ id: b.id, situacao: "nova", titulo: [{ tipo: "novo", texto: b.titulo }], texto: [{ tipo: "novo", texto: b.texto }] });
    else {
      const igual = a.titulo === b.titulo && a.texto === b.texto;
      out.push({ id: b.id, situacao: igual ? "igual" : "alterada", titulo: diffPalavras(a.titulo, b.titulo), texto: diffPalavras(a.texto, b.texto) });
    }
  }
  antes.forEach((a, i) => {
    if (idsDepois.has(a.id)) return;
    const pos = Math.min(i, out.length);
    out.splice(pos, 0, { id: a.id, situacao: "removida", titulo: [{ tipo: "removido", texto: a.titulo }], texto: [{ tipo: "removido", texto: a.texto }] });
  });
  return out;
}

// ------------------------------------------------------------ importação de texto
/**
 * Texto corrido (Word, PDF lido, texto colado) → cláusulas. Quebra nas linhas
 * que começam com "CLÁUSULA" (ou "Cláusula 1", "1.", "1 -"); sem nenhuma,
 * cada parágrafo vira uma cláusula.
 */
export function textoEmBlocos(texto: string): Bloco[] {
  const linhas = texto.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().split("\n");
  const cabeca = /^\s*(CL[ÁA]USULA\b[^\n]{0,80}|Cl[áa]usula\s+\d+[^\n]{0,80})$/i;
  const limpa = (l: string) => l.trim().replace(/\*\*/g, "").trim();
  const temCabecas = linhas.filter((l) => cabeca.test(limpa(l))).length >= 2;
  const out: Bloco[] = [];
  if (temCabecas) {
    let atual: Bloco | null = null;
    const preambulo: string[] = [];
    for (const l of linhas) {
      if (cabeca.test(limpa(l))) {
        if (atual) out.push(atual);
        const t = limpa(l).replace(/^CL[ÁA]USULA\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9ªº.\s]+?(\s*[-–—:.]\s*|$)/i, "").trim();
        atual = { id: novoId(), titulo: t, texto: "" };
      } else if (atual) atual.texto += (atual.texto ? "\n" : "") + l;
      else preambulo.push(l);
    }
    if (atual) out.push(atual);
    const p = preambulo.join("\n").trim();
    if (p) out.unshift({ id: novoId(), titulo: "", texto: p });
  } else {
    for (const par of texto.split(/\n\s*\n/)) {
      const t = par.trim();
      if (t) out.push({ id: novoId(), titulo: "", texto: t });
    }
  }
  return out.map((b) => ({ ...b, texto: b.texto.trim() })).slice(0, 200);
}

export const STATUS_DOC = [
  { id: "rascunho", rotulo: "Rascunho" },
  { id: "em_revisao", rotulo: "Em revisão" },
  { id: "aprovado", rotulo: "Aprovado" },
  { id: "enviado_assinatura", rotulo: "Enviado para assinar" },
  { id: "assinado", rotulo: "Assinado" },
  { id: "cancelado", rotulo: "Cancelado" },
] as const;
export const STATUS_DOC_LABEL = Object.fromEntries(STATUS_DOC.map((s) => [s.id, s.rotulo])) as Record<string, string>;

export const SIGNATARIO_LABEL: Record<string, string> = { pendente: "Aguardando", visualizou: "Abriu o link", assinou: "Assinou", recusou: "Recusou" };

export const soDigitos = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");
/** CPF válido pelos dígitos verificadores. */
export function cpfValido(cpf: string) {
  const d = soDigitos(cpf);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}
export const mascararCpf = (cpf: string | null | undefined) => {
  const d = soDigitos(cpf);
  return d.length === 11 ? `•••.${d.slice(3, 6)}.${d.slice(6, 9)}-••` : "—";
};
/** Nome digitado confere com o cadastrado (sem acento, sem caixa, espaços únicos). */
export const normalizarNome = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Tipos de contrato (mesma lista do Jurídico por setor), para os modelos. */
export { CATEGORIAS as CATEGORIAS_MODELO } from "@/lib/juridico-setor";
