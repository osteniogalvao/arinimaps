import Link from "next/link";
import { importadosEncaminhados } from "@/lib/qualificacao-encaminhada";
import { notFound } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { LEAD_STAGES } from "@/lib/crm2/tipos";
import Trabalhar from "./Trabalhar";

export default async function LeadImportado({ params }: PageProps<"/admin/leads/importados/[id]">) {
  const usuario = await exigirSetor("comercial", "administrativo", "recepcao");
  const { id } = await params;
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) notFound();
  const admin = supabaseAdmin();
  const [ficha, notas, quadro] = await Promise.all([
    admin.from("crm_antigo_registros").select("dados,crm_item_id,oportunidade_id").eq("tabela","leads").eq("id_antigo",id).maybeSingle(),
    admin.from("crm_antigo_registros").select("id_antigo,dados,criado_em_antigo").eq("tabela","lead_interactions")
      .eq("dados->>lead_id",id).order("criado_em_antigo").order("id_antigo"),
    admin.from("crm_quadro_leads").select("coluna,arquivado,encerrado").eq("tipo","importado").eq("id",id).maybeSingle(),
  ]);
  if (ficha.error || notas.error || quadro.error) throw new Error("Não foi possível carregar a ficha comercial.");
  if (!ficha.data) notFound();
  const { dados, crm_item_id, oportunidade_id } = ficha.data;
  const encaminhado = !!crm_item_id && (await importadosEncaminhados([id])).has(id);
  const contatos = [dados.whatsapp, dados.telefone, dados.email].filter((v,i,lista) => v && lista.indexOf(v) === i);
  return <div className="max-w-4xl space-y-5">
    <nav className="flex gap-4 text-verde underline"><Link href="/admin/leads/quadro">Quadro de leads</Link>
      <Link href="/admin/leads/importados">Leads importados</Link></nav>
    <CabecalhoPagina eyebrow="Comercial" titulo={dados.nome || "Interessado"} subtitulo={contatos.join(" · ") || "Sem contato no cadastro anterior"} />
    <section className="cartao space-y-2 p-4"><h2 className="font-semibold">Cadastro anterior</h2>
      <p>Etapa: {LEAD_STAGES.find(s => s.key === dados.stage)?.label || dados.stage || "—"}</p>
      <p>Origem: {dados.origem || "—"}</p>
      {dados.observacoes && <p className="whitespace-pre-wrap">{dados.observacoes}</p>}
    </section>
    {quadro.data && <p>Etapa atual no quadro · {LEAD_STAGES.find(s => s.key === quadro.data?.coluna)?.label ?? "Sem etapa correspondente"}{quadro.data.arquivado && " · Arquivado"}</p>}
    {encaminhado && <p>Qualificação encaminhada a outro setor.</p>}
    {(!encaminhado && usuario.equipe_acesso !== "leitura" && !quadro.data?.arquivado && !quadro.data?.encerrado) ? <Trabalhar id={id} item={crm_item_id} oportunidade={oportunidade_id} comercial={usuario.setores.includes("comercial")} /> :
      <div className="flex gap-4 text-verde underline">{oportunidade_id && <Link href={`/admin/leads/ficha/${oportunidade_id}`}>Abrir oportunidade</Link>}
        {crm_item_id && !encaminhado && <Link href={`/admin/crm/item/${crm_item_id}`}>Abrir qualificação</Link>}</div>}
    <section className="cartao space-y-2 p-4"><h2 className="font-semibold">Histórico do CRM anterior</h2>
      {notas.data?.length ? <ol className="space-y-2">{notas.data.map(r => <li key={r.id_antigo}>
        {r.criado_em_antigo && <time>{new Date(r.criado_em_antigo).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})} · </time>}
        {r.dados?.tipo} {r.dados?.conteudo && <span className="whitespace-pre-wrap">· {r.dados.conteudo}</span>}
      </li>)}</ol> : <p>Nenhuma interação importada.</p>}
    </section>
  </div>;
}
