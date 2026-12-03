import "server-only";
import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { temSetor, type Ator } from "@/lib/authz";
import { CATEGORIA_LABEL, type CategoriaId } from "@/lib/juridico-setor";
import { dataExtenso, mascararCpf, numeroClausula, preencher, type Bloco } from "@/lib/juridico-editor";
import { decifrar } from "@/lib/seguranca/cripto";
import { urlDoSite, numeroWhatsApp } from "@/lib/compartilhar";
import { evolutionConfigurada, evolutionTexto } from "@/lib/whatsapp/evolution";
import { sendEmail } from "@/lib/notify";
import { notificar, type Nivel } from "@/lib/notificacoes";
import { lerConfiguracoes, numero, texto } from "@/lib/settings";

/** Quem redige e decide (edita direto, aceita sugestão, envia para assinar). */
export const podeRedigir = (a: Ator | null) => temSetor(a, "juridico", "diretoria");
/** Quem acompanha (lê, comenta e sugere). */
export const podeAcompanhar = (a: Ator | null) => temSetor(a, "juridico", "diretoria", "comercial", "operacoes");

const dataBR = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00-03:00`).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const reais = (v: unknown) => (v === null || v === undefined || v === "" ? "" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

type DocBase = { contrato_id: string | null; property_id: string | null; campos: Record<string, string> | null };

/** Valores dos campos {{...}}: dados do sistema + o que a equipe digitou (que tem a palavra final). */
export async function valoresDoDocumento(doc: DocBase): Promise<Record<string, string>> {
  const admin = supabaseAdmin();
  const cfg = await lerConfiguracoes().catch(() => ({} as Record<string, unknown>));
  const pct = numero(cfg, "comissao_percentual_padrao", 1.9);
  const v: Record<string, string> = {
    "data.hoje": dataExtenso(), "arini.nome": texto(cfg, "juridico_razao_social", "Arini Negócios Imobiliários"),
    "arini.cnpj": texto(cfg, "juridico_cnpj", ""), "arini.creci": texto(cfg, "juridico_creci", ""), "arini.endereco": texto(cfg, "juridico_endereco", ""),
    foro: texto(cfg, "juridico_foro", ""), comissao: `${pct.toLocaleString("pt-BR")}%`,
  };
  let propertyId = doc.property_id;
  if (doc.contrato_id) {
    const { data: c } = await admin.from("contratos_gerais").select("codigo, partes, tipo, valor, inicio, validade, property_id").eq("id", doc.contrato_id).maybeSingle();
    if (c) {
      Object.assign(v, {
        "contrato.codigo": c.codigo, "contrato.partes": c.partes, "contrato.tipo": CATEGORIA_LABEL[c.tipo as CategoriaId] ?? c.tipo,
        "contrato.valor": reais(c.valor), "contrato.inicio": dataBR(c.inicio), "contrato.validade": dataBR(c.validade),
      });
      propertyId ??= c.property_id;
    }
  }
  if (propertyId) {
    const { data: p } = await admin.from("properties")
      .select("codigo, titulo, tipo, valor, area_declarada, municipio:municipalities(nome, uf), owner:owners(profile:profiles(nome, telefone))")
      .eq("id", propertyId).maybeSingle();
    if (p) {
      const mun = p.municipio as unknown as { nome: string; uf: string } | null;
      const dono = (p.owner as unknown as { profile: { nome: string | null; telefone: string | null } | null } | null)?.profile;
      const area = p.area_declarada ? `${Number(p.area_declarada).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ${p.tipo === "rural" ? "ha" : "m²"}` : "";
      Object.assign(v, {
        "imovel.codigo": p.codigo, "imovel.titulo": p.titulo, "imovel.municipio": mun ? `${mun.nome}/${mun.uf}` : "",
        "imovel.area": area, "imovel.valor": reais(p.valor),
        "proprietario.nome": dono?.nome ?? "", "proprietario.telefone": dono?.telefone ?? "",
      });
    }
  }
  for (const [k, val] of Object.entries(doc.campos ?? {})) if (typeof val === "string" && val.trim()) v[k] = val.trim();
  for (const k of Object.keys(v)) if (!v[k]) delete v[k];
  return v;
}

/** Cláusulas com os campos já trocados pelos valores (o que vai para o PDF e para a assinatura). */
export const blocosPreenchidos = (blocos: Bloco[], valores: Record<string, string>): Bloco[] =>
  blocos.map((b) => ({ id: b.id, titulo: preencher(b.titulo, valores), texto: preencher(b.texto, valores) }));

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

// ------------------------------------------------------------ PDF
const A4: [number, number] = [595.28, 841.89];
const MARGEM = 62;

class Escritor {
  pdf: PDFDocument; normal: PDFFont; negrito: PDFFont; pagina!: PDFPage; y = 0;
  aceitos: Set<number>;
  constructor(pdf: PDFDocument, normal: PDFFont, negrito: PDFFont) {
    this.pdf = pdf; this.normal = normal; this.negrito = negrito;
    this.aceitos = new Set(normal.getCharacterSet());
    this.novaPagina();
  }
  novaPagina() { this.pagina = this.pdf.addPage(A4); this.y = A4[1] - MARGEM; }
  limpar(s: string) {
    return [...s.replace(/\t/g, "    ")].map((ch) => (this.aceitos.has(ch.codePointAt(0)!) ? ch : ch === "→" ? "->" : "?")).join("");
  }
  /** Parágrafo com **negrito**, quebrado na largura útil. */
  paragrafo(texto: string, { tamanho = 10.5, centro = false, cor = rgb(0.1, 0.1, 0.1), entre = 6, forcaNegrito = false } = {}) {
    const largura = A4[0] - MARGEM * 2;
    const altura = tamanho * 1.45;
    for (const linhaBruta of texto.split("\n")) {
      const palavras: { t: string; b: boolean }[] = [];
      linhaBruta.split(/(\*\*[^*]+\*\*)/g).forEach((p) => {
        if (!p) return;
        const b = forcaNegrito || (p.startsWith("**") && p.endsWith("**") && p.length > 4);
        (b && !forcaNegrito ? p.slice(2, -2) : p).split(/(\s+)/).filter(Boolean).forEach((t) => palavras.push({ t: this.limpar(t), b }));
      });
      let linha: { t: string; b: boolean }[] = [];
      let w = 0;
      const desenhar = (ultima: boolean) => {
        while (linha.length && /^\s+$/.test(linha[linha.length - 1].t)) linha.pop();
        if (this.y - altura < MARGEM) this.novaPagina();
        const total = linha.reduce((s, p) => s + (p.b ? this.negrito : this.normal).widthOfTextAtSize(p.t, tamanho), 0);
        let x = centro ? (A4[0] - total) / 2 : MARGEM;
        // justificado, menos na última linha do parágrafo
        const espacos = linha.filter((p) => /^\s+$/.test(p.t)).length;
        const extra = !centro && !ultima && espacos ? (largura - total) / espacos : 0;
        for (const p of linha) {
          const f = p.b ? this.negrito : this.normal;
          if (/^\s+$/.test(p.t)) { x += f.widthOfTextAtSize(p.t, tamanho) + extra; continue; }
          this.pagina.drawText(p.t, { x, y: this.y - tamanho, size: tamanho, font: f, color: cor });
          x += f.widthOfTextAtSize(p.t, tamanho);
        }
        this.y -= altura;
        linha = []; w = 0;
      };
      if (!palavras.length) { this.y -= altura * 0.6; continue; }
      for (const p of palavras) {
        const pw = (p.b ? this.negrito : this.normal).widthOfTextAtSize(p.t, tamanho);
        if (w + pw > largura && linha.length && !/^\s+$/.test(p.t)) desenhar(false);
        if (!linha.length && /^\s+$/.test(p.t)) continue;
        linha.push(p); w += pw;
      }
      if (linha.length) desenhar(true);
    }
    this.y -= entre;
  }
}

function rodape(pdf: PDFDocument, fonte: PDFFont, texto: string) {
  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    const t = `${texto} · página ${i + 1} de ${paginas.length}`;
    p.drawText(t, { x: (A4[0] - fonte.widthOfTextAtSize(t, 8)) / 2, y: 30, size: 8, font: fonte, color: rgb(0.45, 0.45, 0.45) });
  });
}

/** PDF do documento: título, cláusulas numeradas (as sem título são preâmbulo) e rodapé com o código. */
export async function gerarPdf(titulo: string, codigo: string, blocos: Bloco[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(titulo); pdf.setProducer("ARINI"); pdf.setCreator("ARINI · Jurídico");
  const e = new Escritor(pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
  e.paragrafo(titulo.toUpperCase(), { tamanho: 13, centro: true, forcaNegrito: true, entre: 16 });
  let n = 0;
  for (const b of blocos) {
    if (b.titulo.trim()) {
      n++;
      e.paragrafo(`${numeroClausula(n)} – ${b.titulo.toUpperCase()}`, { forcaNegrito: true, entre: 2 });
    }
    e.paragrafo(b.texto, { entre: 10 });
  }
  rodape(pdf, e.normal, codigo);
  return pdf.save();
}

export type RegistroAssinatura = { nome: string; papel: string; cpf: string; email: string | null; assinadoEm: string; ip: string | null; agente: string | null };

/** Acrescenta ao PDF original a página de registro das assinaturas (com o hash do original). */
export async function anexarRegistro(original: Uint8Array, info: { codigo: string; titulo: string; hashOriginal: string; envelope: string; assinaturas: RegistroAssinatura[] }) {
  const pdf = await PDFDocument.load(original);
  const e = new Escritor(pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
  e.paragrafo("REGISTRO DAS ASSINATURAS ELETRÔNICAS", { tamanho: 12, centro: true, forcaNegrito: true, entre: 10 });
  e.paragrafo(`Documento: ${info.titulo} (${info.codigo})\nIdentificador do envio: ${info.envelope}\nHash SHA-256 do documento assinado (páginas anteriores):\n${info.hashOriginal}`, { tamanho: 9, entre: 10 });
  e.paragrafo("Cada pessoa abaixo recebeu um link pessoal, conferiu o documento, digitou o nome completo e o CPF e declarou que leu e concorda com o conteúdo. Assinatura eletrônica nos termos do art. 10, § 2º, da MP nº 2.200-2/2001 e da Lei nº 14.063/2020.", { tamanho: 9, entre: 12 });
  for (const s of info.assinaturas) {
    e.paragrafo(`**${s.nome}** · ${s.papel}\nCPF: ${s.cpf}${s.email ? ` · e-mail: ${s.email}` : ""}\nAssinou em ${s.assinadoEm} (horário de Brasília) · IP ${s.ip ?? "—"}\nAparelho: ${(s.agente ?? "—").slice(0, 160)}`, { tamanho: 9, entre: 10 });
  }
  return pdf.save();
}

export const quandoBR = (d: string | Date) =>
  new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Word: HTML que o Word abre e edita (.doc). */
export function gerarWord(titulo: string, blocos: Bloco[]) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = (s: string) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  let n = 0;
  const corpo = blocos.map((b) => {
    const cab = b.titulo.trim() ? `<p style="margin:14pt 0 2pt"><b>${numeroClausula(++n)} – ${esc(b.titulo.toUpperCase())}</b></p>` : "";
    return `${cab}<p style="text-align:justify;margin:0 0 8pt">${html(b.texto)}</p>`;
  }).join("\n");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>body{font-family:Arial,sans-serif;font-size:11pt;line-height:1.4}</style></head><body>
<p style="text-align:center"><b>${esc(titulo.toUpperCase())}</b></p>
${corpo}
</body></html>`;
}

