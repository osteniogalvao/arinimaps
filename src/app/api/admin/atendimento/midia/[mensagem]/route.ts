import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { provedorWhatsapp } from "@/lib/meta";
import { atorAtendimento, papelAtendimento, podeVer, type Conversa } from "@/lib/atendimento";
import { guardarMidiaRecebida, lerMidiaGuardada, TIPOS_MIDIA } from "@/lib/whatsapp/midia";

/**
 * Foto, áudio, vídeo ou documento que o cliente mandou pelo WhatsApp, para a
 * conversa do Atendimento mostrar (áudio do Carlos, 01/12/2026). Mesma trava
 * da conversa: só quem pode ver a conversa vê a mídia.
 */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ID_EVOLUTION = /^[a-z0-9][a-z0-9_.:-]{0,254}$/i;
// o navegador só exibe na própria página o que é seguro; o resto baixa
const EXIBIVEL = /^(?:image\/(?:jpeg|png|webp|gif|avif)|audio\/[a-z0-9.+-]+|video\/(?:mp4|webm|3gpp|quicktime)|application\/pdf)(?:\s*;|$)/i;

// O player pode pedir o início, um trecho intermediário ou o final do arquivo.
function intervaloSimples(range: string | null, tamanho: number) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(range ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const inicio = m[1] ? Number(m[1]) : Math.max(0, tamanho - Number(m[2]));
  const fim = m[1] && m[2] ? Math.min(Number(m[2]), tamanho - 1) : tamanho - 1;
  return { inicio, fim };
}

export async function GET(request: Request, ctx: RouteContext<"/api/admin/atendimento/midia/[mensagem]">) {
  const { mensagem } = await ctx.params;
  const a = await atorAtendimento();
  if (!a?.ehArini) return NextResponse.json({ error: "Restrito à equipe." }, { status: 403 });
  if (!UUID.test(mensagem)) return NextResponse.json({ error: "Mensagem inválida." }, { status: 404 });
  const admin = supabaseAdmin();
  const { data: m } = await admin.from("atendimento_historico_mensagens").select("wa_id, telefone, tipo, direcao, conversa_id, canal, status, origem_dispositivo, instancia_dispositivo, copia_dispositivo_id").eq("id", mensagem).maybeSingle();
  if (!m?.conversa_id || ["apagada","deleted"].includes(m.status) || !["entrada", "saida"].includes(m.direcao) || !TIPOS_MIDIA.includes(m.tipo) || (m.canal && m.canal !== "whatsapp")) {
    return NextResponse.json({ error: "Sem mídia." }, { status: 404 });
  }
  const { data: c } = await admin.from("atendimento_conversas").select("setor, responsavel, fila_equipe_id, fila_caixa_id").eq("id", m.conversa_id).maybeSingle();
  if (!c || !podeVer(a, await papelAtendimento(a), c as Pick<Conversa, "setor" | "responsavel">)) {
    return NextResponse.json({ error: "Esta conversa é de outra fila." }, { status: 403 });
  }
  // A cópia privada usa o UUID local, inclusive nas mensagens importadas sem ID do WhatsApp.
  let f = await lerMidiaGuardada(mensagem).catch(() => null);
  if (!f && m.copia_dispositivo_id && m.copia_dispositivo_id !== mensagem) f = await lerMidiaGuardada(m.copia_dispositivo_id).catch(() => null);
  if (!f) {
    if (!m.wa_id || !ID_EVOLUTION.test(m.wa_id) || (!m.wa_id.startsWith("waL:") && (provedorWhatsapp() !== "evolution" || (m.origem_dispositivo && m.instancia_dispositivo !== process.env.EVOLUTION_INSTANCE)))) {
      const error = "Este anexo não está disponível no histórico desta conversa.";
      const options = { status: 404, headers: { "Cache-Control": "private, no-store", Vary: "Accept" } };
      if (request.headers.get("accept")?.includes("text/html")) return new Response(error, options);
      return NextResponse.json({ error }, options);
    }
    f = await guardarMidiaRecebida(m.copia_dispositivo_id || mensagem, m.wa_id, m.instancia_dispositivo || undefined, m.copia_dispositivo_id ? m.telefone : undefined);
    if (!f) return NextResponse.json({ error: "Não foi possível buscar o arquivo no WhatsApp." }, { status: 502 });
  }
  const exibe = EXIBIVEL.test(f.mimetype);
  const nome = f.nome.replace(/[^\w.\- ]+/g, "_");
  const total = f.dados.length;
  const headers = new Headers({
    "Content-Type": exibe ? f.mimetype : "application/octet-stream",
    "Content-Disposition": `${exibe ? "inline" : "attachment"}; filename="${nome}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Accept-Ranges": "bytes",
    "Content-Length": String(total),
  });
  const trecho = !request.headers.has("if-range") && intervaloSimples(request.headers.get("range"), total);
  if (!trecho) return new Response(new Uint8Array(f.dados), { headers });
  if (trecho.inicio > trecho.fim || trecho.inicio >= total) {
    headers.set("Content-Range", `bytes */${total}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${trecho.inicio}-${trecho.fim}/${total}`);
  headers.set("Content-Length", String(trecho.fim - trecho.inicio + 1));
  return new Response(new Uint8Array(f.dados.subarray(trecho.inicio, trecho.fim + 1)), { status: 206, headers });
}
