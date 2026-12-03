import { NextResponse } from "next/server";
import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { blocosPreenchidos, gerarPdf, gerarWord, lerDocumento, podeAcompanhar, valoresDoDocumento } from "@/lib/juridico-editor-servidor";

/** Baixa o documento como está agora: ?formato=pdf (padrão) ou ?formato=word. Campo sem valor sai como [Nome do campo]. */
export async function GET(request: Request, ctx: RouteContext<"/api/admin/juridico/documentos/[id]/exportar">) {
  const { id } = await ctx.params;
  const a = await ator();
  if (!podeAcompanhar(a)) return NextResponse.json({ error: "Sem acesso ao Jurídico." }, { status: 403 });
  const d = await lerDocumento(id);
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  const blocos = blocosPreenchidos(d.blocos, await valoresDoDocumento(d));
  const word = new URL(request.url).searchParams.get("formato") === "word";
  const nome = `${d.codigo} ${d.titulo}`.replace(/[^\p{L}\p{N} ._-]+/gu, "").slice(0, 120);
  await logAudit({ user_id: a!.userId, acao: "juridico_documento_exportado", entidade: "juridico_documentos", entidade_id: id, dados_depois: { formato: word ? "word" : "pdf" } });
  if (word) {
    return new NextResponse(gerarWord(d.titulo, blocos), {
      headers: { "Content-Type": "application/msword; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(nome)}.doc`, "Cache-Control": "no-store" },
    });
  }
  const pdf = await gerarPdf(d.titulo, d.codigo, blocos);
  return new NextResponse(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nome)}.pdf`, "Cache-Control": "no-store" },
  });
}
