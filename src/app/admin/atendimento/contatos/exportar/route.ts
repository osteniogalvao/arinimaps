import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { limitar, respostaLimite } from "@/lib/seguranca/limite";
import { celulaCsv } from "@/lib/crm-comercial";
import { papelAtendimento } from "@/lib/atendimento";
import { canalDoContatoRotulo, contatoRotulo, nomeSetor, PERFIL_LABEL, STATUS_LABEL } from "@/lib/atendimento-rotulos";
import { filtroContatos, lerContatos } from "@/lib/atendimento-contatos";

/** Planilha (CSV) dos contatos do atendimento, com os mesmos filtros da tela. */
export async function GET(request: Request) {
  const a = await ator();
  if (!a?.ehArini) return new Response("Restrito à equipe.", { status: 403 });
  const limite = await limitar(`atendimento:contatos:${a.userId}`, 10, 600);
  if (!limite.permitido) return respostaLimite(limite, "exportação");
  const papel = await papelAtendimento(a);
  const { contatos, error } = await lerContatos(a, papel, filtroContatos(Object.fromEntries(new URL(request.url).searchParams)));
  if (error) return new Response("Falha ao ler os contatos.", { status: 503 });
  const quando = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const cab = ["Nome", "Telefone/conta", "Canal", "Perfil", "Etiquetas", "Conversas", "Em aberto", "Última conversa", "Setor", "Situação"];
  const linhas = contatos.map((c) => [c.nome || contatoRotulo(c.telefone), c.telefone, canalDoContatoRotulo(c.telefone),
    c.perfil_tipo ? PERFIL_LABEL[c.perfil_tipo] ?? c.perfil_tipo : "Cliente", c.etiquetas.join(" | "), c.conversas, c.abertas,
    quando(c.ultima.ultima_mensagem_em), nomeSetor(c.ultima.setor), STATUS_LABEL[c.ultima.status] ?? c.ultima.status].map(celulaCsv).join(";"));
  await logAudit({ user_id: a.userId, acao: "atendimento_contatos_exportados", entidade: "atendimento_conversas", dados_depois: { linhas: linhas.length } });
  return new Response("﻿" + [cab.join(";"), ...linhas].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contatos-atendimento-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
