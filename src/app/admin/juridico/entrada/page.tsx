import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirEquipe } from "@/lib/setores-servidor";
import { ENTRADA_LABEL, ENTRADA_STATUS, diasAte, type EntradaStatus } from "@/lib/juridico-setor";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { LISTA, LISTA_VAZIA, aba } from "@/components/admin/estilos";
import { dataBR, dataHoraBR } from "@/components/admin/Painel";
import ConferirEntrada from "@/components/admin/juridico/ConferirEntrada";
import NovaEntrada from "@/components/admin/juridico/NovaEntrada";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";

export const metadata = { title: "Entrada / A conferir" };

const ORIGEM: Record<string, string> = { documento_cliente: "Docs. de cliente", documento_imovel: "Docs. de imóvel", manual: "Enviado por um setor" };
const TOM: Record<EntradaStatus, "neutro" | "ouro" | "alerta" | "verde" | "critico"> = {
  nova: "ouro", em_conferencia: "neutro", pendente: "alerta", aprovada: "verde", ressalva: "critico",
};

/**
 * Fila "Entrada / A conferir" (Setor 02 §6 e Anexo §4 Situação 3): sempre que
 * documentos de cliente ou de imóvel entram no sistema, em qualquer setor,
 * vira uma tarefa aqui sozinha (vários documentos do mesmo cliente ou imóvel
 * formam uma tarefa só). Prazos curtos e tarefas paradas aparecem no topo.
 */
export default async function EntradaJuridico({ searchParams }: PageProps<"/admin/juridico/entrada">) {
  const user = await exigirEquipe();
  const juridico = user.setores.includes("juridico") || user.setores.includes("diretoria");
  const sp = await searchParams;
  const filtro = typeof sp.status === "string" ? sp.status : "abertas";
  const admin = supabaseAdmin();
  let q = admin.from("juridico_entrada").select("*, property:properties(id, codigo, titulo)").order("created_at", { ascending: false }).limit(300);
  if (!juridico) q = q.eq("enviado_por", user.id);
  const [{ data, error }, { data: equipe }] = await Promise.all([
    q, admin.from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]),
  ]);
  const nome = new Map((equipe ?? []).map((p) => [p.user_id, (p.nome as string | null) ?? "—"]));
  const todas = data ?? [];
  const abertas = (s: string) => ["nova", "em_conferencia", "pendente"].includes(s);
  const lista = todas
    .filter((t) => filtro === "todas" || (filtro === "abertas" ? abertas(t.status) : t.status === filtro))
    .map((t) => {
      const parada = abertas(t.status) && (Date.now() - new Date(t.updated_at).getTime()) > 3 * 86_400_000;
      const dPrazo = diasAte(t.prazo);
      return { ...t, parada, urgente: dPrazo !== null && dPrazo <= 2 && abertas(t.status) };
    })
    .sort((a, b) => Number(b.urgente) - Number(a.urgente) || Number(b.parada) - Number(a.parada));

  return (
    <div className="space-y-6">
      <CabecalhoPagina eyebrow="Jurídico" titulo="Entrada / A conferir"
        subtitulo={juridico
          ? "Tudo o que chega de outros setores para conferir. Abra, aplique o checklist e responda: Aprovada, Pendente (dizendo o que falta) ou Com ressalva. A resposta volta para quem enviou."
          : "O que você enviou ao Jurídico e a resposta de cada envio."}
        acoes={<NovaEntrada />} />
      {error ? <AvisoMigration /> : (
        <>
          <nav className="flex flex-wrap gap-2">
            <Link href="/admin/juridico/entrada" className={aba(filtro === "abertas")}>Em aberto <span className="tabular-nums opacity-80">{todas.filter((t) => abertas(t.status)).length}</span></Link>
            {ENTRADA_STATUS.map((s) => (
              <Link key={s.id} href={`/admin/juridico/entrada?status=${s.id}`} className={aba(filtro === s.id)}>{s.rotulo} <span className="tabular-nums opacity-80">{todas.filter((t) => t.status === s.id).length}</span></Link>
            ))}
            <Link href="/admin/juridico/entrada?status=todas" className={aba(filtro === "todas")}>Todas</Link>
          </nav>
          <div className={LISTA}>
            {lista.map((t) => {
              const im = t.property as { id: string; codigo: string; titulo: string } | null;
              return (
                <div key={t.id} className={"flex flex-wrap items-start justify-between gap-4 px-5 py-4 " + (t.urgente ? "bg-critico/5" : "")}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-texto">{t.titulo}</p>
                    <p className="mt-0.5 text-xs text-texto-2">
                      {ORIGEM[t.origem]} · {t.documentos} documento(s) · enviado {dataHoraBR(t.created_at)}{t.enviado_por ? ` por ${nome.get(t.enviado_por)}` : ""}
                      {t.responsavel ? ` · com ${nome.get(t.responsavel)}` : ""}{t.prazo ? ` · prazo ${dataBR(t.prazo)}` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <Etiqueta tom={TOM[t.status as EntradaStatus]}>{ENTRADA_LABEL[t.status as EntradaStatus]}</Etiqueta>
                      {t.urgente && <Etiqueta tom="critico">prazo curto</Etiqueta>}
                      {t.parada && <Etiqueta tom="alerta">parada há mais de 3 dias</Etiqueta>}
                      {im && <Link href={`/admin/imoveis/${im.id}`} className="font-semibold text-verde hover:underline">Abrir o imóvel {im.codigo}</Link>}
                      {t.origem === "documento_cliente" && <Link href={`/admin/registros/documentos-clientes?q=${encodeURIComponent(t.cliente_nome ?? "")}`} className="font-semibold text-verde hover:underline">Ver documentos do cliente</Link>}
                    </div>
                    {t.motivo && <p className="mt-1.5 text-sm text-texto-2">{t.motivo}</p>}
                  </div>
                  {juridico && <ConferirEntrada id={t.id} status={t.status as EntradaStatus} />}
                </div>
              );
            })}
            {!lista.length && <p className={LISTA_VAZIA}>Nada para conferir aqui.</p>}
          </div>
        </>
      )}
    </div>
  );
}
