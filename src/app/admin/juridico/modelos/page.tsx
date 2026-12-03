import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import GerirModelos from "@/components/admin/juridico/GerirModelos";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";

export const metadata = { title: "Modelos e cláusulas" };

export default async function ModelosJuridico() {
  const user = await exigirSetor("juridico", "diretoria", "comercial", "operacoes");
  const admin = supabaseAdmin();
  const [{ data: modelos, error }, { data: clausulas }] = await Promise.all([
    admin.from("juridico_modelos").select("id, nome, tipo, descricao, blocos, ativo").order("ativo", { ascending: false }).order("nome"),
    admin.from("juridico_clausulas").select("id, titulo, texto, tags, usos").eq("ativo", true).order("titulo"),
  ]);
  if (error) return <AvisoMigration numero="0189" nome="editor e assinatura do Jurídico" />;
  return (
    <div className="max-w-5xl space-y-6">
      <Link href="/admin/juridico/editor" className="text-sm text-texto-2 hover:text-texto">← Editor de documentos</Link>
      <CabecalhoPagina eyebrow="Jurídico" titulo="Modelos e cláusulas"
        subtitulo="Os modelos são o ponto de partida dos documentos; a biblioteca guarda cláusulas prontas para inserir. O Jurídico ajusta tudo por aqui, sem ajuda técnica." />
      <GerirModelos podeEditar={user.setores.includes("juridico") || user.setores.includes("diretoria")}
        modelos={(modelos ?? []).map((m) => ({ id: m.id, nome: m.nome, tipo: m.tipo, descricao: m.descricao, ativo: m.ativo, clausulas: Array.isArray(m.blocos) ? m.blocos.length : 0 }))}
        clausulas={(clausulas ?? []).map((c) => ({ ...c, tags: c.tags ?? [] }))} />
    </div>
  );
}
