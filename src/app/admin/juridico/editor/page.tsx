import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { LISTA, LINHA_LISTA, LISTA_VAZIA, CODIGO } from "@/components/admin/estilos";
import { dataHoraBR } from "@/components/admin/Painel";
import { STATUS_DOC_LABEL } from "@/lib/juridico-editor";
import NovoDocumento from "@/components/admin/juridico/NovoDocumento";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";

export const metadata = { title: "Editor de documentos" };

const TOM: Record<string, "neutro" | "verde" | "alerta" | "critico"> = { aprovado: "verde", assinado: "verde", enviado_assinatura: "alerta", cancelado: "critico" };

/** Documentos que a Arini redige ou analisa (etapa 2 do Jurídico). */
export default async function EditorJuridico({ searchParams }: PageProps<"/admin/juridico/editor">) {
  const user = await exigirSetor("juridico", "diretoria", "comercial", "operacoes");
  const sp = await searchParams;
  const contratoInicial = typeof sp.contrato === "string" ? sp.contrato : null;
  const filtro = typeof sp.situacao === "string" ? sp.situacao : "abertos";
  const admin = supabaseAdmin();
  let q = admin.from("juridico_documentos").select("id, codigo, titulo, modo, status, com_quem, rodada, updated_at, editando_por, editando_em, contrato:contratos_gerais(codigo, partes)")
    .is("apagado_em", null).order("updated_at", { ascending: false }).limit(300);
  if (filtro === "abertos") q = q.in("status", ["rascunho", "em_revisao", "aprovado", "enviado_assinatura"]);
  else if (filtro !== "todos") q = q.eq("status", filtro);
  const [{ data: docs, error }, { data: modelos }, { data: contratos }] = await Promise.all([
    q,
    admin.from("juridico_modelos").select("id, nome").eq("ativo", true).order("nome"),
    admin.from("contratos_gerais").select("id, codigo, partes").neq("etapa", "encerrado").order("created_at", { ascending: false }).limit(300),
  ]);
  if (error) return <AvisoMigration numero="0189" nome="editor e assinatura do Jurídico" />;
  const redige = user.setores.includes("juridico") || user.setores.includes("diretoria");
  const filtros = [["abertos", "Em andamento"], ["assinado", "Assinados"], ["cancelado", "Cancelados"], ["todos", "Todos"]];

  return (
    <div className="max-w-5xl space-y-6">
      <CabecalhoPagina eyebrow="Jurídico" titulo="Editor de documentos"
        subtitulo="Contratos e termos redigidos pela Arini e minutas de advogados em análise: cláusulas numeradas, campos que se preenchem sozinhos, sugestões, comentários, versões e assinatura eletrônica."
        acoes={<Link href="/admin/juridico/modelos" className="btn-contorno px-4 py-2.5 text-sm">Modelos e cláusulas</Link>} />
      {redige && (
        <NovoDocumento contratoInicial={contratoInicial}
          modelos={(modelos ?? []).map((m) => ({ id: m.id, rotulo: m.nome }))}
          contratos={(contratos ?? []).map((c) => ({ id: c.id, rotulo: `${c.codigo} · ${c.partes}`.slice(0, 90) }))} />
      )}
      <div className="flex flex-wrap gap-2">
        {filtros.map(([id, r]) => (
          <Link key={id} href={`/admin/juridico/editor?situacao=${id}`} className={"rounded-full border px-3 py-1.5 text-xs font-semibold " + (filtro === id ? "border-verde bg-verde text-fundo" : "border-linha text-texto-2")}>{r}</Link>
        ))}
      </div>
      <div className={LISTA}>
        {(docs ?? []).map((d) => {
          const c = d.contrato as unknown as { codigo: string; partes: string } | null;
          const editando = d.editando_por && d.editando_em && Date.now() - new Date(d.editando_em).getTime() < 120_000;
          return (
            <Link key={d.id} href={`/admin/juridico/editor/${d.id}`} className={LINHA_LISTA}>
              <span className={CODIGO}>{d.codigo}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-texto">{d.titulo}</span>
                <span className="block text-xs text-texto-2">{c ? `${c.codigo} · ${c.partes} · ` : ""}atualizado {dataHoraBR(d.updated_at)}</span>
              </span>
              {d.modo === "analise" && <Etiqueta tom={d.com_quem === "arini" ? "alerta" : "neutro"}>Análise · rodada {d.rodada} · com {d.com_quem === "arini" ? "a Arini" : "a outra parte"}</Etiqueta>}
              {editando && <Etiqueta tom="alerta">em edição</Etiqueta>}
              <Etiqueta tom={TOM[d.status] ?? "neutro"}>{STATUS_DOC_LABEL[d.status] ?? d.status}</Etiqueta>
            </Link>
          );
        })}
        {!docs?.length && <p className={LISTA_VAZIA}>Nenhum documento aqui ainda.</p>}
      </div>
    </div>
  );
}