// ------------------------------------------------------------ envio do link e avisos

export const linkAssinatura = (token: string) => `${urlDoSite()}/assinar/${token}`;

type SignatarioEnvio = { id: string; nome: string; email: string | null; telefone: string | null; token: string };

/** Manda o link pessoal por WhatsApp (número da Arini) e e-mail. Devolve os canais que deram certo. */
export async function enviarLinkAssinatura(s: SignatarioEnvio, titulo: string, mensagem: string | null, lembrete = false): Promise<string[]> {
  const link = linkAssinatura(s.token);
  const primeiro = s.nome.split(" ")[0];
  const texto = `${lembrete ? "Lembrete: " : ""}Olá, ${primeiro}! A Arini enviou o documento "${titulo}" para a sua assinatura eletrônica.` +
    `${mensagem ? `\n\n${mensagem}` : ""}\n\nConfira e assine por este link pessoal (não repasse):\n${link}`;
  const canais: string[] = [];
  const numero = numeroWhatsApp(s.telefone);
  if (numero && evolutionConfigurada()) {
    try { await evolutionTexto(numero, texto); canais.push("whatsapp"); } catch (e) { console.error("[assinatura] WhatsApp:", e instanceof Error ? e.message : e); }
  }
  if (s.email && await sendEmail(s.email, `${lembrete ? "Lembrete: " : ""}Documento para assinar: ${titulo}`, texto)) canais.push("email");
  if (canais.length) {
    const agora = new Date().toISOString();
    await supabaseAdmin().from("juridico_signatarios").update(lembrete ? { ultimo_lembrete: agora } : { enviado_em: agora, canais }).eq("id", s.id);
  }
  return canais;
}

