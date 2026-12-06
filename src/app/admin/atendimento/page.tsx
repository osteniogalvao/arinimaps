import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { atorAtendimento, falta0156, filtroDaFila, papelAtendimento, podeVer, type Conversa } from "@/lib/atendimento";
import { textoSemEnderecoDoAnexo } from "@/lib/atendimento-anexos-legado";
import { caixasDoAtendimento } from "@/lib/atendimento-caixas";
import InboxAtendimento from "@/components/atendimento/InboxAtendimento";

export const metadata = { title: "Atendimento" };

/**
 * Atendimento por setores (migration 0156): caixa central, filas dos setores,
 * "minhas" e resolvidas, com a conversa aberta ao lado. Mesmo desenho do
 * atendimento do CRM da Arini Negócios Imobiliários.
 */
export default async function Atendimento({ searchParams }: PageProps<"/admin/atendimento">) {
  const a = await atorAtendimento();
  if (!a) redirect("/entrar");
  if (!a.ehArini) redirect("/");
  const q = await searchParams;
  const papel = await papelAtendimento(a);
  const triagem = papel !== "atendente";
  const admin = supabaseAdmin();
  const { caixas, padrao, erro } = await caixasDoAtendimento(a, papel);
  if (erro) {
    return (
      <div className="space-y-4">
        <CabecalhoPagina titulo="Atendimento" eyebrow="Central" />
        <p className="cartao p-5" role="alert">
          {falta0156(erro) ? "Falta rodar a migration 0156 (Atendimento por setores) no Supabase." : "Falha ao carregar o atendimento."}
        </p>
      </div>
    );
  }
  const caixa = typeof q.caixa === "string" && (caixas.some((c) => c.id === q.caixa) || q.caixa === "adiadas") ? q.caixa : padrao;
  const busca = typeof q.q === "string" ? q.q.trim().slice(0, 60) : "";
  // filtros e ordenar (como no atendimento da Arini Negócios)
  const texto = (v: unknown) => (typeof v === "string" ? v : "");
  const filtros = {
    situacao: ["aberta", "pendente"].includes(texto(q.situacao)) && caixa !== "resolvidas" ? texto(q.situacao) : "",
    prioridade: ["urgente", "alta", "normal", "baixa"].includes(texto(q.prioridade)) ? texto(q.prioridade) : "",
    etiqueta: /^[a-z0-9à-ú_-]{1,30}$/.test(texto(q.etiqueta)) ? texto(q.etiqueta) : "",
    naoLidas: q.nao_lidas === "1",
    ordem: ["antigas", "prioridade", "nao_lidas"].includes(texto(q.ordem)) ? texto(q.ordem) : "recentes",
  };

  const tamanho = 150;
  const solicitada = typeof q.pagina === "string" && /^[1-9]\d{0,5}$/.test(q.pagina) ? Number(q.pagina) : 1;
  let consulta = admin.from("atendimento_fila_operacional").select("*", { count: "exact" });
  if (!triagem) consulta = consulta.or(filtroDaFila(a));
  if (caixa === "resolvidas") consulta = consulta.eq("status", "resolvida");
  else consulta = consulta.neq("status", "resolvida");
  if (caixa === "minhas") consulta = consulta.eq("responsavel", a.userId);
  else if (caixa === "central" || caixa === "automatico") consulta = consulta.is("fila_equipe_id", null).is("setor", null).is("responsavel", null).eq("automatica", caixa === "automatico");
  else if (caixa.startsWith("setor:")) consulta = consulta.eq("setor", caixa.slice(6));
  else if (caixa.startsWith("caixa:")) consulta = consulta.eq("fila_caixa_id", caixa.slice(6));
  else if (caixa.startsWith("equipe:")) consulta = consulta.eq("fila_equipe_id", caixa.slice(7));
  if (caixa !== "resolvidas") consulta = consulta.eq("adiada", caixa === "adiadas");
  if (busca) {
    const digitos = busca.replace(/\D/g, "");
    const termo = busca.replace(/[^\p{L}\p{N}\s-]/gu, " ").trim();
    if (termo) {
      const campos = [`nome.ilike.%${termo}%`, `codigo.ilike.%${termo}%`];
      if (digitos.length >= 4) campos.push(`telefone.ilike.%${digitos}%`);
      consulta = consulta.or(campos.join(","));
    }
  }
  if (filtros.situacao) consulta = consulta.eq("status", filtros.situacao);
  if (filtros.prioridade) consulta = consulta.eq("prioridade", filtros.prioridade);
  if (filtros.etiqueta) consulta = consulta.contains("etiquetas", [filtros.etiqueta]);
  if (filtros.naoLidas) consulta = consulta.gt("nao_lidas", 0);
  if (filtros.ordem === "prioridade") consulta = consulta.order("ordem_prioridade");
  if (filtros.ordem === "nao_lidas") consulta = consulta.order("tem_nao_lidas", { ascending: false });
  const ordenada = consulta.order("ultima_mensagem_em", { ascending: filtros.ordem === "antigas" }).order("id");
  const inicio = (solicitada - 1) * tamanho;
  const { data: lista, count, error: falha } = await ordenada.range(inicio, inicio + tamanho - 1);
  if (falha && !(solicitada > 1 && falha.code === "PGRST103")) throw new Error("Falha ao consultar a caixa de atendimento.");
  if (solicitada > 1 && !lista?.length) {
    const parametros = new URLSearchParams();
    for (const [chave, valor] of Object.entries(q)) if (typeof valor === "string" && chave !== "pagina") parametros.set(chave, valor);
    redirect(`?${parametros}`);
  }
  const conversas = ((lista ?? []) as Conversa[]).filter((c) => podeVer(a, papel, c))
    .map((c) => ({ ...c, ultimo_texto: textoSemEnderecoDoAnexo(c.ultimo_texto) }));
  // etiquetas para o filtro: catálogo (0185) mais as que estão em uso
  const { data: catalogo } = await admin.from("atendimento_etiquetas").select("nome").order("nome");
  const emUso = new Set<string>([...(catalogo ?? []).map((e) => e.nome as string), ...conversas.flatMap((c) => c.etiquetas ?? [])]);
  if (filtros.etiqueta) emUso.add(filtros.etiqueta);
  const { data: meuPerfil, error: sem0185 } = await admin.from("atendimento_atendentes").select("disponibilidade, assinatura, assinar").eq("user_id", a.userId).maybeSingle();
  const ids = [...new Set(conversas.map((c) => c.responsavel).filter(Boolean))] as string[];
  const { data: pessoas } = ids.length ? await admin.from("profiles").select("user_id, nome").in("user_id", ids) : { data: [] };
  const nomeDe = new Map((pessoas ?? []).map((p) => [p.user_id as string, (p.nome as string) || "Sem nome"]));
  const aberta = typeof q.conversa === "string" && /^[0-9a-f-]{36}$/i.test(q.conversa) ? q.conversa : null;

  return (
    <InboxAtendimento papel={papel} triagem={triagem} diretoria={papel === "administrador"} caixas={caixas} caixa={caixa}
      pagina={solicitada} paginas={Math.ceil((count ?? 0) / tamanho)} total={count ?? conversas.length}
      busca={busca} filtros={filtros} etiquetas={[...emUso].sort()} conversas={conversas} nomes={Object.fromEntries(nomeDe)} aberta={aberta} perfil={sem0185 ? undefined : meuPerfil} />
  );
}
