import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { numeroClausula, type Bloco } from "@/lib/juridico-editor";
import AssinarDocumento from "./AssinarDocumento";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assinatura de documento · ARINI", robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROBO = /whatsapp|facebookexternalhit|telegrambot|slackbot|twitterbot|linkedinbot|bot|preview|crawler|spider/i;

function Paragrafo({ texto }: { texto: string }) {
  return <>{texto.split(/(\*\*[^*]+\*\*)/g).map((p, i) => p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>)}</>;
}

/** Página pública do signatário: confere o documento e assina com nome completo e CPF. */
export default async function Assinar({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!UUID.test(token)) notFound();
  const admin = supabaseAdmin();
  const { data: s } = await admin.from("juridico_signatarios").select("id, assinatura_id, nome, papel, status, assinado_em").eq("token", token).maybeSingle();
  if (!s) notFound();
  const { data: env } = await admin.from("juridico_assinaturas").select("id, titulo, status, pdf_hash, conteudo, prazo, mensagem").eq("id", s.assinatura_id).maybeSingle();
  if (!env) notFound();
  const { data: todos } = await admin.from("juridico_signatarios").select("nome, papel, status").eq("assinatura_id", env.id).order("ordem");
  const ua = (await headers()).get("user-agent") ?? "";
  if (s.status === "pendente" && env.status === "aberta" && !ROBO.test(ua))
    await admin.from("juridico_signatarios").update({ status: "visualizou", visto_em: new Date().toISOString() }).eq("id", s.id).eq("status", "pendente");
  const blocos = (Array.isArray(env.conteudo) ? env.conteudo : []) as Bloco[];
  const vencido = !!env.prazo && new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) > env.prazo;
  let n = 0;

  return (
    <main className="min-h-[100dvh] bg-[#0A2219] px-4 py-8 text-[#F2F2EC]">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <div className="space-y-1 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#D3DCD2]">ARINI · assinatura eletrônica</p>
          <h1 className="lp-display text-3xl uppercase">{env.titulo}</h1>
          <p className="text-sm text-[#B3C3B8]">Para {s.nome} ({s.papel})</p>
        </div>
        {env.mensagem && <p className="rounded-2xl border border-[#F2F2EC]/15 bg-[#F2F2EC]/5 px-4 py-3 text-sm">{env.mensagem}</p>}
        <div className="rounded-2xl bg-[#F7F6F0] p-5 text-[#17231C] shadow-lg sm:p-8">
          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1 text-[0.95rem] leading-relaxed">
            {blocos.map((b) => (
              <div key={b.id}>
                {b.titulo.trim() && <p className="font-semibold uppercase">{numeroClausula(++n)} – {b.titulo}</p>}
                <p className="whitespace-pre-wrap text-justify"><Paragrafo texto={b.texto} /></p>
              </div>
            ))}
          </div>
        </div>
        <p className="text-center text-xs text-[#B3C3B8]">
          <a href={`/api/assinar/${token}`} target="_blank" rel="noreferrer" className="font-semibold text-[#D9BD6F] underline underline-offset-4">Abrir o PDF</a>
          {" · "}código de conferência (SHA-256): <span className="break-all font-mono">{env.pdf_hash}</span>
        </p>
        <div className="rounded-2xl border border-[#F2F2EC]/15 bg-[#F2F2EC]/5 p-4 text-sm">
          <p className="mb-2 font-semibold">Quem assina</p>
          {(todos ?? []).map((t, i) => (
            <p key={i} className="flex justify-between gap-2 text-[#D3DCD2]"><span>{t.nome} · {t.papel}</span><span>{t.status === "assinou" ? "assinou" : t.status === "recusou" ? "recusou" : "aguardando"}</span></p>
          ))}
        </div>
        <AssinarDocumento token={token} hash={env.pdf_hash} nomeCadastro={s.nome}
          situacao={env.status === "cancelada" ? "cancelado" : s.status === "assinou" ? "assinou" : s.status === "recusou" ? "recusou" : env.status === "concluida" ? "concluido" : vencido ? "vencido" : "aberto"}
          concluido={env.status === "concluida"} />
        <p className="text-center text-[11px] text-[#B3C3B8]">Assinatura eletrônica nos termos do art. 10, § 2º, da MP nº 2.200-2/2001 e da Lei nº 14.063/2020. Ao assinar, ficam registrados data, hora, IP e aparelho. Este link é pessoal: não repasse.</p>
      </div>
    </main>
  );
}
