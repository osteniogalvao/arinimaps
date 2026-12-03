import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { urlArquivo } from "@/lib/seguranca/link-arquivo";
import { decifrar } from "@/lib/seguranca/cripto";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { dataBR, dataHoraBR } from "@/components/admin/Painel";
import { SIGNATARIO_LABEL, mascararCpf } from "@/lib/juridico-editor";
import { linkAssinatura } from "@/lib/juridico-editor-servidor";
import { CancelarEnvio, LinkSignatario } from "@/components/admin/juridico/AcoesAssinatura";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";

export const metadata = { title: "Assinaturas" };

const TOM_ENV = { aberta: "alerta", concluida: "verde", cancelada: "critico" } as const;
const ROT_ENV = { aberta: "Aguardando assinaturas", concluida: "Assinado por todos", cancelada: "Cancelado" } as const;

/** Acompanhamento das assinaturas eletrônicas: quem já assinou, quem falta, links e PDF assinado. */
export default async function AssinaturasJuridico({ searchParams }: PageProps<"/admin/juridico/assinaturas">) {
  const user = await exigirSetor("juridico", "diretoria", "comercial");
  const sp = await searchParams;
  const ver = sp.ver === "todas" ? "todas" : "abertas";
  const admin = supabaseAdmin();
  let q = admin.from("juridico_assinaturas").select("*, documento:juridico_documentos(id, codigo), contrato:contratos_gerais(id, codigo)").order("created_at", { ascending: false }).limit(150);
  if (ver === "abertas") q = q.eq("status", "aberta");
  const { data: envs, error } = await q;
  if (error) return <AvisoMigration numero="0189" nome="editor e assinatura do Jurídico" />;
  const ids = (envs ?? []).map((e) => e.id);
  const { data: sigs } = ids.length ? await admin.from("juridico_signatarios").select("*").in("assinatura_id", ids).order("ordem") : { data: [] };
  const redige = user.setores.includes("juridico") || user.setores.includes("diretoria");

  return (
    <div className="max-w-5xl space-y-6">
      <CabecalhoPagina eyebrow="Jurídico" titulo="Assinaturas eletrônicas"
        subtitulo="Cada pessoa assina pelo próprio link, com nome completo e CPF. Fica registrado data, hora, IP, aparelho e o código (hash) do PDF. O sistema lembra quem falta a cada 2 dias." />
      <div className="flex gap-2">
        {[["abertas", "Aguardando"], ["todas", "Todas"]].map(([id, r]) => (
          <Link key={id} href={`/admin/juridico/assinaturas?ver=${id}`} className={"rounded-full border px-3 py-1.5 text-xs font-semibold " + (ver === id ? "border-verde bg-verde text-fundo" : "border-linha text-texto-2")}>{r}</Link>
        ))}
      </div>
      {(envs ?? []).map((env) => {
        const doc = env.documento as unknown as { id: string; codigo: string } | null;
        const ct = env.contrato as unknown as { id: string; codigo: string } | null;
        const lista = (sigs ?? []).filter((s) => s.assinatura_id === env.id);
        const feitas = lista.filter((s) => s.status === "assinou").length;
        return (
          <div key={env.id} className="cartao space-y-3 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 font-semibold text-texto">{env.titulo}</p>
              <Etiqueta tom={TOM_ENV[env.status as keyof typeof TOM_ENV]}>{ROT_ENV[env.status as keyof typeof ROT_ENV]} · {feitas}/{lista.length}</Etiqueta>
            </div>
            <p className="text-xs text-texto-2">
              Enviado {dataHoraBR(env.created_at)}{env.prazo ? ` · prazo ${dataBR(env.prazo)}` : ""}{doc ? <> · <Link className="text-verde" href={`/admin/juridico/editor/${doc.id}`}>{doc.codigo}</Link></> : null}
              {ct ? <> · <Link className="text-verde" href={`/admin/juridico/contratos/${ct.id}`}>{ct.codigo}</Link></> : null}
              {" · "}hash {String(env.pdf_hash).slice(0, 16)}…
            </p>
            <div className="divide-y divide-linha rounded-xl border border-linha">
              {lista.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-texto">{s.nome}</span> <span className="text-xs text-texto-2">· {s.papel} · CPF {mascararCpf(decifrar(s.cpf))}</span>
                    <span className="block text-xs text-texto-2">
                      {s.status === "assinou" ? `Assinou em ${dataHoraBR(s.assinado_em)} · IP ${s.ip ?? "—"}`
                        : s.status === "recusou" ? `Recusou em ${dataHoraBR(s.recusado_em)}: ${s.motivo ?? ""}`
                          : `${s.enviado_em ? `Link enviado ${dataHoraBR(s.enviado_em)} (${(s.canais ?? []).join(", ")})` : "Link ainda não enviado"}${s.visto_em ? ` · abriu ${dataHoraBR(s.visto_em)}` : ""}${s.lembretes ? ` · ${s.lembretes} lembrete(s)` : ""}`}
                    </span>
                  </span>
                  <Etiqueta tom={s.status === "assinou" ? "verde" : s.status === "recusou" ? "critico" : s.status === "visualizou" ? "ouro" : "neutro"}>{SIGNATARIO_LABEL[s.status]}</Etiqueta>
                  {redige && env.status === "aberta" && s.status !== "assinou" && <LinkSignatario envId={env.id} sigId={s.id} link={linkAssinatura(s.token)} aberto={s.status !== "recusou"} />}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
              <a className="text-verde" href={urlArquivo(env.pdf_path)} target="_blank" rel="noreferrer">PDF enviado</a>
              {env.final_path && <a className="text-verde" href={urlArquivo(env.final_path)} target="_blank" rel="noreferrer">PDF assinado (com registro)</a>}
              {redige && env.status === "aberta" && <CancelarEnvio envId={env.id} />}
            </div>
          </div>
        );
      })}
      {!envs?.length && <p className="cartao px-5 py-10 text-center text-sm text-texto-2">{ver === "abertas" ? "Nenhum documento aguardando assinatura." : "Nenhum envio ainda."} Envie pelo botão “Enviar para assinar” no editor.</p>}
    </div>
  );
}
