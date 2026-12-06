import { daCarteira, soCaptacoesProprias } from "@/lib/crm2/acesso-captacao";
import { ator, temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { ACEITA, conferirArquivo } from "@/lib/seguranca/arquivos";

/**
 * Fotos do imóvel pelo CRM versão 2 (como o envio de mídias da captação do
 * CRM antigo). Equipe de Operações, Marketing ou Comercial.
 *  POST   multipart "fotos" (uma ou várias)  → adiciona
 *  PATCH  { media_id, acao: "capa" }        → vira a capa
 *  DELETE { media_id }                      → remove
 */
const erro = (msg: string, status = 400) => Response.json({ error: msg }, { status });
const MAX_FOTOS = 40;

async function permitido(id: string) {
  const a = await ator();
  if (!a?.ehArini) return null;
  if (a.somenteLeitura || !temSetor(a, "operacoes", "marketing", "comercial", "administrativo", "captacao")) return null;
  if (soCaptacoesProprias(a.setores) && !a.setores.includes("marketing")) {
    const { data: imovel } = await supabaseAdmin().from("properties").select("created_by,captador_user_id").eq("id", id).maybeSingle();
    if (!imovel || !daCarteira(a.userId, imovel)) return null;
  }
  return a;
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const a = await permitido(id);
  if (!a) return erro("Sem permissão para mexer nas fotos.", 403);
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("properties").select("id").eq("id", id).maybeSingle();
  if (!p) return erro("Imóvel não encontrado.", 404);
  const form = await req.formData().catch(() => null);
  const fotos = (form?.getAll("fotos") ?? []).filter((f): f is File => f instanceof File);
  if (!fotos.length) return erro("Escolha pelo menos uma foto.");
  const { data: atuais } = await admin.from("property_media").select("ordem, capa").eq("property_id", id).eq("tipo", "foto");
  if ((atuais?.length ?? 0) + fotos.length > MAX_FOTOS) return erro(`Cada imóvel aceita até ${MAX_FOTOS} fotos.`);
  let ordem = Math.max(-1, ...(atuais ?? []).map((m) => Number(m.ordem))) + 1;
  let temCapa = (atuais ?? []).some((m) => m.capa);
  const falhas: string[] = [];
  for (const foto of fotos) {
    const c = await conferirArquivo(foto, ACEITA.imagem, 20 * 1024 * 1024);
    if (!c.ok) { falhas.push(c.erro); continue; }
    const path = `properties/${id}/${crypto.randomUUID()}.${c.arquivo.ext}`;
    const { error } = await admin.storage.from("media").upload(path, c.arquivo.bytes, { contentType: c.arquivo.contentType });
    if (error) { falhas.push(`${foto.name}: falha no envio.`); continue; }
    await admin.from("property_media").insert({ property_id: id, tipo: "foto", storage_path: path, ordem: ordem++, capa: !temCapa });
    temCapa = true;
  }
  await logAudit({ user_id: a.userId, acao: "crm2_fotos_enviadas", entidade: "properties", entidade_id: id, property_id: id, dados_depois: { enviadas: fotos.length - falhas.length } });
  return Response.json({ ok: falhas.length === 0, falhas });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const a = await permitido(id);
  if (!a) return erro("Sem permissão para mexer nas fotos.", 403);
  const b = await req.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const { data: m } = await admin.from("property_media").select("id").eq("id", b.media_id).eq("property_id", id).maybeSingle();
  if (!m) return erro("Foto não encontrada.", 404);
  await admin.from("property_media").update({ capa: false }).eq("property_id", id);
  await admin.from("property_media").update({ capa: true }).eq("id", m.id);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const a = await permitido(id);
  if (!a) return erro("Sem permissão para mexer nas fotos.", 403);
  const b = await req.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const { data: m } = await admin.from("property_media").select("id, storage_path, capa").eq("id", b.media_id).eq("property_id", id).maybeSingle();
  if (!m) return erro("Foto não encontrada.", 404);
  await admin.from("property_media").delete().eq("id", m.id);
  // a mesma foto pode servir às unidades de um prédio: só apaga o arquivo se ninguém mais usa
  const { count } = await admin.from("property_media").select("id", { count: "exact", head: true }).eq("storage_path", m.storage_path);
  if (!count) await admin.storage.from("media").remove([m.storage_path]);
  if (m.capa) {
    const { data: prox } = await admin.from("property_media").select("id").eq("property_id", id).eq("tipo", "foto").order("ordem").limit(1).maybeSingle();
    if (prox) await admin.from("property_media").update({ capa: true }).eq("id", prox.id);
  }
  await logAudit({ user_id: a.userId, acao: "crm2_foto_removida", entidade: "properties", entidade_id: id, property_id: id, dados_antes: { storage_path: m.storage_path } });
  return Response.json({ ok: true });
}
