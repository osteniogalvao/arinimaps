import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enviarPeloCanal } from "@/lib/meta-mensagens";
import { limitarEmMemoria } from "@/lib/geo/limiteMemoria";
import { ipDoPedido, respostaLimite } from "@/lib/seguranca/limite";
import { ETIQUETA_SEM_CAMPANHAS, horarioDeDisparo, personalizar, RODAPE_DISPARO } from "@/lib/atendimento-campanhas";

/**
 * Envio das campanhas de disparo (0182), chamado pelo worker junto com os
 * avisos (a cada poucos minutos). Vai devagar de propósito, para o WhatsApp
 * não bloquear o número: só em horário comercial, poucas mensagens por rodada
 * com pausa entre elas, limite por dia em cada campanha e no máximo uma
 * campanha por contato a cada 24 h.
 */
export const maxDuration = 85;
const POR_RODADA = 12;
const pausa = () => new Promise((r) => setTimeout(r, 3500 + Math.random() * 3500));

function autorizado(request: Request) {
  const segredo = Buffer.from(process.env.SAUDE_TOKEN ?? ""), recebido = Buffer.from(request.headers.get("x-saude-token") ?? "");
  return segredo.length > 0 && segredo.length === recebido.length && timingSafeEqual(segredo, recebido);
}

/** Início do dia de hoje em Brasília, em ISO. */
function inicioDoDia() {
  const sp = new Date().toLocaleString("en-CA", { timeZone: "America/Sao_Paulo", hour12: false }).slice(0, 10);
  return new Date(sp + "T00:00:00-03:00").toISOString();
}

export async function POST(request: Request) {
  if (!autorizado(request)) {
    const limite = limitarEmMemoria("campanhas:negado:" + ipDoPedido(request), 20, 60);
    if (!limite.permitido) return respostaLimite(limite, "autenticação do worker");
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const {entregarSaidasDeRegras}=await import("@/lib/atendimento-regra-saidas");
  await entregarSaidasDeRegras();
  if (!horarioDeDisparo()) return NextResponse.json({ enviados: 0, motivo: "fora do horário" });
  const db = supabaseAdmin(), agora = new Date().toISOString(), inicio = Date.now();

  // agendadas cuja hora chegou passam a enviar
  const ag = await db.from("atendimento_campanhas").update({ status: "enviando", updated_at: agora })
    .eq("tipo", "disparo").eq("status", "agendada").or(`agendado_para.is.null,agendado_para.lte.${agora}`);
  if (ag.error) return NextResponse.json({ error: /42P01|does not exist/.test(ag.error.message) ? "falta 0182" : "falha" }, { status: 200 });

  const { data: campanhas } = await db.from("atendimento_campanhas")
    .select("id, mensagem, limite_dia, enviados, falhas").eq("tipo", "disparo").eq("status", "enviando").order("created_at").limit(3);
  let enviados = 0, falhas = 0, rodada = 0;
  const hoje = inicioDoDia(), ontem = new Date(Date.now() - 86_400_000).toISOString();

  for (const c of campanhas ?? []) {
    const { count: hojeJa, error: erroLimite } = await db.from("atendimento_campanha_alvos").select("id", { count: "exact", head: true })
      .eq("campanha_id", c.id).eq("status", "enviado").gte("enviado_em", hoje);
    if (erroLimite) continue;
    let resta = Math.max(0, c.limite_dia - (hojeJa ?? 0));
    let ok = 0, ruim = 0;
    while (resta > 0 && rodada < POR_RODADA && Date.now() - inicio < 70_000) {
      const { data: r, error: erroReserva } = await db.rpc("fn_campanha_reservar", { p_campanha: c.id });
      if (erroReserva) break;
      const alvo = (r as { alvo: string; telefone: string; nome: string | null }[] | null)?.[0];
      if (!alvo) {
        await db.from("atendimento_campanhas").update({ status: "concluida", updated_at: new Date().toISOString() }).eq("id", c.id).eq("status", "enviando");
        break;
      }
      const marcar = (status: string, erro: string | null) =>
        db.from("atendimento_campanha_alvos").update({ status, erro, enviado_em: status === "enviado" ? new Date().toISOString() : null }).eq("id", alvo.alvo);
      // pediu para sair depois de a lista ser montada, ou já recebeu campanha nas últimas 24 h
      if (rodada > 0) await pausa();
      const [contato, bloqueio] = await Promise.all([
        db.from("atendimento_conversas").select("id, etiquetas").eq("telefone", alvo.telefone).maybeSingle(),
        db.from("atendimento_bloqueados").select("telefone").eq("telefone", alvo.telefone).maybeSingle(),
      ]);
      if (contato.error || bloqueio.error) { await marcar("pendente", null); break; }
      if (bloqueio.data || !contato.data) { await marcar("pulado", "contato bloqueado ou indisponível"); continue; }
      const conversa = contato.data;
      if ((conversa?.etiquetas ?? []).includes(ETIQUETA_SEM_CAMPANHAS)) { await marcar("pulado", "pediu para não receber"); continue; }
      const { count: recente, error: erroRecente } = await db.from("atendimento_campanha_alvos").select("id", { count: "exact", head: true })
        .eq("telefone", alvo.telefone).eq("status", "enviado").gte("enviado_em", ontem);
      if (erroRecente) { await marcar("pendente", null); break; }
      if (recente) { await marcar("pulado", "já recebeu campanha nas últimas 24 h"); continue; }

      rodada++;
      const texto = personalizar(c.mensagem, alvo.nome) + RODAPE_DISPARO;
      try {
        const waId = await enviarPeloCanal(alvo.telefone, texto);
        await marcar("enviado", null);
        ok++; resta--;
        const quando = new Date().toISOString();
        await db.from("whatsapp_mensagens").insert({ wa_id: waId || null, telefone: alvo.telefone, direcao: "saida", texto, conversa_id: conversa?.id ?? null, status: "sent" });
        if (conversa?.id) await db.from("atendimento_conversas").update({ ultima_saida_em: quando, ultima_mensagem_em: quando, ultimo_texto: texto.slice(0, 300) }).eq("id", conversa.id);
      } catch (e) {
        await marcar("falha", (e instanceof Error ? e.message : "falha no envio").slice(0, 200));
        ruim++;
      }
    }
    if (ok || ruim) {
      await db.from("atendimento_campanhas").update({ enviados: c.enviados + ok, falhas: c.falhas + ruim, ultimo_envio_em: new Date().toISOString() }).eq("id", c.id);
      enviados += ok; falhas += ruim;
    }
    if (rodada >= POR_RODADA) break;
  }
  return NextResponse.json({ enviados, falhas });
}
