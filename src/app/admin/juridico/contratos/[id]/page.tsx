import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { avisoPadrao } from "@/lib/juridico-servidor";
import { urlArquivo } from "@/lib/seguranca/link-arquivo";
import {
  CATEGORIA_LABEL, COM_ITBI, ETAPA_LABEL, ITBI_LABEL, SITUACOES, diasAte, exclusividadeVencendo, itbiPendente,
  type CategoriaId, type EtapaId, type ItbiId,
} from "@/lib/juridico-setor";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { Secao, dataBR, dataHoraBR } from "@/components/admin/Painel";
import { LISTA, LISTA_VAZIA } from "@/components/admin/estilos";
import { formatBRL } from "@/lib/format";
import FichaContrato from "@/components/admin/juridico/FichaContrato";
import DocumentosContrato from "@/components/admin/juridico/DocumentosContrato";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";
import { STATUS_DOC_LABEL } from "@/lib/juridico-editor";

export const metadata = { title: "Contrato" };

const HIST: Record<string, string> = { etapa: "Etapa", itbi: "ITBI", documento: "Documento", renovacao: "Renovação", nota: "Nota" };

/** Ficha do contrato no Jurídico: etapa, documentos entregues, ITBI, prazos e histórico de movimentos. */
export default async function ContratoJuridico({ params }: PageProps<"/admin/juridico/contratos/[id]">) {
  const user = await exigirSetor("juridico", "diretoria", "comercial", "operacoes", "administrativo");
  const { id } = await params;
  const admin = supabaseAdmin();
  const { data: c, error } = await admin.from("contratos_gerais")
    .select("*, property:properties(id, codigo, titulo)").eq("id", id).maybeSingle();
  if (error?.code === "42703") return <AvisoMigration />;
  if (!c) notFound();
  const [{ data: docs }, { data: hist }, { data: equipe }, padrao, { data: redigidos }] = await Promise.all([
    admin.from("contratos_documentos").select("*").eq("contrato_id", id).order("ordem").order("created_at"),
    admin.from("contratos_historico").select("*").eq("contrato_id", id).order("em", { ascending: false }).limit(100),
    admin.from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]),
    avisoPadrao(),
    // 0189: documentos do editor ligados a este contrato (sem a migration, lista vazia)
    admin.from("juridico_documentos").select("id, codigo, titulo, status, updated_at").eq("contrato_id", id).is("apagado_em", null).order("updated_at", { ascending: false }),
  ]);
  const nome = new Map((equipe ?? []).map((p) => [p.user_id, (p.nome as string | null) ?? "—"]));
  const tipo = c.tipo as CategoriaId;
  const im = c.property as { id: string; codigo: string; titulo: string } | null;
  const juridico = user.setores.includes("juridico") || user.setores.includes("diretoria");
  const vencendo = exclusividadeVencendo({ tipo, etapa: c.etapa, validade: c.validade, aviso_dias: c.aviso_dias }, padrao);
  const d = diasAte(c.validade);
  const rot = (tipoH: string, v: string | null) =>
    !v ? "—" : tipoH === "etapa" ? ETAPA_LABEL[v as EtapaId] ?? v : tipoH === "itbi" ? ITBI_LABEL[v as ItbiId] ?? v : tipoH === "renovacao" ? dataBR(v) : v;

  return (
    <div className="max-w-5xl space-y-8">
      <Link href="/admin/juridico/contratos" className="text-sm text-texto-2 hover:text-texto">← Contratos</Link>
      <CabecalhoPagina eyebrow={`Jurídico · ${CATEGORIA_LABEL[tipo] ?? tipo} · ${c.codigo}`} titulo={c.partes}
        subtitulo={[im ? `${im.codigo} · ${im.titulo}` : null, c.valor !== null ? formatBRL(Number(c.valor)) : null].filter(Boolean).join(" · ") || undefined}
        acoes={<Link href={`/admin/registros/contratos?q=${encodeURIComponent(c.codigo)}`} className="btn-contorno px-4 py-2.5 text-sm">Editar cadastro</Link>} />

      <div className="flex flex-wrap gap-2">
        <Etiqueta tom="verde">{ETAPA_LABEL[c.etapa as EtapaId]}</Etiqueta>
        {COM_ITBI.includes(tipo) && <Etiqueta tom={itbiPendente(c.itbi_status) ? "alerta" : "neutro"}>ITBI: {c.itbi_status ? ITBI_LABEL[c.itbi_status as ItbiId] : "—"}</Etiqueta>}
        {c.validade && <Etiqueta tom={vencendo ? "critico" : "neutro"}>{d !== null && d < 0 ? `venceu em ${dataBR(c.validade)}` : `vence em ${dataBR(c.validade)}`}</Etiqueta>}
        {c.situacao && <Etiqueta>{SITUACOES.find((s) => s.id === c.situacao)?.rotulo}</Etiqueta>}
      </div>
      {COM_ITBI.includes(tipo) && itbiPendente(c.itbi_status) && (
        <p className="cartao border-alerta/50 bg-alerta/10 px-5 py-3 text-sm font-semibold text-alerta">Escritura depende do ITBI: o imposto ainda não foi pago.</p>
      )}
      {vencendo && (
        <p className="cartao border-critico/50 bg-critico/10 px-5 py-3 text-sm font-semibold text-critico">
          {d !== null && d < 0 ? "O termo de exclusividade já venceu." : `O termo de exclusividade vence em ${d} dia(s).`} Combine a renovação com o proprietário ou encerre o contrato.
        </p>
      )}

      <FichaContrato id={id} etapa={c.etapa} temItbi={COM_ITBI.includes(tipo)} itbi={c.itbi_status} situacao={c.situacao} advogados={c.advogados}
        avisoDias={c.aviso_dias} avisoPadrao={padrao} exclusividade={tipo === "exclusividade"} validade={c.validade} podeEditar={juridico} />

      <Secao titulo="Contrato redigido e assinatura" acao={juridico ? <Link href={`/admin/juridico/editor?contrato=${id}`} className="text-sm font-semibold text-verde hover:underline">Redigir no editor</Link> : undefined}>
        <div className={LISTA}>
          {(redigidos ?? []).map((r) => (
            <Link key={r.id} href={`/admin/juridico/editor/${r.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm hover:bg-superficie-2/70">
              <span className="font-mono text-xs text-texto-2">{r.codigo}</span>
              <span className="min-w-0 flex-1 font-medium text-texto">{r.titulo}</span>
              <Etiqueta tom={r.status === "assinado" ? "verde" : r.status === "enviado_assinatura" ? "alerta" : "neutro"}>{STATUS_DOC_LABEL[r.status] ?? r.status}</Etiqueta>
            </Link>
          ))}
          {!redigidos?.length && <p className={LISTA_VAZIA}>Nenhum documento redigido no editor. Use “Redigir no editor” para começar de um modelo, com os dados deste contrato já preenchidos.</p>}
        </div>
      </Secao>

      <Secao titulo="Documentos do contrato">
        <DocumentosContrato contratoId={id} podeEditar={juridico} itens={(docs ?? []).map((x) => ({
          id: x.id, nome: x.nome, entregue: x.entregue, entregueEm: x.entregue_em, entreguePor: x.entregue_por ? nome.get(x.entregue_por) ?? null : null,
          arquivoUrl: x.arquivo_path ? urlArquivo(x.arquivo_path) : null, arquivoNome: x.arquivo_nome,
        }))} />
      </Secao>

      <Secao titulo="Histórico de movimentos">
        <div className={LISTA}>
          {(hist ?? []).map((h) => (
            <div key={h.id} className="px-5 py-3 text-sm">
              <span className="font-medium text-texto">{HIST[h.tipo] ?? h.tipo}: {h.de ? `${rot(h.tipo, h.de)} → ` : ""}{rot(h.tipo, h.para)}</span>
              <span className="block text-xs text-texto-2">{dataHoraBR(h.em)} · {h.por ? nome.get(h.por) : "sistema"}{h.motivo ? ` · ${h.motivo}` : ""}</span>
            </div>
          ))}
          {!hist?.length && <p className={LISTA_VAZIA}>Sem movimentos ainda.</p>}
        </div>
      </Secao>
    </div>
  );
}
