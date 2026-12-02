import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { linkWhatsApp, numeroWhatsApp } from "@/lib/compartilhar";
import { CabecalhoPagina, Etiqueta, Vazio } from "@/components/ui/Pagina";
import Resumo from "@/components/admin/Resumo";
import { MessageCircle, UserRoundX } from "lucide-react";

export const metadata = { title: "Cadastros parados" };

const TZ = "America/Sao_Paulo";
const DIAS = 30;
const PAPEL: Record<string, string> = {
  proprietario: "Proprietário", corretor: "Corretor", imobiliaria: "Imobiliária", engenheiro: "Engenheiro",
  comprador: "Comprador", leiloeiro: "Leiloeiro", franqueado: "Franqueado", consulta: "Consulta",
};
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

type Pessoa = { user_id: string; nome: string; telefone: string | null; role: string; created_at: string };
type Linha = { pessoa: Pessoa; onde: string; desde: string; mensagem: string };

/**
 * Quem começou e parou no meio (áudio do Carlos, 02/12/2026 10h41: "uma pessoa
 * tentou fazer um cadastro e desistiu; tinha que aparecer para a gente entrar
 * em contato e ver o porquê"). Sem tabela nova: sai do que já está gravado.
 *  1. pediu um plano e não terminou (pedido sem resposta, proposta não aceita ou fatura sem pagar);
 *  2. começou um anúncio e não enviou (rascunho);
 *  3. criou a conta e não fez mais nada.
 */
