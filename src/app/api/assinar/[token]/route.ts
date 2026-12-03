import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ipDoPedido, limitar } from "@/lib/seguranca/limite";
import { cifrar, decifrar } from "@/lib/seguranca/cripto";
import { notificar } from "@/lib/notificacoes";
import { normalizarNome, soDigitos } from "@/lib/juridico-editor";
import { concluirAssinatura } from "@/lib/juridico-editor-servidor";

export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function lerPeloToken(token: string) {
  if (!UUID.test(token)) return null;
  const admin = supabaseAdmin();
  const { data: s } = await admin.from("juridico_signatarios").select("id, assinatura_id, nome, cpf, status").eq("token", token).maybeSingle();
  if (!s) return null;
  const { data: env } = await admin.from("juridico_assinaturas").select("id, titulo, status, pdf_path, pdf_hash, final_path, prazo, criado_por, documento_id").eq("id", s.assinatura_id).maybeSingle();
  return env ? { s, env } : null;
}

/** PDF para o signatário conferir: o enviado ou, depois de todos assinarem, o assinado (?final=1). */
export async function GET(request: Request, ctx: RouteContext<"/api/assinar/[token]">) {
  const { token } = await ctx.params;
  const r = await lerPeloToken(token);
  if (!r || r.env.status === "cancelada") return NextResponse.json({ error: "Link inválido ou cancelado." }, { status: 404 });
  const final = new URL(request.url).searchParams.get("final") === "1" && r.env.final_path;
  const dl = await supabaseAdmin().storage.from("docs").download(final ? r.env.final_path! : r.env.pdf_path!);
  if (dl.error || !dl.data) return NextResponse.json({ error: "Documento indisponível." }, { status: 500 });
  return new NextResponse(Buffer.from(await dl.data.arrayBuffer()), {
    headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(`${r.env.titulo}${final ? " (assinado)" : ""}`.slice(0, 100))}.pdf`,
    },
  });
}

/** POST { acao: "assinar", nome, cpf, aceite: true, hash } ou { acao: "recusar", motivo }. */
export async function POST(request: Request, ctx: RouteContext<"/api/assinar/[token]">) {
  const { token } = await ctx.params;
  const ip = ipDoPedido(request);
  const lim = await limitar(`assinar:${ip}`, 20, 600);
  if (!lim.permitido) return NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos." }, { status: 429 });
  const r = await lerPeloToken(token);
  if (!r) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  const { s, env } = r;
  if (env.status !== "aberta") return NextResponse.json({ error: env.status === "concluida" ? "Este documento já foi assinado por todos." : "Este envio foi cancelado pela Arini." }, { status: 409 });
  if (s.status === "assinou" || s.status === "recusou") return NextResponse.json({ error: "Você já respondeu a este documento." }, { status: 409 });
  if (env.prazo && new Date().toISOString().slice(0, 10) > env.prazo) return NextResponse.json({ error: "O prazo para assinar terminou. Fale com a Arini." }, { status: 409 });
  const b = await request.json().catch(() => ({}));
  const admin = supabaseAdmin();
  const agente = request.headers.get("user-agent")?.slice(0, 300) ?? null;

  if (b.acao === "recusar") {
    const motivo = String(b.motivo ?? "").trim().slice(0, 1000);
    if (motivo.length < 3) return NextResponse.json({ error: "Conte o motivo da recusa." }, { status: 400 });
    await admin.from("juridico_signatarios").update({ status: "recusou", recusado_em: new Date().toISOString(), motivo, ip, agente }).eq("id", s.id).in("status", ["pendente", "visualizou"]);
    await notificar(env.criado_por, "critico", `${s.nome} recusou assinar`, `${env.titulo}: ${motivo}`, "/admin/juridico/assinaturas", `juridico_recusa:${s.id}`);
    return NextResponse.json({ ok: true });
  }
  if (b.acao !== "assinar") return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  if (b.aceite !== true) return NextResponse.json({ error: "Marque que leu e concorda com o documento." }, { status: 400 });
  if (String(b.hash ?? "") !== env.pdf_hash) return NextResponse.json({ error: "O documento mudou desde que você abriu a página. Recarregue e confira de novo." }, { status: 409 });
  const nome = String(b.nome ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
  const cpf = soDigitos(b.cpf);
  if (normalizarNome(nome) !== normalizarNome(s.nome) || cpf !== soDigitos(decifrar(s.cpf))) {
    // conta tentativa errada à parte, para travar quem tenta adivinhar
    const erros = await limitar(`assinar-erro:${s.id}`, 8, 3600);
    if (!erros.permitido) return NextResponse.json({ error: "Muitas tentativas com dados errados. Fale com a Arini." }, { status: 429 });
    return NextResponse.json({ error: "Nome ou CPF não conferem com o cadastro deste envio. Digite o nome completo, como no documento." }, { status: 400 });
  }
  const { data: ok } = await admin.from("juridico_signatarios").update({
    status: "assinou", assinado_em: new Date().toISOString(), nome_digitado: nome, cpf_digitado: cifrar(cpf) ?? cpf,
    hash_conferido: env.pdf_hash, ip, agente,
  }).eq("id", s.id).in("status", ["pendente", "visualizou"]).select("id");
  if (!ok?.length) return NextResponse.json({ error: "Você já respondeu a este documento." }, { status: 409 });
  await concluirAssinatura(env.id);
  const { data: depois } = await admin.from("juridico_assinaturas").select("status").eq("id", env.id).maybeSingle();
  if (depois?.status !== "concluida")
    await notificar(env.criado_por, "info", `${s.nome} assinou`, env.titulo, "/admin/juridico/assinaturas", `juridico_assinou:${s.id}`);
  return NextResponse.json({ ok: true, concluida: depois?.status === "concluida" });
}
