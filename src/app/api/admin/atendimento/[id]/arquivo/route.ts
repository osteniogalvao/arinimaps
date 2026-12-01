import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { enviarArquivoWhatsapp, MetaErro } from "@/lib/meta";
import { contatoSocial } from "@/lib/meta-mensagens";
import { limitar, respostaLimite } from "@/lib/seguranca/limite";
import { eventoAtendimento, falta0156, papelAtendimento, podeTriar, podeVer, type Conversa } from "@/lib/atendimento";

/**
 * Anexar arquivo e mandar áudio gravado no Atendimento (o CRM da Arini Negócios
 * tinha os dois; auditoria de 01/12/2026). Recebe o arquivo em multipart,
 * manda pelo WhatsApp (Evolution) e registra a mensagem na conversa. O arquivo
 * não fica guardado na ARINI: a conversa mostra o que a Evolution guardou.
 */
const UUID = /^[0-9a-f-]{36}$/i;
const LIMITE = 16 * 1024 * 1024; // limite de mídia do WhatsApp

function tipoDe(mime: string, gravado: boolean): "image" | "video" | "audio" | "document" {
  if (gravado || /^audio\//.test(mime)) return "audio";
  if (/^image\/(jpeg|png|webp)$/.test(mime)) return "image";
  if (/^video\/(mp4|3gpp)$/.test(mime)) return "video";
  return "document";
}

export async function POST(request: Request, ctx: RouteContext<"/api/admin/atendimento/[id]/arquivo">) {
  const a = await ator();
  if (!a?.ehArini) return NextResponse.json({ error: "Restrito à equipe." }, { status: 403 });
  if (a.somenteLeitura) return NextResponse.json({ error: "Acesso só de leitura." }, { status: 403 });
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Conversa inválida." }, { status: 404 });
  const admin = supabaseAdmin();
  const { data, error } = await admin.from("atendimento_conversas").select("*").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: falta0156(error.message) ? "Falta rodar a migration 0156 (Atendimento)." : "Falha ao carregar a conversa." }, { status: 503 });
  if (!data) return NextResponse.json({ error: "Conversa não encontrada." }, { status: 404 });
  const c = data as Conversa;
  const papel = await papelAtendimento(a);
  if (!podeVer(a, papel, c)) return NextResponse.json({ error: "Esta conversa é de outra fila." }, { status: 403 });
  if (!c.setor && !c.responsavel && !podeTriar(papel)) return NextResponse.json({ error: "Conversa ainda na caixa central." }, { status: 403 });
  if (contatoSocial(c.telefone)) {
    return NextResponse.json({ error: "Arquivo só pode ser enviado em conversa de WhatsApp." }, { status: 400 });
  }
  const limite = await limitar("atendimento:" + a.userId, 60, 600);
  if (!limite.permitido) return respostaLimite(limite, "mensagens");

  const form = await request.formData().catch(() => null);
  const arq = form?.get("arquivo");
  if (!(arq instanceof File) || !arq.size) return NextResponse.json({ error: "Escolha um arquivo." }, { status: 400 });
  if (arq.size > LIMITE) return NextResponse.json({ error: "Arquivo acima de 16 MB, o limite do WhatsApp." }, { status: 400 });
  const gravado = form?.get("gravado") === "1";
  const legenda = String(form?.get("legenda") ?? "").trim().slice(0, 1000);
  const mime = (arq.type || "application/octet-stream").split(";")[0].trim().toLowerCase();
  const tipo = tipoDe(mime, gravado);
  const nome = (arq.name || `arquivo-${Date.now()}`).replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  const base64 = Buffer.from(await arq.arrayBuffer()).toString("base64");

  let waId: string;
  try {
    waId = await enviarArquivoWhatsapp(c.telefone, { tipo, base64, mimetype: mime, nome, legenda: tipo === "audio" ? undefined : legenda });
  } catch (e) {
    if (e instanceof MetaErro) return NextResponse.json({ error: e.mensagem }, { status: 400 });
    console.error("atendimento arquivo:", e);
    return NextResponse.json({ error: "Falha ao enviar o arquivo." }, { status: 500 });
  }

  const rotulo = tipo === "audio" ? "Áudio" : tipo === "image" ? "Foto" : tipo === "video" ? "Vídeo" : `Arquivo: ${nome}`;
  const texto = tipo === "audio" ? "[audio]" : legenda ? `${legenda}` : `[${tipo}]`;
  const agora = new Date().toISOString();
  const { error: e2 } = await admin.from("whatsapp_mensagens").insert({
    wa_id: waId, telefone: c.telefone, direcao: "saida", tipo, texto: tipo === "document" && !legenda ? `[document] ${nome}` : texto,
    conversa_id: c.id, opportunity_id: c.opportunity_id, enviado_por: a.userId, status: "sent",
  });
  if (e2) return NextResponse.json({ error: "O WhatsApp aceitou o arquivo, mas o registro local falhou. Confira antes de reenviar." }, { status: 503 });
  const mud: Record<string, unknown> = { ultima_saida_em: agora, ultima_mensagem_em: agora, ultimo_texto: rotulo.slice(0, 300), nao_lidas: 0 };
  if (!c.responsavel) mud.responsavel = a.userId;
  if (c.status === "resolvida") { mud.status = "aberta"; mud.resolvida_em = null; }
  await admin.from("atendimento_conversas").update(mud).eq("id", c.id);
  if (!c.responsavel) await eventoAtendimento({ conversa_id: c.id, acao: "assumir", autor: a.userId, para_user: a.userId, de_setor: c.setor, para_setor: c.setor, texto: "Assumiu ao responder." });
  if (c.opportunity_id) {
    await admin.from("opportunity_events").insert({ opportunity_id: c.opportunity_id, tipo: "contato", descricao: `WhatsApp enviado: ${rotulo}`, autor: a.userId });
  }
  await logAudit({ user_id: a.userId, acao: "atendimento_arquivo", entidade: "atendimento_conversas", entidade_id: c.id });
  return NextResponse.json({ ok: true });
}
