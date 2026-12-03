import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { notificar } from "@/lib/notificacoes";
import { novoId } from "@/lib/juridico-editor";
import { CONGELADOS, avisarSetores, lerDocumento, podeAcompanhar, podeRedigir, travadoPorOutro } from "@/lib/juridico-editor-servidor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Modo sugestão: quem não edita direto (ou prefere propor) sugere alterar,
 * incluir ou retirar uma cláusula; o Jurídico aceita ou recusa.
 * POST { tipo, bloco_id?, apos_bloco?, titulo_novo?, texto_novo?, motivo? }
 * PATCH { id, decisao: "aceitar" | "recusar" }
 */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]/sugestoes">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeAcompanhar(a)) return NextResponse.json({ error: "Sem acesso ao Jurídico." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  if (CONGELADOS.includes(d.status)) return NextResponse.json({ error: "O documento já foi enviado para assinatura." }, { status: 409 });
  const b = await request.json().catch(() => ({}));
  const tipo = String(b.tipo ?? "");
  if (!["alterar", "inserir", "remover"].includes(tipo)) return NextResponse.json({ error: "Tipo de sugestão inválido." }, { status: 400 });
  const bloco = typeof b.bloco_id === "string" ? d.blocos.find((x) => x.id === b.bloco_id) : undefined;
  if (tipo !== "inserir" && !bloco) return NextResponse.json({ error: "Cláusula não encontrada." }, { status: 404 });
  const tituloNovo = typeof b.titulo_novo === "string" ? b.titulo_novo.trim().slice(0, 300) : null;
  const textoNovo = typeof b.texto_novo === "string" ? b.texto_novo.replace(/\r\n/g, "\n").slice(0, 20_000) : null;
  if (tipo !== "remover" && !textoNovo?.trim() && !tituloNovo) return NextResponse.json({ error: "Escreva o texto sugerido." }, { status: 400 });
  if (tipo === "alterar" && bloco && (tituloNovo ?? bloco.titulo) === bloco.titulo && (textoNovo ?? bloco.texto) === bloco.texto)
    return NextResponse.json({ error: "Nada mudou na cláusula." }, { status: 400 });
  const admin = supabaseAdmin();
  const { error } = await admin.from("juridico_sugestoes").insert({
    documento_id: id, tipo, bloco_id: bloco?.id ?? null,
    apos_bloco: tipo === "inserir" && typeof b.apos_bloco === "string" && d.blocos.some((x) => x.id === b.apos_bloco) ? b.apos_bloco : null,
    titulo_antes: bloco?.titulo ?? null, texto_antes: bloco?.texto ?? null,
    titulo_novo: tipo === "remover" ? null : tituloNovo ?? bloco?.titulo ?? "", texto_novo: tipo === "remover" ? null : textoNovo ?? bloco?.texto ?? "",
    motivo: String(b.motivo ?? "").trim().slice(0, 1000) || null, por: a!.userId,
  });
  if (error) return NextResponse.json({ error: "Não foi possível registrar a sugestão." }, { status: 500 });
  if (!podeRedigir(a)) await avisarSetores(["juridico"], "info", `Sugestão em ${d.codigo}`, d.titulo, `/admin/juridico/editor/${id}`, `juridico_sugestao:${id}:${new Date().toISOString().slice(0, 13)}`);
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]/sugestoes">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico aceita ou recusa sugestões." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  if (CONGELADOS.includes(d.status)) return NextResponse.json({ error: "O documento já foi enviado para assinatura." }, { status: 409 });
  if (travadoPorOutro(d, a!.userId)) return NextResponse.json({ error: "Outra pessoa está editando agora; tente quando ela sair." }, { status: 409 });
  const b = await request.json().catch(() => ({}));
  if (typeof b.id !== "string" || !UUID.test(b.id) || !["aceitar", "recusar"].includes(b.decisao)) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  const admin = supabaseAdmin();
  const { data: s } = await admin.from("juridico_sugestoes").select("*").eq("id", b.id).eq("documento_id", id).eq("status", "pendente").maybeSingle();
  if (!s) return NextResponse.json({ error: "Sugestão não encontrada ou já decidida." }, { status: 404 });
  if (b.decisao === "aceitar") {
    let blocos = [...d.blocos];
    if (s.tipo === "alterar") {
      if (!blocos.some((x) => x.id === s.bloco_id)) return NextResponse.json({ error: "A cláusula não existe mais. Recuse a sugestão." }, { status: 409 });
      blocos = blocos.map((x) => (x.id === s.bloco_id ? { ...x, titulo: s.titulo_novo ?? x.titulo, texto: s.texto_novo ?? x.texto } : x));
    } else if (s.tipo === "remover") {
      blocos = blocos.filter((x) => x.id !== s.bloco_id);
    } else {
      const novo = { id: novoId(), titulo: s.titulo_novo ?? "", texto: s.texto_novo ?? "" };
      const i = s.apos_bloco ? blocos.findIndex((x) => x.id === s.apos_bloco) : -1;
      if (i >= 0) blocos.splice(i + 1, 0, novo); else blocos.push(novo);
    }
    const { error } = await admin.from("juridico_documentos").update({ blocos, atualizado_por: a!.userId }).eq("id", id);
    if (error) return NextResponse.json({ error: "Não foi possível aplicar." }, { status: 500 });
  }
  await admin.from("juridico_sugestoes").update({ status: b.decisao === "aceitar" ? "aceita" : "recusada", decidido_por: a!.userId, decidido_em: new Date().toISOString() }).eq("id", s.id);
  if (s.por && s.por !== a!.userId)
    await notificar(s.por, "info", `Sua sugestão em ${d.codigo} foi ${b.decisao === "aceitar" ? "aceita" : "recusada"}`, d.titulo, `/admin/juridico/editor/${id}`);
  return NextResponse.json({ ok: true });
}