/** Avisa a equipe dos setores (e quem criou), sem repetir a mesma chave. */
export async function avisarSetores(setores: string[], nivel: Nivel, titulo: string, texto: string, link: string, chave: string, tambem?: string | null) {
  const { data } = await supabaseAdmin().from("profiles").select("user_id, role, setores")
    .in("role", ["admin_central", "analista_arini"]).neq("ativo", false);
  const alvo = new Set<string>(tambem ? [tambem] : []);
  for (const p of data ?? []) if (p.role === "admin_central" || ((p.setores ?? []) as string[]).some((s) => setores.includes(s))) alvo.add(p.user_id);
  await Promise.all([...alvo].map((u) => notificar(u, nivel, titulo, texto, link, chave)));
}

// ------------------------------------------------------------ documento
export const TRAVA_MS = 2 * 60_000;
export const CONGELADOS = ["enviado_assinatura", "assinado", "cancelado"];

export type DocumentoJur = {
  id: string; codigo: string; titulo: string; modo: "editavel" | "analise"; contrato_id: string | null; property_id: string | null;
  blocos: Bloco[]; campos: Record<string, string>; status: string; com_quem: string; rodada: number; parecer: string | null;
  editando_por: string | null; editando_em: string | null; arquivo_origem_id: string | null; criado_por: string | null;
};

