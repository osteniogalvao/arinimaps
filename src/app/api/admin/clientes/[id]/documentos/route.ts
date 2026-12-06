import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { ACEITA, conferirArquivo } from "@/lib/seguranca/arquivos";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Contexto = RouteContext<"/api/admin/clientes/[id]/documentos">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const erro = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(req: Request, ctx: Contexto) {
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "juridico", "administrativo", "diretoria")) return erro("Sem acesso ao envio de documentos.", 403);
  const { id } = await ctx.params;
  if (!uuid.test(id)) return erro("Cliente inválido.", 400);
  const db = supabaseAdmin();
  const { data: pessoa, error: consulta } = await db.from("crm_clientes_equipe").select("id,nome,telefone").eq("id", id).maybeSingle();
  if (consulta) return erro("Falha ao consultar o cliente.", 503);
  if (!pessoa) return erro("Cliente não encontrado.", 404);
  const f = await req.formData().catch(() => null);
  const arquivo = f?.get("arquivo");
  if (!(arquivo instanceof File)) return erro("Selecione um arquivo.", 400);
  const valido = await conferirArquivo(arquivo, ACEITA.documento, 25 * 1024 * 1024);
  if (!valido.ok) return erro(valido.erro, 400);
  const tipo = String(f?.get("tipo") ?? "outro");
  if (!["documento_pessoal","comprovante_residencia","comprovante_renda","certidao","contrato","procuracao","outro"].includes(tipo)) return erro("Tipo de documento inválido.", 400);
  const doc = crypto.randomUUID(), path = `crm/clientes/${id}/${doc}.${valido.arquivo.ext}`;
  const docs = db.storage.from("docs");
  const { error: upload } = await docs.upload(path, valido.arquivo.bytes, { contentType: valido.arquivo.contentType, upsert: false });
  if (upload) return erro("Não foi possível guardar o arquivo.", 503);
  const { error } = await db.from("crm_documentos_clientes").insert({ id: doc, cliente_id: id, cliente_nome: pessoa.nome, cliente_telefone: pessoa.telefone,
    descricao: arquivo.name.slice(0, 180), tipo, status: "entregue", arquivo_privado: path, criado_por: a.userId });
  if (error) { await docs.remove([path]); return erro("Não foi possível registrar o documento.", 503); }
  await logAudit({ user_id: a.userId, acao: "cliente_documento_enviado", entidade: "crm_documentos_clientes", entidade_id: doc });
  return Response.json({ ok: true }, { status: 201 });
}

export async function GET(req: Request, ctx: Contexto) {
  const a = await ator();
  if (!temSetor(a, "juridico", "administrativo", "diretoria")) return erro("Sem acesso ao arquivo.", 403);
  const { id } = await ctx.params;
  const doc = new URL(req.url).searchParams.get("documento");
  if (!uuid.test(id) || !doc || !uuid.test(doc)) return erro("Documento inválido.", 400);
  const db = supabaseAdmin();
  const { data, error } = await db.from("crm_documentos_clientes").select("arquivo_privado").eq("id", doc).eq("cliente_id", id).maybeSingle();
  if (error) return erro("Falha ao consultar o documento.", 503);
  if (!data?.arquivo_privado?.startsWith(`crm/clientes/${id}/${doc}.`)) return erro("Arquivo indisponível.", 404);
  const { data: arquivo, error: assinatura } = await db.storage.from("docs").createSignedUrl(data.arquivo_privado, 60, { download: true });
  if (assinatura || !arquivo) return erro("Falha ao abrir o arquivo.", 503);
  return new Response(null, { status: 302, headers: { Location: arquivo.signedUrl, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

export async function PATCH(req: Request, ctx: Contexto) {
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "juridico", "administrativo", "diretoria")) return erro("Sem acesso para atualizar o documento.", 403);
  const { id } = await ctx.params;
  const body = await req.json().catch(() => null);
  const situacoes = ["pendente","entregue","assinado","cancelado"];
  if (!uuid.test(id) || !uuid.test(body?.documento??"") || !situacoes.includes(body.status) || !situacoes.includes(body.anterior)) return erro("Situação ou documento inválido.", 400);
  const { data, error } = await supabaseAdmin().from("crm_documentos_clientes").update({status:body.status}).eq("id",body.documento)
    .eq("cliente_id",id).eq("status",body.anterior).select("id").maybeSingle();
  if (error) return erro("Falha ao atualizar a situação.", 503);
  if (!data) return erro("O documento mudou. Atualize a página.", 409);
  await logAudit({user_id:a.userId,acao:"cliente_documento_situacao",entidade:"crm_documentos_clientes",entidade_id:data.id,dados_antes:{status:body.anterior},dados_depois:{status:body.status}});
  return Response.json({ok:true});
}
