import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { blocosValidos } from "@/lib/juridico-editor";
import EditorModelo from "@/components/admin/juridico/EditorModelo";

export const metadata = { title: "Modelo" };

export default async function ModeloJuridico({ params }: PageProps<"/admin/juridico/modelos/[id]">) {
  const user = await exigirSetor("juridico", "diretoria", "comercial", "operacoes");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: m } = await supabaseAdmin().from("juridico_modelos").select("id, nome, tipo, descricao, blocos").eq("id", id).maybeSingle();
  if (!m) notFound();
  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/admin/juridico/modelos" className="text-sm text-texto-2 hover:text-texto">← Modelos e cláusulas</Link>
      <CabecalhoPagina eyebrow="Jurídico · modelo" titulo={m.nome} subtitulo="Mudanças aqui valem para os próximos documentos. Os que já existem não mudam." />
      <EditorModelo podeEditar={user.setores.includes("juridico") || user.setores.includes("diretoria")}
        modelo={{ id: m.id, nome: m.nome, tipo: m.tipo, descricao: m.descricao, blocos: blocosValidos(m.blocos) ?? [] }} />
    </div>
  );
}
