import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { cifrar } from "@/lib/seguranca/cripto";
import { camposFaltando, cpfValido, rotuloCampo, soDigitos } from "@/lib/juridico-editor";
import { ordemEtapa } from "@/lib/juridico-setor";
import {
  CONGELADOS, blocosPreenchidos, enviarLinkAssinatura, gerarPdf, lerDocumento, linkAssinatura, podeRedigir, sha256, travadoPorOutro, valoresDoDocumento,
} from "@/lib/juridico-editor-servidor";

export const maxDuration = 120;

type Sig = { nome: string; cpf: string; email: string | null; telefone: string | null; papel: string };

/**
 * Envia o documento para assinatura eletrônica: congela o texto, gera o PDF
 * (com hash SHA-256), cria um link pessoal por signatário e manda o link por
 * WhatsApp e e-mail. O contrato ligado passa para "Enviado para assinar".
 * POST { signatarios: [{ nome, cpf, email?, telefone?, papel? }], mensagem?, prazo?, enviar?: boolean }
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]/assinatura">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico e a Diretoria enviam para assinatura." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  if (CONGELADOS.includes(d.status)) return NextResponse.json({ error: "Este documento já foi enviado para assinatura." }, { status: 409 });
  if (travadoPorOutro(d, a!.userId)) return NextResponse.json({ error: "Outra pessoa está editando agora." }, { status: 409 });
  const admin = supabaseAdmin();
  const { count: pendentes } = await admin.from("juridico_sugestoes").select("id", { count: "exact", head: true }).eq("documento_id", id).eq("status", "pendente");
  if (pendentes) return NextResponse.json({ error: `Há ${pendentes} sugestão(ões) sem decisão. Aceite ou recuse antes de enviar.` }, { status: 409 });

  const b = await request.json().catch(() => ({}));
  const lista = Array.isArray(b.signatarios) ? b.signatarios.slice(0, 12) : [];
  const sigs: Sig[] = [];
  for (const s of lista) {
    const nome = String(s?.nome ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
    const cpf = soDigitos(s?.cpf);
    const email = String(s?.email ?? "").trim().toLowerCase().slice(0, 200) || null;
    const telefone = soDigitos(s?.telefone).slice(0, 15) || null;
    if (nome.split(" ").length < 2) return NextResponse.json({ error: `Informe o nome completo de cada signatário (${nome || "sem nome"}).` }, { status: 400 });
    if (!cpfValido(cpf)) return NextResponse.json({ error: `CPF inválido para ${nome}.` }, { status: 400 });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: `E-mail inválido para ${nome}.` }, { status: 400 });
    if (sigs.some((x) => x.cpf === cpf)) return NextResponse.json({ error: `CPF repetido (${nome}).` }, { status: 400 });
    sigs.push({ nome, cpf, email, telefone, papel: String(s?.papel ?? "Parte").trim().slice(0, 60) || "Parte" });
  }
  if (!sigs.length) return NextResponse.json({ error: "Inclua pelo menos um signatário." }, { status: 400 });
  const prazo = typeof b.prazo === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.prazo) ? b.prazo : null;

  const valores = await valoresDoDocumento(d);
  const faltam = camposFaltando(d.blocos, valores);
  if (faltam.length) return NextResponse.json({ error: `Preencha antes de enviar: ${faltam.map(rotuloCampo).join(", ")}.` }, { status: 400 });
  const conteudo = blocosPreenchidos(d.blocos, valores);
  const pdf = await gerarPdf(d.titulo, d.codigo, conteudo);
  const hash = sha256(pdf);
  const envId = crypto.randomUUID();
  const pdfPath = `juridico/assinaturas/${envId}/documento.pdf`;
  const up = await admin.storage.from("docs").upload(pdfPath, pdf, { contentType: "application/pdf" });
  if (up.error) return NextResponse.json({ error: "Não foi possível guardar o PDF." }, { status: 500 });

  const { error: e1 } = await admin.from("juridico_assinaturas").insert({
    id: envId, documento_id: id, contrato_id: d.contrato_id, titulo: d.titulo, conteudo, pdf_path: pdfPath, pdf_hash: hash,
    mensagem: String(b.mensagem ?? "").trim().slice(0, 1000) || null, prazo, criado_por: a!.userId,
  });
  if (e1) return NextResponse.json({ error: e1.code === "42P01" ? "Rode a migration 0189 para usar a assinatura." : "Não foi possível criar o envio." }, { status: 500 });
  const { data: criados, error: e2 } = await admin.from("juridico_signatarios")
    .insert(sigs.map((s, i) => ({ assinatura_id: envId, ordem: i + 1, ...s, cpf: cifrar(s.cpf) ?? s.cpf })))
    .select("id, nome, email, telefone, token, ordem");
  if (e2 || !criados) {
    await admin.from("juridico_assinaturas").delete().eq("id", envId);
    return NextResponse.json({ error: "Não foi possível registrar os signatários." }, { status: 500 });
  }

  const agora = new Date().toISOString();
  await admin.from("juridico_documentos").update({ status: "enviado_assinatura", congelado_em: agora, editando_por: null, editando_em: null, atualizado_por: a!.userId }).eq("id", id);
  const { data: ult } = await admin.from("juridico_documento_versoes").select("numero").eq("documento_id", id).order("numero", { ascending: false }).limit(1).maybeSingle();
  await admin.from("juridico_documento_versoes").insert({ documento_id: id, numero: (ult?.numero ?? 0) + 1, blocos: d.blocos, campos: d.campos, nota: `Enviado para assinatura (hash ${hash.slice(0, 12)}…)`, por: a!.userId });

  if (d.contrato_id) {
    const { data: c } = await admin.from("contratos_gerais").select("etapa").eq("id", d.contrato_id).maybeSingle();
    if (c && ordemEtapa(c.etapa) < ordemEtapa("enviado_assinatura")) {
      await admin.from("contratos_gerais").update({ etapa: "enviado_assinatura", etapa_em: agora, status: "enviado" }).eq("id", d.contrato_id);
      await admin.from("contratos_historico").insert({ contrato_id: d.contrato_id, tipo: "etapa", de: c.etapa, para: "enviado_assinatura", motivo: `Assinatura eletrônica de ${d.codigo}`, por: a!.userId });
    }
  }

  const links = [];
  for (const s of criados.sort((x, y) => x.ordem - y.ordem)) {
    const canais = b.enviar === false ? [] : await enviarLinkAssinatura(s, d.titulo, String(b.mensagem ?? "").trim() || null);
    links.push({ nome: s.nome, link: linkAssinatura(s.token), canais });
  }
  await logAudit({ user_id: a!.userId, acao: "juridico_assinatura_enviada", entidade: "juridico_assinaturas", entidade_id: envId, dados_depois: { documento: d.codigo, hash, signatarios: sigs.map((s) => s.nome) } });
  return NextResponse.json({ ok: true, assinatura: envId, links });
}
