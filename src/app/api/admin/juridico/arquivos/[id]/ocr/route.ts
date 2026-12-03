import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { limitar } from "@/lib/seguranca/limite";
import { lerTexto } from "@/lib/juridico-leitura";

export const maxDuration = 180;

/** Lê o texto do arquivo (OCR) e guarda para a busca por conteúdo. */
export async function POST(_: Request, ctx: RouteContext<"/api/admin/juridico/arquivos/[id]/ocr">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!temSetor(a, "juridico", "diretoria")) return NextResponse.json({ error: "Só o Jurídico." }, { status: 403 });
  const lim = await limitar(`juridico-ocr:${a!.userId}`, 60, 3600);
  if (!lim.permitido) return NextResponse.json({ error: "Muitas leituras nesta hora. Tente mais tarde." }, { status: 429 });
  const admin = supabaseAdmin();
  const { data: arq, error } = await admin.from("juridico_arquivos").select("id, nome, storage_path, mime").eq("id", id).is("apagado_em", null).maybeSingle();
  if (error?.code === "42703") return NextResponse.json({ error: "Rode a migration 0189 para ler o texto dos arquivos." }, { status: 400 });
  if (!arq) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  const dl = await admin.storage.from("docs").download(arq.storage_path);
  if (dl.error || !dl.data) return NextResponse.json({ error: "Não foi possível abrir o arquivo." }, { status: 500 });
  const lido = await lerTexto(new Uint8Array(await dl.data.arrayBuffer()), arq.mime ?? dl.data.type, arq.nome);
  const agora = new Date().toISOString();
  if (!lido.ok) {
    await admin.from("juridico_arquivos").update({ ocr_erro: lido.erro, ocr_em: agora }).eq("id", id);
    return NextResponse.json({ error: lido.erro }, { status: 400 });
  }
  await admin.from("juridico_arquivos").update({ texto_ocr: lido.texto.slice(0, 500_000), ocr_em: agora, ocr_erro: null }).eq("id", id);
  return NextResponse.json({ ok: true, caracteres: lido.texto.length, cortado: lido.cortado });
}
