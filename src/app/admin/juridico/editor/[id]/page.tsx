import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { urlArquivo } from "@/lib/seguranca/link-arquivo";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { STATUS_DOC_LABEL, blocosValidos, type Bloco } from "@/lib/juridico-editor";
import { CONGELADOS, lerDocumento, travadoPorOutro, valoresDoDocumento } from "@/lib/juridico-editor-servidor";
import EditorDocumento, { type ClausulaBib, type Comentario, type Sugestao, type Versao } from "@/components/admin/juridico/EditorDocumento";

export const metadata = { title: "Documento" };

export default async function DocumentoJuridico({ params }: PageProps<"/admin/juridico/editor/[id]">) {
  const user = await exigirSetor("juridico", "diretoria", "comercial", "operacoes");
  const { id } = await params;
  const d = await lerDocumento(id);
  if (!d) notFound();
  const admin = supabaseAdmin();
  const [automaticos, { data: coms }, { data: sugs }, { data: vers }, { data: clausulas }, { data: equipe }, contrato, original, { data: env }] = await Promise.all([
    valoresDoDocumento({ ...d, campos: {} }),
    admin.from("juridico_comentarios").select("*").eq("documento_id", id).order("em"),
    admin.from("juridico_sugestoes").select("*").eq("documento_id", id).order("em", { ascending: false }).limit(200),
    admin.from("juridico_documento_versoes").select("numero, nota, por, em, blocos").eq("documento_id", id).order("numero", { ascending: false }).limit(40),
    admin.from("juridico_clausulas").select("id, titulo, texto, tags").eq("ativo", true).order("usos", { ascending: false }).order("titulo"),
    admin.from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]).neq("ativo", false).order("nome"),
    d.contrato_id ? admin.from("contratos_gerais").select("id, codigo, partes").eq("id", d.contrato_id).maybeSingle().then((r) => r.data) : null,
    d.arquivo_origem_id ? admin.from("juridico_arquivos").select("nome, storage_path").eq("id", d.arquivo_origem_id).maybeSingle().then((r) => r.data) : null,
    admin.from("juridico_assinaturas").select("id, status").eq("documento_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const nome = new Map((equipe ?? []).map((p) => [p.user_id as string, (p.nome as string | null) || "—"]));
  const quem = (u: string | null) => (u ? nome.get(u) ?? "—" : "sistema");
  const redige = user.setores.includes("juridico") || user.setores.includes("diretoria");
  const travadoPor = travadoPorOutro(d, user.id) ? quem(d.editando_por) : null;

  return (
    <div className="space-y-5">
      <Link href="/admin/juridico/editor" className="text-sm text-texto-2 hover:text-texto">← Editor de documentos</Link>
      <CabecalhoPagina eyebrow={`Jurídico · ${d.codigo}${d.modo === "analise" ? " · análise de minuta" : ""}`} titulo={d.titulo}
        subtitulo={contrato ? `Contrato ${contrato.codigo} · ${contrato.partes}` : undefined}
        acoes={<div className="flex flex-wrap gap-2">
          <Etiqueta tom={d.status === "assinado" ? "verde" : d.status === "enviado_assinatura" ? "alerta" : "neutro"}>{STATUS_DOC_LABEL[d.status]}</Etiqueta>
          {contrato && <Link href={`/admin/juridico/contratos/${contrato.id}`} className="btn-contorno px-3 py-1.5 text-xs">Abrir o contrato</Link>}
          {env && <Link href="/admin/juridico/assinaturas" className="btn-contorno px-3 py-1.5 text-xs">Acompanhar assinaturas</Link>}
        </div>} />
      <EditorDocumento
        doc={{
          id: d.id, codigo: d.codigo, titulo: d.titulo, modo: d.modo, status: d.status, comQuem: d.com_quem, rodada: d.rodada, parecer: d.parecer,
          blocos: d.blocos, campos: d.campos ?? {}, contrato: contrato ?? null,
          original: original ? { nome: original.nome, url: urlArquivo(original.storage_path) } : null,
        }}
        automaticos={automaticos}
        comentarios={(coms ?? []).map((c): Comentario => ({ id: c.id, bloco_id: c.bloco_id, parent_id: c.parent_id, texto: c.texto, por: quem(c.por), em: c.em, resolvido: !!c.resolvido_em }))}
        sugestoes={(sugs ?? []).map((s): Sugestao => ({ ...s, por: quem(s.por) }))}
        versoes={(vers ?? []).map((v): Versao => ({ numero: v.numero, nota: v.nota, por: quem(v.por), em: v.em, blocos: (blocosValidos(v.blocos) ?? []) as Bloco[] }))}
        clausulas={(clausulas ?? []) as ClausulaBib[]}
        equipe={(equipe ?? []).filter((p) => p.user_id !== user.id).map((p) => ({ id: p.user_id, nome: (p.nome as string) || "—" }))}
        podeRedigir={redige} travadoPor={travadoPor} congelado={CONGELADOS.includes(d.status)}
      />
    </div>
  );
}
