import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { exigirSetor } from "@/lib/setores-servidor";
import { ETAPA_LABEL } from "@/lib/funil";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { AcoesRecepcao } from "./AcoesRecepcao";

type Lead = {
  nome: string;
  telefone: string | null;
  email: string | null;
  origem: string;
  mensagem: string | null;
};

export default async function FichaLead({ params }: PageProps<"/admin/leads/ficha/[id]">) {
  const perfil = await exigirSetor("comercial", "recepcao", "administrativo");
  const { id } = await params;
  const admin = supabaseAdmin();
  const { data, error } = await admin
    .from("oportunidades_oficiais")
    .select("codigo,etapa,lead:leads(nome,telefone,email,origem,mensagem),property:properties(codigo,titulo)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Falha ao abrir a ficha do lead.");
  if (!data) notFound();
  const lead = data.lead as unknown as Lead | null;
  const imovel = data.property as unknown as { codigo: string; titulo: string | null } | null;
  const [historico, agenda] = await Promise.all([
    admin
      .from("opportunity_events")
      .select("id,descricao,created_at")
      .eq("opportunity_id", id)
      .in("tipo", ["contato", "interacao_recepcao", "mudanca_etapa"])
      .order("created_at", { ascending: false })
      .limit(100),
    (await supabaseServer())
      .from("agenda_reunioes")
      .select("id,titulo,inicio,status,local")
      .eq("oportunidade_id", id)
      .order("inicio", { ascending: false })
      .limit(100),
  ]);
  if (historico.error || agenda.error) throw new Error("Falha ao carregar o acompanhamento.");
  const quando = (data: string) => new Date(data).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return (
    <div className="max-w-4xl space-y-5">
      <CabecalhoPagina
        eyebrow={data.codigo}
        titulo={lead?.nome ?? "Interessado"}
        subtitulo={ETAPA_LABEL[data.etapa] ?? data.etapa}
      />
      <section className="cartao grid gap-2 p-5">
        <p>{[lead?.telefone, lead?.email].filter(Boolean).join(" · ") || "Sem telefone ou e-mail"}</p>
        {lead?.origem && <p>Origem · {lead.origem}</p>}
        {imovel && (
          <p>
            Imóvel · {imovel.codigo} {imovel.titulo}
          </p>
        )}
        {lead?.mensagem && <p className="whitespace-pre-wrap">{lead.mensagem}</p>}
        <div className="flex flex-wrap gap-4 text-verde underline">
          <Link href="/admin/leads/quadro">Quadro de leads</Link>
          {perfil.setores.includes("comercial") && (
            <Link href={`/admin/oportunidades/${id}`}>Abrir negociação completa</Link>
          )}
        </div>
      </section>
      {perfil.equipe_acesso !== "leitura" && <AcoesRecepcao id={id} etapa={data.etapa} />}
      <section className="cartao space-y-3 p-5">
        <h2 className="font-semibold">Compromissos</h2>
        {!agenda.data?.length && <p>Nenhum compromisso na sua agenda para este lead.</p>}
        {agenda.data?.map((row) => (
          <div key={row.id}>
            <Link className="text-verde underline" href={`/admin/agenda-setores?reuniao=${row.id}`}>
              {row.titulo}
            </Link>
            <p>
              {quando(row.inicio)} · {row.status}
            </p>
            {row.local && <p>{row.local}</p>}
          </div>
        ))}
      </section>
      <section className="cartao space-y-3 p-5">
        <h2 className="font-semibold">Histórico de atendimento</h2>
        {!historico.data?.length && <p>Nenhuma interação registrada.</p>}
        {historico.data?.map((row) => (
          <div key={row.id}>
            <time className="text-sm text-texto-2">{quando(row.created_at)}</time>
            <p className="whitespace-pre-wrap">{row.descricao}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
