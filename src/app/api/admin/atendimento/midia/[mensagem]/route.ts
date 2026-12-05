import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { provedorWhatsapp } from "@/lib/meta";
import { papelAtendimento, podeVer, type Conversa } from "@/lib/atendimento";
import { guardarMidiaRecebida, lerMidiaGuardada, TIPOS_MIDIA } from "@/lib/whatsapp/midia";

/**
 * Foto, áudio, vídeo ou documento que o cliente mandou pelo WhatsApp, para a
 * conversa do Atendimento mostrar (áudio do Carlos, 01/12/2026). Mesma trava
 * da conversa: só quem pode ver a conversa vê a mídia.
 */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ID_EVOLUTION = /^[a-z0-9][a-z0-9_.:-]{0,254}$/i;
// o navegador só exibe na própria página o que é seguro; o resto baixa
const EXIBIVEL = /^(image\/(jpeg|png|webp|gif)|audio\/|video\/(mp4|webm|3gpp)|application\/pdf)/;

export async function GET(request: Request, ctx: RouteContext<"/api/admin/atendimento/midia/[mensagem]">) {
  const { mensagem } = await ctx.params;
  const a = await ator();
  if (!a?.ehArini) return NextResponse.json({ error: "Restrito à equipe." }, { status: 403 });
  if (!UUID.test(mensagem)) return NextResponse.json({ error: "Mensagem inválida." }, { status: 404 });
  const admin = supabaseAdmin();
  const { data: m } = await admin.from("whatsapp_mensagens").select("wa_id, tipo, direcao, conversa_id, canal, status").eq("id", mensagem).maybeSingle();
  if (!m?.conversa_id || m.status === "apagada" || !["entrada", "saida"].includes(m.direcao) || !TIPOS_MIDIA.includes(m.tipo) || (m.canal && m.canal !== "whatsapp")) {
    return NextResponse.json({ error: "Sem mídia." }, { status: 404 });
  }
  const { data: c } = await admin.from("atendimento_conversas").select("setor, responsavel").eq("id", m.conversa_id).maybeSingle();
  if (!c || !podeVer(a, await papelAtendimento(a), c as Pick<Conversa, "setor" | "responsavel">)) {
    return NextResponse.json({ error: "Esta conversa é de outra fila." }, { status: 403 });
  }
  // A cópia privada usa o UUID local, inclusive nas mensagens importadas sem ID do WhatsApp.
  let f = await lerMidiaGuardada(mensagem).catch(() => null);
  if (!f) {
    if (!m.wa_id || !ID_EVOLUTION.test(m.wa_id) || provedorWhatsapp() !== "evolution") {
      const error = "Este anexo não está disponível no histórico desta conversa.";
      const options = { status: 404, headers: { "Cache-Control": "private, no-store", Vary: "Accept" } };
      if (request.headers.get("accept")?.includes("text/html")) return new Response(error, options);
      return NextResponse.json({ error }, options);
    }
    f = await guardarMidiaRecebida(mensagem, m.wa_id);
    if (!f) return NextResponse.json({ error: "Não foi possível buscar o arquivo no WhatsApp." }, { status: 502 });
  }
  const exibe = EXIBIVEL.test(f.mimetype);
  const nome = f.nome.replace(/[^\w.\- ]+/g, "_");
  return new Response(new Uint8Array(f.dados), {
    headers: {
      "Content-Type": exibe ? f.mimetype : "application/octet-stream",
      "Content-Disposition": `${exibe ? "inline" : "attachment"}; filename="${nome}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
