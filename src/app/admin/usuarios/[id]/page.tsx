import Link from "next/link";
import { notFound } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { formatBRL } from "@/lib/format";
import { PAPEIS_EQUIPE } from "@/lib/perfis";
import { setorPorId } from "@/lib/setores";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Evento = { id: string; data: string | null; titulo: string; href?: string };
const dataBR = (data: string) => new Date(data).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export default async function FichaColaborador({ params }: { params: Promise<{ id: string }> }) {
  const leitor = await exigirSetor("administrativo", "diretoria");
  const { id } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const db = supabaseAdmin();
  const conta = await db.from("profiles").select("user_id,nome,telefone,role,ativo,setores,cargo,atendimento_recepcao,created_at")
    .eq("user_id", id).in("role", [...PAPEIS_EQUIPE]).maybeSingle();
  if (conta.error) throw new Error("Falha ao consultar o perfil.");
  const p = conta.data;
  const eventos: Evento[] = [];
  let titulo: string;
  let dados: [string, string | null][] = [];
  if (p) {
    const [auth, acesso, captacoes, leads, parceiros, auditoria] = await Promise.all([
      db.auth.admin.getUserById(p.user_id),
      db.from("atendimento_permissoes").select("papel").eq("user_id", p.user_id).maybeSingle(),
      db.from("properties").select("id,codigo,status,created_at").eq("demonstracao", false).eq("captador_user_id", p.user_id).order("created_at", { ascending: false }).limit(300),
      db.from("oportunidades_oficiais").select("id,codigo,etapa,created_at").eq("responsavel_user_id", p.user_id).order("created_at", { ascending: false }).limit(300),
      db.from("partners").select("id").eq("profile_id", p.user_id),
      db.from("audit_log").select("id,acao,entidade,created_at").eq("user_id", p.user_id)
        .in("entidade", ["properties", "property_media", "property_documents", "property_revisions", "crm_mkt_pautas", "imovel_fluxo_eventos", "crm_clientes_equipe", "crm_proprietarios_equipe"])
        .order("created_at", { ascending: false }).limit(150),
    ]);
    if ([auth, acesso, captacoes, leads, parceiros, auditoria].some((r) => r.error)) throw new Error("Falha ao carregar a ficha da equipe.");
    const papel = p.role === "admin_central" || acesso.data?.papel === "administrador" ? "Administrador"
      : acesso.data?.papel === "bloqueado" ? "Sem acesso" : p.atendimento_recepcao ? "Recepção" : "Atendente";
    titulo = p.nome || "Colaborador";
    dados = [
      ["E-mail", auth.data.user?.email ?? null], ["Telefone", p.telefone], ["Cargo", p.cargo],
      ["Setores", p.role === "admin_central" ? "Diretoria" : (p.setores ?? []).map((s: string) => setorPorId(s)?.nome ?? s).join(", ")],
      ["Conta", p.ativo ? "Ativa" : "Inativa"], ["Atendimento", papel], ["Cadastro", dataBR(p.created_at)],
    ];
    for (const im of captacoes.data ?? []) eventos.push({ id: "im"+im.id, data: im.created_at, titulo: `Captação · ${im.codigo} · ${im.status}`, href: "/admin/captacao/"+im.id });
    for (const lead of leads.data ?? []) eventos.push({ id: "lead"+lead.id, data: lead.created_at, titulo: `Lead atribuído · ${lead.codigo} · ${lead.etapa}`, href: "/admin/leads/ficha/"+lead.id });
    for (const a of auditoria.data ?? []) eventos.push({ id: "aud"+a.id, data: a.created_at, titulo: `${a.acao} · ${a.entidade}` });
    const vinculados = (parceiros.data ?? []).map((l) => l.id);
    if (vinculados.length) {
      const comissoes = await db.from("comissoes_oficiais").select("id,valor,status,created_at").in("captador_id", vinculados).order("created_at", { ascending: false }).limit(300);
      if (comissoes.error) throw new Error("Falha ao carregar as comissões vinculadas.");
      for (const c of comissoes.data ?? []) eventos.push({ id: "com"+c.id, data: c.created_at, titulo: `Comissão · ${formatBRL(Number(c.valor))} · ${c.status}` });
    }
  } else {
    const [origem, auditoria, captacoes, leads] = await Promise.all([
      db.from("ponto_antigo_pessoas").select("nome,setor_antigo,cargo,ativo_na_origem").eq("tipo", "perfil").eq("id_antigo", id).maybeSingle(),
      db.from("crm_auditoria_negocios").select("origem_id,acao,entidade,ocorrido_em").eq("classe", "imobiliaria").eq("autor_origem", id).order("ocorrido_em", { ascending: false }).limit(150),
      db.from("crm_antigo_registros").select("id_antigo,codigo:dados->>codigo,status:dados->>status,criado_em_antigo").eq("tabela", "properties").eq("dados->>captador_id", id).order("criado_em_antigo", { ascending: false }).limit(300),
      db.from("crm_antigo_registros").select("id_antigo,stage:dados->>stage,criado_em_antigo").eq("tabela", "leads").eq("dados->>corretor_id", id).order("criado_em_antigo", { ascending: false }).limit(300),
    ]);
    if ([origem, auditoria, captacoes, leads].some((r) => r.error)) throw new Error("Falha ao consultar o histórico anterior.");
    for (const a of auditoria.data ?? []) eventos.push({ id: "aud"+a.origem_id, data: a.ocorrido_em, titulo: [a.acao, a.entidade].filter(Boolean).join(" · ") });
    const idsImoveis = (captacoes.data ?? []).map((im) => im.id_antigo);
    const vinculos = idsImoveis.length ? await db.from("crm_negocios_imoveis").select("origem_id,property_id").in("origem_id", idsImoveis) : { data: [], error: null };
    if (vinculos.error) throw new Error("Falha ao consultar o vínculo das captações.");
    const destinoPorImovel = new Map((vinculos.data ?? []).map((v) => [v.origem_id, v.property_id]));
    for (const im of captacoes.data ?? []) {
      const destino = destinoPorImovel.get(im.id_antigo);
      eventos.push({ id: "im"+im.id_antigo, data: im.criado_em_antigo, titulo: ["Captação", im.codigo, im.status].filter(Boolean).join(" · "), href: destino ? "/admin/captacao/"+destino : undefined });
    }
    for (const lead of leads.data ?? []) eventos.push({ id: "lead"+lead.id_antigo, data: lead.criado_em_antigo, titulo: ["Lead atribuído", lead.stage].filter(Boolean).join(" · "), href: "/admin/leads/importados/"+lead.id_antigo });
    if (!origem.data && !eventos.length) notFound();
    titulo = origem.data?.nome || "Colaborador da imobiliária anterior";
    dados = [["Origem", "Arini Negócios"], ["Setor anterior", origem.data?.setor_antigo ?? null], ["Cargo anterior", origem.data?.cargo ?? null]];
  }
  eventos.sort((a, b) => (b.data ?? "").localeCompare(a.data ?? ""));
  return <div className="max-w-4xl space-y-6">
    <Link className="text-verde underline" href={leitor.setores.includes("diretoria") ? "/admin/usuarios" : "/admin/setor/administrativo/equipe"}>Voltar à equipe</Link>
    <CabecalhoPagina eyebrow={p ? "Equipe" : "Histórico da imobiliária"} titulo={titulo} />
    <dl className="cartao grid gap-4 p-5 sm:grid-cols-2">{dados.filter(([, valor]) => valor).map(([chave, valor]) =>
      <div key={chave}><dt className="text-sm text-texto-2">{chave}</dt><dd>{valor}</dd></div>)}</dl>
    <section className="cartao space-y-3 p-5"><h2 className="font-semibold">Histórico imobiliário</h2>
      {eventos.length === 0 ? <p>Nenhuma atividade imobiliária vinculada.</p> : <ul className="divide-y divide-linha">{eventos.map((evento) =>
        <li key={evento.id} className="flex flex-wrap gap-3 py-2">{evento.data && <time dateTime={evento.data}>{dataBR(evento.data)}</time>}
          {evento.href ? <Link className="text-verde underline" href={evento.href}>{evento.titulo}</Link> : <span>{evento.titulo}</span>}</li>)}</ul>}
    </section>
  </div>;
}
