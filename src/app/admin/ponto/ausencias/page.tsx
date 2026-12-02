import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirEquipe } from "@/lib/setores-servidor";
import { urlArquivo } from "@/lib/seguranca/link-arquivo";
import { setorPorId, type SetorId } from "@/lib/setores";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { Secao } from "@/components/admin/Painel";
import { LISTA, LISTA_VAZIA } from "@/components/admin/estilos";

export const metadata = { title: "Ausências e atestados" };

const TIPO: Record<string, string> = { abono: "Folga / abono", atestado: "Atestado médico" };
const dia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR");

/**
 * Ausências da equipe (documento da Diretoria corrigido pelo Carlos em
 * 02/12/2026): o gestor vê as ausências e os atestados (PDF ou foto) de quem
 * trabalha nos setores que ele gere; a Diretoria vê todos.
 */
export default async function Ausencias() {
  const user = await exigirEquipe();
  const admin = supabaseAdmin();
  const { data: eu } = await admin.from("profiles").select("setores_gestor").eq("user_id", user.id).maybeSingle();
  const diretoria = user.setores.includes("diretoria");
  const gere = ((eu?.setores_gestor ?? []) as SetorId[]);
  if (!diretoria && !gere.length) redirect("/admin/ponto");

  const desde = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const [{ data: equipe }, { data: ajustes }] = await Promise.all([
    admin.from("profiles").select("user_id, nome, setores").in("role", ["admin_central", "analista_arini"]).eq("ativo", true),
    admin.from("ponto_ajustes").select("*").in("tipo", ["abono", "atestado"]).gte("data", desde).order("data", { ascending: false }).limit(300),
  ]);
  const pessoa = new Map((equipe ?? []).map((p) => [p.user_id, p]));
  const visiveis = (ajustes ?? []).filter((a) => {
    if (diretoria) return true;
    const p = pessoa.get(a.user_id);
    return ((p?.setores ?? []) as string[]).some((s) => gere.includes(s as SetorId));
  });
  const hoje = new Date().toISOString().slice(0, 10);
  const ausentesHoje = visiveis.filter((a) => a.status !== "reprovado" && a.data <= hoje && (a.data_fim ?? a.data) >= hoje);

  return (
    <div className="max-w-5xl space-y-8">
      <CabecalhoPagina eyebrow={diretoria ? "Diretoria" : `Gestor · ${gere.map((s) => setorPorId(s)?.nome).join(", ")}`} titulo="Ausências e atestados"
        subtitulo="Folgas e atestados da equipe nos últimos 90 dias. O atestado é enviado pelo próprio funcionário em Meu ponto, em PDF ou foto. Quem aprova ou recusa é a Diretoria." />

      <Secao titulo={`Ausentes hoje (${ausentesHoje.length})`}>
        <div className={LISTA}>
          {ausentesHoje.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <span className="font-medium text-texto">{pessoa.get(a.user_id)?.nome ?? "—"}</span>
              <Etiqueta tom="ouro">{TIPO[a.tipo]}</Etiqueta>
              <span className="text-texto-2">até {dia(a.data_fim ?? a.data)}</span>
            </div>
          ))}
          {!ausentesHoje.length && <p className={LISTA_VAZIA}>Ninguém ausente hoje.</p>}
        </div>
      </Secao>

      <Secao titulo="Todas as ausências">
        <div className={LISTA}>
          {visiveis.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-texto">{pessoa.get(a.user_id)?.nome ?? "—"} · {TIPO[a.tipo]}</span>
                <span className="mt-0.5 block text-xs text-texto-2">
                  {dia(a.data)}{a.data_fim && a.data_fim !== a.data ? ` a ${dia(a.data_fim)}` : ""} · {a.motivo}
                </span>
              </span>
              <span className="flex items-center gap-3">
                {a.anexo_path && <a href={urlArquivo(a.anexo_path)} target="_blank" className="text-xs font-semibold text-verde hover:underline">Abrir o atestado</a>}
                <Etiqueta tom={a.status === "aprovado" ? "verde" : a.status === "reprovado" ? "critico" : "ouro"}>{a.status}</Etiqueta>
              </span>
            </div>
          ))}
          {!visiveis.length && <p className={LISTA_VAZIA}>Nenhuma ausência registrada.</p>}
        </div>
      </Secao>
    </div>
  );
}
