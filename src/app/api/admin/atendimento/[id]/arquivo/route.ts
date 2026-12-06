import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { enviarMidiaNaConversa } from "@/lib/whatsapp/midia-saida";
import { MetaErro } from "@/lib/meta";
import { contatoSocial } from "@/lib/meta-mensagens";
import { limitar, respostaLimite } from "@/lib/seguranca/limite";
import { atorAtendimento, eventoAtendimento, falta0156, papelAtendimento, podeTriar, podeVer, type Conversa } from "@/lib/atendimento";
import { conferirTipoAnexo } from "@/lib/midia/tipo-anexo";
import { CorpoMuitoGrande, limitarFluxo } from "@/lib/seguranca/corpo-limitado";

/**
 * Anexar arquivo e mandar áudio gravado no Atendimento (o CRM da Arini Negócios
 * tinha os dois; auditoria de 01/12/2026). Recebe o arquivo em multipart,
 * guarda uma cópia privada no CRM e envia pelo WhatsApp.
 */
const UUID = /^[0-9a-f-]{36}$/i;
const LIMITE = 16 * 1024 * 1024; // limite de mídia do WhatsApp

export async function POST(request: Request, ctx: RouteContext<"/api/admin/atendimento/[id]/arquivo">) {
  const a = await atorAtendimento();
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

  let form: FormData;
  try {
    if (!request.body) throw new Error("Arquivo ausente.");
    form = await new Response(limitarFluxo(request.body, LIMITE + 128 * 1024), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData();
  } catch (e) {
    return NextResponse.json({ error: e instanceof CorpoMuitoGrande ? "O arquivo ultrapassa o limite de 16 MB." : "Não foi possível ler o arquivo." }, { status: e instanceof CorpoMuitoGrande ? 413 : 400 });
  }
  const arq = form?.get("arquivo");
  if (!(arq instanceof File) || !arq.size) return NextResponse.json({ error: "Escolha um arquivo." }, { status: 400 });
  if (arq.size > LIMITE) return NextResponse.json({ error: "Arquivo acima de 16 MB, o limite do WhatsApp." }, { status: 400 });
  const gravado = form?.get("gravado") === "1";
  const legenda = String(form?.get("legenda") ?? "").trim().slice(0, 1000);
  const dados = Buffer.from(await arq.arrayBuffer());
  const anexo = conferirTipoAnexo(dados, arq.type, gravado);
  if (!anexo) return NextResponse.json({ error: "O conteúdo do arquivo não corresponde ao formato informado ou a mídia está incompleta." }, { status: 400 });
  // A API de WhatsApp recebe as outras imagens e vídeos pelo transporte de documento.
  const documento = (anexo.tipo === "image" && !["image/jpeg", "image/png", "image/webp"].includes(anexo.mime)) ||
    (anexo.tipo === "video" && !["video/mp4", "video/3gpp"].includes(anexo.mime));
  const mime = documento ? "application/octet-stream" : anexo.mime;
  const tipo = documento ? "document" : anexo.tipo;
  const nome = (arq.name || `arquivo-${Date.now()}`).replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  const envioId = form?.get("envio_id");
  if (envioId && (typeof envioId !== "string" || !UUID.test(envioId))) return NextResponse.json({error:"Envio inválido."},{status:400});
  try {
    const r = await enviarMidiaNaConversa({id:typeof envioId==="string"?envioId:undefined,conversa:c.id,
      oportunidade:c.opportunity_id,autor:a.userId,telefone:c.telefone,dados,mime,tipo,nome,legenda});
    if (r.duplicada) return NextResponse.json({ok:true,id:r.id});
  } catch (e) {
    if(e instanceof MetaErro)return NextResponse.json({error:e.mensagem},{status:400});
    return NextResponse.json({error:e instanceof Error?e.message:"Falha ao enviar o arquivo."},{status:503});
  }
  const rotulo = tipo === "audio" ? "Áudio" : tipo === "image" ? "Foto" : tipo === "video" ? "Vídeo" : `Arquivo: ${nome}`;
  const agora = new Date().toISOString();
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
