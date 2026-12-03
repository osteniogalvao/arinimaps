import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { urlArquivo } from "@/lib/seguranca/link-arquivo";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import ArvorePastas, { type Arquivo, type Pasta } from "@/components/admin/juridico/ArvorePastas";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";
import type { ModoId } from "@/lib/juridico-setor";

export const metadata = { title: "Documentos do Jurídico" };

/** Arquivo oficial do Jurídico em pastas (Setor 02 §4). */
export default async function PastasJuridico() {
  await exigirSetor("juridico", "diretoria");
  const admin = supabaseAdmin();
  const [{ data: pastas, error }, { data: arquivos }, { data: equipe }, { data: lidos }] = await Promise.all([
    admin.from("juridico_pastas").select("id, parent_id, nome, cor, ordem, apagado_em").order("ordem").order("nome"),
    admin.from("juridico_arquivos").select("id, pasta_id, nome, storage_path, modo, status, tamanho, created_at, enviado_por, apagado_em").order("created_at", { ascending: false }).limit(2000),
    admin.from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]),
    // 0189: quais arquivos já tiveram o texto lido (sem a migration, nenhum)
    admin.from("juridico_arquivos").select("id").not("texto_ocr", "is", null).limit(5000),
  ]);
  const lido = new Set((lidos ?? []).map((x) => x.id as string));
  const nome = new Map((equipe ?? []).map((p) => [p.user_id, p.nome as string | null]));
  return (
    <div className="space-y-6">
      <CabecalhoPagina eyebrow="Jurídico" titulo="Documentos (pastas)"
        subtitulo="O arquivo oficial do Jurídico, organizado como as pastas de um notebook. Crie subpastas, arraste pastas e arquivos para mover, e restaure da lixeira o que foi apagado sem querer." />
      {error ? <AvisoMigration /> : (
        <ArvorePastas podeEditar pastas={(pastas ?? []) as Pasta[]} arquivos={(arquivos ?? []).map((a): Arquivo => ({
          id: a.id, pasta_id: a.pasta_id, nome: a.nome, url: urlArquivo(a.storage_path), modo: a.modo as ModoId, status: a.status, tamanho: a.tamanho,
          criado: new Date(a.created_at).toLocaleDateString("pt-BR"), por: a.enviado_por ? nome.get(a.enviado_por) ?? null : null, apagado_em: a.apagado_em, lido: lido.has(a.id),
        }))} />
      )}
    </div>
  );
}