export default async function CadastrosParados() {
  await exigirSetor("comercial", "financeiro");
  const admin = supabaseAdmin();
  const desde = new Date(Date.now() - DIAS * 86_400_000).toISOString();
  const umaHora = new Date(Date.now() - 3_600_000).toISOString();

  const [pedidos, propostas, faturas, rascunhos, contas] = await Promise.all([
    admin.from("solicitacoes_planos").select("user_id, created_at").in("status", ["pendente", "em_analise"])
      .gte("created_at", desde).lte("created_at", umaHora).order("created_at", { ascending: false }).limit(300),
    admin.from("assinaturas_cotadas").select("titular, liberado_em").is("aceite", null).is("cancelado", null)
      .gte("liberado_em", desde).limit(300),
    admin.from("faturas_cotadas").select("inicio, status, assinatura:assinaturas_cotadas!inner(titular, cancelado)")
      .in("status", ["aberta", "vencida"]).eq("numero", 0).gte("revisao_em", desde).limit(300),
    admin.from("properties").select("updated_at, owner:owners(profile_id), partner:partners(profile_id)")
      .eq("status", "rascunho").eq("demonstracao", false).gte("updated_at", desde).lte("updated_at", umaHora).limit(300),
    admin.from("profiles").select("user_id, nome, telefone, role, created_at")
      .not("role", "in", "(admin_central,analista_arini)").gte("created_at", desde).lte("created_at", umaHora)
      .order("created_at", { ascending: false }).limit(500),
  ]);

  // quem aparece em cada etapa (o mais avançado vence: fatura > proposta > pedido > anúncio > só a conta)
  const etapa = new Map<string, { onde: string; desde: string; ordem: number }>();
  const marcar = (id: string | null | undefined, onde: string, data: string, ordem: number) => {
    if (!id) return;
    const atual = etapa.get(id);
    if (!atual || ordem > atual.ordem) etapa.set(id, { onde, desde: data, ordem });
  };
  for (const f of (faturas.data ?? []) as unknown as { inicio: string; status: string; assinatura: { titular: string; cancelado: string | null } }[])
    if (!f.assinatura.cancelado) marcar(f.assinatura.titular, f.status === "vencida" ? "Plano: fatura vencida, não pagou" : "Plano: fatura gerada, não pagou", f.inicio, 5);
  for (const p of propostas.data ?? []) marcar(p.titular as string, "Plano: proposta liberada, não aceitou", p.liberado_em as string, 4);
  for (const p of pedidos.data ?? []) marcar(p.user_id as string, "Plano: pediu e está esperando a Central", p.created_at as string, 3);
  for (const r of (rascunhos.data ?? []) as unknown as { updated_at: string; owner: { profile_id: string } | null; partner: { profile_id: string } | null }[])
    marcar(r.owner?.profile_id ?? r.partner?.profile_id, "Anúncio começado e não enviado", r.updated_at, 2);

  // perfis de quem está em alguma etapa e não foi achado na lista de contas novas
  const ids = [...etapa.keys()];
  const extras = ids.length
    ? (await admin.from("profiles").select("user_id, nome, telefone, role, created_at").in("user_id", ids)).data ?? []
    : [];
  const perfis = new Map<string, Pessoa>();
  for (const p of [...(contas.data ?? []), ...extras] as Pessoa[]) perfis.set(p.user_id, p);

  // conta nova sem nada: entra por último, só se não está em nenhuma etapa e não tem anúncio publicado/enviado
  const novos = ((contas.data ?? []) as Pessoa[]).filter((p) => !etapa.has(p.user_id) && p.role !== "comprador");
  let comAlgo = new Set<string>();
  if (novos.length) {
    const ids2 = novos.map((p) => p.user_id);
    const [{ data: donos }, { data: parceiros }] = await Promise.all([
      admin.from("owners").select("profile_id, properties(id)").in("profile_id", ids2),
      admin.from("partners").select("profile_id, properties(id)").in("profile_id", ids2),
    ]);
    comAlgo = new Set([...(donos ?? []), ...(parceiros ?? [])]
      .filter((x) => ((x as unknown as { properties: unknown[] }).properties ?? []).length > 0).map((x) => x.profile_id as string));
  }
  for (const p of novos) if (!comAlgo.has(p.user_id)) marcar(p.user_id, "Criou a conta e parou", p.created_at, 1);

  const linhas: Linha[] = [...etapa.entries()].flatMap(([id, e]) => {
    const pessoa = perfis.get(id);
    if (!pessoa) return [];
    const primeiro = (pessoa.nome || "").split(" ")[0];
    const mensagem = `Olá${primeiro ? `, ${primeiro}` : ""}! Aqui é da Arini Brasil. Vi que você começou ${e.ordem >= 3 ? "a contratar um plano" : e.ordem === 2 ? "a cadastrar um imóvel" : "o seu cadastro"} no nosso site e não terminou. Posso te ajudar a concluir?`;
    return [{ pessoa, onde: e.onde, desde: e.desde, mensagem }];
  }).sort((a, b) => (b.desde > a.desde ? 1 : -1));

  const conta = (prefixo: string) => linhas.filter((l) => l.onde.startsWith(prefixo)).length;
  const falhou = [pedidos, propostas, faturas, rascunhos, contas].some((r) => r.error);

  return (
    <div className="space-y-6">
      <CabecalhoPagina eyebrow="Comercial" titulo="Cadastros parados"
        subtitulo={`Quem começou no site nos últimos ${DIAS} dias e parou no meio. Chame no WhatsApp para entender o motivo e ajudar a concluir.`} />
      <Resumo itens={[
        { rotulo: "Plano sem concluir", valor: conta("Plano"), tom: "ouro" },
        { rotulo: "Anúncio sem enviar", valor: conta("Anúncio") },
        { rotulo: "Só criou a conta", valor: conta("Criou") },
      ]} />
      {falhou && <p className="text-sm text-alerta">Parte da lista não pôde ser consultada agora. Atualize a página.</p>}
      {!linhas.length ? <Vazio icone={UserRoundX} titulo="Ninguém parado no meio do caminho" /> : (
        <ul className="divide-y divide-linha overflow-hidden rounded-xl border border-linha bg-superficie">
          {linhas.map((l) => {
            const numero = numeroWhatsApp(l.pessoa.telefone);
            return (
              <li key={l.pessoa.user_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-texto">{l.pessoa.nome || "Sem nome"}</span>
                  <span className="block text-xs text-texto-2">{PAPEL[l.pessoa.role] ?? l.pessoa.role} · {l.pessoa.telefone || "sem telefone"}</span>
                </span>
                <Etiqueta tom={l.onde.startsWith("Plano") ? "ouro" : "neutro"}>{l.onde}</Etiqueta>
                <span className="text-xs text-texto-2">desde {quando(l.desde)}</span>
                {numero
                  ? <a href={linkWhatsApp(l.mensagem, numero)} target="_blank" rel="noreferrer" className="btn-verde inline-flex items-center gap-1.5 px-3 py-1.5 text-sm">
                      <MessageCircle className="size-4" /> Chamar no WhatsApp
                    </a>
                  : <Link href="/admin/usuarios" className="btn-contorno px-3 py-1.5 text-sm">Ver cadastro</Link>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