export async function lerDocumento(id: string): Promise<DocumentoJur | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await supabaseAdmin().from("juridico_documentos").select("*").eq("id", id).is("apagado_em", null).maybeSingle();
  return (data as DocumentoJur | null) ?? null;
}

/** Outra pessoa está com o documento aberto para edição (trava viva há menos de 2 minutos). */
export const travadoPorOutro = (d: Pick<DocumentoJur, "editando_por" | "editando_em">, userId: string) =>
  !!d.editando_por && d.editando_por !== userId && !!d.editando_em && Date.now() - new Date(d.editando_em).getTime() < TRAVA_MS;

// ------------------------------------------------------------ conclusão da assinatura

/**
 * Todos assinaram: gera o PDF final (original + página de registro), marca o
 * documento como assinado, guarda o PDF na lista de documentos do contrato e
 * leva o contrato para Ativo (se a lista de documentos estiver completa).
 */
export async function concluirAssinatura(envId: string) {
  const admin = supabaseAdmin();
  const { data: env } = await admin.from("juridico_assinaturas").select("*").eq("id", envId).eq("status", "aberta").maybeSingle();
  if (!env) return;
  const { data: sigs } = await admin.from("juridico_signatarios").select("*").eq("assinatura_id", envId).order("ordem");
  if (!sigs?.length || sigs.some((s) => s.status !== "assinou")) return;
  const dl = await admin.storage.from("docs").download(env.pdf_path);
  if (dl.error || !dl.data) { console.error("[assinatura] PDF original sumiu:", envId); return; }
  const original = new Uint8Array(await dl.data.arrayBuffer());
  const { data: doc } = env.documento_id ? await admin.from("juridico_documentos").select("codigo").eq("id", env.documento_id).maybeSingle() : { data: null };
  const final = await anexarRegistro(original, {
    codigo: doc?.codigo ?? "—", titulo: env.titulo, hashOriginal: env.pdf_hash, envelope: envId,
    assinaturas: sigs.map((s) => ({
      nome: s.nome, papel: s.papel, cpf: mascararCpf(decifrar(s.cpf)), email: s.email, assinadoEm: quandoBR(s.assinado_em), ip: s.ip, agente: s.agente,
    })),
  });
  const finalPath = `juridico/assinaturas/${envId}/assinado.pdf`;
  const up = await admin.storage.from("docs").upload(finalPath, final, { contentType: "application/pdf", upsert: true });
  if (up.error) { console.error("[assinatura] upload final:", up.error.message); return; }
  const agora = new Date().toISOString();
  // só uma chamada conclui (status ainda "aberta")
  const { data: fechou } = await admin.from("juridico_assinaturas")
    .update({ status: "concluida", concluida_em: agora, final_path: finalPath, final_hash: sha256(final) })
    .eq("id", envId).eq("status", "aberta").select("id");
  if (!fechou?.length) return;
  if (env.documento_id) await admin.from("juridico_documentos").update({ status: "assinado" }).eq("id", env.documento_id);

  let ativou = false, faltam = 0;
  if (env.contrato_id) {
    const { data: itens } = await admin.from("contratos_documentos").select("id, nome, entregue").eq("contrato_id", env.contrato_id);
    const alvo = (itens ?? []).find((i) => !i.entregue && /assinad/i.test(i.nome));
    const dados = { arquivo_path: finalPath, arquivo_nome: `${env.titulo} (assinado).pdf`, entregue: true, entregue_em: agora };
    if (alvo) await admin.from("contratos_documentos").update(dados).eq("id", alvo.id);
    else await admin.from("contratos_documentos").insert({ contrato_id: env.contrato_id, nome: `${env.titulo} (assinado eletronicamente)`, ordem: (itens?.length ?? 0) + 1, ...dados });
    await admin.from("contratos_historico").insert({ contrato_id: env.contrato_id, tipo: "documento", para: "entregue", motivo: `${env.titulo}: assinado por todas as partes` });
    const { data: depois } = await admin.from("contratos_documentos").select("entregue").eq("contrato_id", env.contrato_id);
    faltam = (depois ?? []).filter((i) => !i.entregue).length;
    const { data: c } = await admin.from("contratos_gerais").select("etapa").eq("id", env.contrato_id).maybeSingle();
    const hoje = agora.slice(0, 10);
    if (c && c.etapa !== "ativo" && c.etapa !== "encerrado" && !faltam) {
      await admin.from("contratos_gerais").update({ etapa: "ativo", etapa_em: agora, status: "assinado", assinado_em: hoje }).eq("id", env.contrato_id);
      await admin.from("contratos_historico").insert({ contrato_id: env.contrato_id, tipo: "etapa", de: c.etapa, para: "ativo", motivo: "Assinado eletronicamente por todas as partes" });
      ativou = true;
    } else if (c) {
      await admin.from("contratos_gerais").update({ status: "assinado", assinado_em: hoje }).eq("id", env.contrato_id);
    }
  }
  const link = env.contrato_id ? `/admin/juridico/contratos/${env.contrato_id}` : `/admin/juridico/assinaturas`;
  const texto = env.contrato_id
    ? ativou ? "Todas as partes assinaram. O contrato passou para Ativo." : `Todas as partes assinaram. Faltam ${faltam} documento(s) na lista para o contrato ficar Ativo.`
    : "Todas as partes assinaram.";
  await avisarSetores(ativou ? ["juridico", "financeiro"] : ["juridico"], "atencao", `Assinado: ${env.titulo}`, texto, link, `juridico_assinado:${envId}`, env.criado_por);
}
