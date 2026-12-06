import { logAudit } from "@/lib/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { limitar, respostaLimite } from "@/lib/seguranca/limite";
import { celulaCsv } from "@/lib/crm-comercial";
import { filtroVisivel, atorAtendimento, canalDoContatoRotulo, contatoRotulo, nomeSetor, papelAtendimento } from "@/lib/atendimento";
import { periodoRelatorio } from "@/lib/atendimento-periodo";

const STATUS: Record<string, string> = { aberta: "Aberta", pendente: "Aguardando cliente", resolvida: "Resolvida" };
const quando = (d: string | null) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

/**
 * Planilha (CSV) das conversas do período do relatório, uma por linha, com a
 * primeira resposta da equipe (como o "exportar" dos relatórios do
 * atendimento da Arini Negócios). Recepção e Diretoria.
 */
export async function GET(request: Request) {
  const a = await atorAtendimento();
  const papel=a?await papelAtendimento(a):"atendente";
  if (!a?.ehArini || papel === "atendente") return new Response("Restrito à recepção e à Diretoria.", { status: 403 });
  const limite = await limitar(`atendimento:exportar:${a.userId}`, 10, 600);
  if (!limite.permitido) return respostaLimite(limite, "exportação");
  const q = Object.fromEntries(new URL(request.url).searchParams);
  const p = periodoRelatorio(q);
  const ate = p.ate ?? new Date(Date.now() + 60_000).toISOString();
  const admin = supabaseAdmin();
  let consulta = admin.from("atendimento_conversas")
    .select("id, codigo, telefone, nome, setor, responsavel, status, etiquetas, created_at, resolvida_em, ultima_mensagem_em");
  const escopo=filtroVisivel(a,papel);if(escopo)consulta=consulta.or(escopo);
  const {data,error}=await consulta.gte("created_at", p.desde).lt("created_at", ate).order("created_at").limit(10000);
  if (error) return new Response("Falha ao ler as conversas.", { status: 503 });
  const conversas = data ?? [];

  // primeira mensagem do cliente e primeira resposta de alguém da equipe
  const primeira = new Map<string, { entrada?: string; resposta?: string }>();
  const ids = conversas.map((c) => c.id as string);
  for (let i = 0; i < ids.length; i += 200) {
    const { data: msgs } = await admin.from("whatsapp_mensagens").select("conversa_id, direcao, enviado_por, created_at")
      .in("conversa_id", ids.slice(i, i + 200)).order("created_at").limit(20000);
    for (const m of msgs ?? []) {
      const x = primeira.get(m.conversa_id) ?? {};
      if (m.direcao === "entrada") x.entrada ??= m.created_at;
      else if (m.enviado_por && x.entrada) x.resposta ??= m.created_at;
      primeira.set(m.conversa_id, x);
    }
  }
  const { data: equipe } = await admin.from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]);
  const nome = new Map((equipe ?? []).map((m) => [m.user_id as string, (m.nome as string) || ""]));

  const cab = ["Conversa", "Contato", "Telefone/conta", "Canal", "Setor", "Responsável", "Situação", "Etiquetas", "Aberta em",
    "1ª resposta (min)", "Resolvida em", "Última mensagem"];
  const linhas = conversas.map((c) => {
    const x = primeira.get(c.id as string);
    const min = x?.entrada && x.resposta ? Math.round((Date.parse(x.resposta) - Date.parse(x.entrada)) / 60000) : "";
    return [c.codigo, c.nome || contatoRotulo(c.telefone as string), c.telefone, canalDoContatoRotulo(c.telefone as string), nomeSetor(c.setor as string | null),
      c.responsavel ? nome.get(c.responsavel as string) ?? "" : "", STATUS[c.status as string] ?? c.status, ((c.etiquetas as string[]) ?? []).join(" | "),
      quando(c.created_at as string), min, quando(c.resolvida_em as string | null), quando(c.ultima_mensagem_em as string)].map(celulaCsv).join(";");
  });
  await logAudit({ user_id: a.userId, acao: "atendimento_exportado", entidade: "atendimento_conversas", dados_depois: { linhas: linhas.length, periodo: p.rotulo } });
  return new Response("﻿" + [cab.join(";"), ...linhas].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="atendimento-${p.id === "personalizado" ? `${p.de}_${p.fim}` : p.id}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
