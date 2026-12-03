import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { ACEITA, conferirArquivo } from "@/lib/seguranca/arquivos";
import { DOC_STATUS_LABEL, MODO_LABEL } from "@/lib/juridico-setor";

/**
 * Arquivos das pastas do Jurídico: envio de vários de uma vez, modo
 * (Editável / Análise / Leitura), status, mover de pasta, lixeira e restaurar.
 * O original guardado nunca é alterado: trocar o arquivo = enviar outro.
 */
async function juridico() {
  const a = await ator();
  return temSetor(a, "juridico", "diretoria") ? a! : null;
}

export async function POST(request: Request) {
  const a = await juridico();
  if (!a) return NextResponse.json({ error: "Só o Jurídico envia arquivos às pastas." }, { status: 403 });
  const form = await request.formData();
  const pasta = String(form.get("pasta_id") ?? "") || null;
  const modo = String(form.get("modo") ?? "leitura");
  if (!MODO_LABEL[modo as keyof typeof MODO_LABEL]) return NextResponse.json({ error: "Modo inválido." }, { status: 400 });
  const arquivos = form.getAll("arquivos").filter((f): f is File => f instanceof File);
  if (!arquivos.length) return NextResponse.json({ error: "Escolha os arquivos." }, { status: 400 });
  if (arquivos.length > 20) return NextResponse.json({ error: "Envie até 20 arquivos por vez." }, { status: 400 });
  const admin = supabaseAdmin();
  const erros: string[] = [];
  let ok = 0;
  for (const f of arquivos) {
    const conf = await conferirArquivo(f, ACEITA.documento, 25 * 1024 * 1024);
    if (!conf.ok) { erros.push(conf.erro); continue; }
    const path = `juridico/pastas/${crypto.randomUUID()}.${conf.arquivo.ext}`;
    const up = await admin.storage.from("docs").upload(path, conf.arquivo.bytes, { contentType: conf.arquivo.contentType });
    if (up.error) { erros.push(`${f.name}: ${up.error.message}`); continue; }
    const { error } = await admin.from("juridico_arquivos").insert({
      pasta_id: pasta, nome: f.name.slice(0, 200), storage_path: path, mime: conf.arquivo.contentType, tamanho: f.size,
      modo, status: modo === "editavel" ? "rascunho" : "recebido", enviado_por: a.userId,
    });
    if (error) { erros.push(`${f.name}: não foi possível registrar.`); continue; }
    ok++;
  }
  if (ok) await logAudit({ user_id: a.userId, acao: "juridico_arquivos_enviados", entidade: "juridico_arquivos", dados_depois: { pasta, quantidade: ok } });
  return NextResponse.json({ ok: ok > 0, enviados: ok, erros }, { status: ok ? 200 : 400 });
}

export async function PATCH(request: Request) {
  const a = await juridico();
  if (!a) return NextResponse.json({ error: "Só o Jurídico mexe nos arquivos." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const muda: Record<string, unknown> = {};
  if (b.restaurar === true) { muda.apagado_em = null; muda.apagado_por = null; }
  if (b.pasta_id !== undefined) muda.pasta_id = b.pasta_id || null;
  if (b.modo !== undefined) { if (!MODO_LABEL[b.modo as keyof typeof MODO_LABEL]) return NextResponse.json({ error: "Modo inválido." }, { status: 400 }); muda.modo = b.modo; }
  if (b.status !== undefined) { if (!DOC_STATUS_LABEL[b.status]) return NextResponse.json({ error: "Status inválido." }, { status: 400 }); muda.status = b.status; }
  if (typeof b.nome === "string" && b.nome.trim()) muda.nome = b.nome.trim().slice(0, 200);
  if (!Object.keys(muda).length) return NextResponse.json({ ok: true });
  const { error } = await supabaseAdmin().from("juridico_arquivos").update(muda).eq("id", String(b.id ?? ""));
  if (error) return NextResponse.json({ error: "Não foi possível salvar." }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const a = await juridico();
  if (!a) return NextResponse.json({ error: "Só o Jurídico mexe nos arquivos." }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  await supabaseAdmin().from("juridico_arquivos").update({ apagado_em: new Date().toISOString(), apagado_por: a.userId }).eq("id", id);
  await logAudit({ user_id: a.userId, acao: "juridico_arquivo_lixeira", entidade: "juridico_arquivos", entidade_id: id });
  return NextResponse.json({ ok: true });
}
