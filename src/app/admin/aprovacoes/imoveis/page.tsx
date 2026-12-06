import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AlertTriangle, Eye } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2, isDiretoria } from "@/lib/crm2/sessao";
import { Card, CardContent } from "@/components/crm2/ui/card";
import { Badge } from "@/components/crm2/ui/badge";
import { Button } from "@/components/crm2/ui/button";
import { BotaoAcao } from "@/components/crm2/BotaoAcao";
import { AprovacaoImovel, DecisaoRevisao } from "@/components/crm2/AprovacaoImovel";
import { formatDateTimeBR } from "@/lib/crm2/utils";

const SLA_DIAS = 3;
const DIA = 86_400_000;

/**
 * Inbox de aprovações do CRM antigo: captação (Operações aprova), material do
 * Marketing (Diretoria aprova), alterações de imóvel já aprovado e imóveis que
 * chegaram da Arini Negócios. Tudo nas mesmas regras da versão 1.
 */
async function assumir(form: FormData) {
  "use server";
  const perfil = await exigirCrm2(["diretoria", "operacoes", "administrativo"]);
  const pagina = "/admin/aprovacoes/imoveis";
  const id = String(form.get("imovel") ?? "");
  if (perfil.somenteLeitura || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) redirect(pagina);
  const { error } = await supabaseAdmin().rpc("fn_crm_assumir_captacao_institucional", { p_imovel: id, p_ator: perfil.id });
  if (error) redirect(pagina + "?resultado=" + (error.code === "P0002" ? "alterada" : "falha"));
  revalidatePath(pagina);
  revalidatePath("/admin/aprovacoes");
  redirect(pagina + "?resultado=assumida");
}

export default async function AprovacoesCrm2({ searchParams }: { searchParams: Promise<{ resultado?: string }> }) {
  const { resultado } = await searchParams;
  const profile = await exigirCrm2(["diretoria", "operacoes", "administrativo"]);
  const ops = !profile.somenteLeitura && (profile.setores.includes("operacoes") || profile.setores.includes("administrativo"));
  const podePublicar = !profile.somenteLeitura && profile.setores.includes("operacoes");
  const dir = !profile.somenteLeitura && isDiretoria(profile);
  const admin = supabaseAdmin();
  const [{ data: captacao }, { data: marketing }, { data: revisoes }, institucionais] = await Promise.all([
    admin.from("properties").select("id, codigo, titulo, status, updated_at, caracteristicas").eq("demonstracao", false)
      .in("status", ["pendente", "em_analise"]).order("updated_at", { ascending: true }).limit(200),
    admin.from("properties").select("id, codigo, titulo, updated_at, marketing_enviado_em").eq("marketing_status", "aguardando_aprovacao").order("updated_at").limit(200),
    admin.from("property_revisions").select("id, property_id, dados, created_at, property:properties(codigo, titulo)").eq("status", "pendente").order("created_at").limit(200),
    admin.from("crm_captacoes_para_assumir").select("id,codigo,titulo,status_origem,criado_em_antigo").order("criado_em_antigo"),
  ]);
  if (institucionais.error) throw Error("Falha ao carregar as captações institucionais.");
  const agora = Date.now();
  const atraso = (desde: string) => Math.floor((agora - new Date(desde).getTime()) / DIA);
  const vazio = !(captacao ?? []).length && !(marketing ?? []).length && !(revisoes ?? []).length && !institucionais.data.length;

  return (
    <div className="crm2 space-y-6">
      <div>
        <h1 className="font-display text-3xl text-arini">Aprovações</h1>
        <p className="text-muted-foreground mt-1">Inbox central de imóveis aguardando aprovação (captação, marketing e alterações).</p>
      </div>
      {resultado && <p role="status">{resultado === "assumida" ? "Captação encaminhada para análise." : resultado === "alterada" ? "Outro responsável já assumiu a captação ou sua situação mudou." : "Falha ao encaminhar a captação."}</p>}
      {!!institucionais.data.length && <section className="space-y-3">
        <h2 className="text-xl font-semibold">Captações da imobiliária aguardando responsável</h2>
        {institucionais.data.map(p => <Card key={p.id}><CardContent className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div><Link className="font-semibold text-arini hover:underline" href={`/admin/captacao/${p.id}`}>{p.codigo} — {p.titulo}</Link>
            <p className="text-sm text-muted-foreground">{p.status_origem === "aguardando_aprovacao_captacao" ? "Aguardava aprovação de captação na imobiliária." : "Ficha histórica para conferência documental na Arini Brasil."}</p></div>
          {!profile.somenteLeitura && <form action={assumir}><input type="hidden" name="imovel" value={p.id} />
            <Button size="sm" variant="outline" type="submit">Assumir responsabilidade e enviar para análise</Button></form>}
        </CardContent></Card>)}
      </section>}
      {vazio && <Card><CardContent className="py-16 text-center text-muted-foreground">Nada pendente. 🎉</CardContent></Card>}

      {(captacao ?? []).map((p) => {
        const dias = atraso(p.updated_at as string);
        const origem = (p.caracteristicas as Record<string, unknown> | null)?.origem === "arini_negocios";
        return (
          <Card key={p.id as string} className={dias >= SLA_DIAS ? "border-red-300 bg-red-50" : ""}>
            <CardContent className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-sm flex-wrap">
                  <Badge variant="gold">captação</Badge>
                  {origem && <Badge variant="outline">veio da Arini Negócios</Badge>}
                  {dias >= SLA_DIAS && <Badge variant="danger" className="inline-flex items-center gap-1"><AlertTriangle size={12} /> Atrasado ({dias}d)</Badge>}
                  <span className="text-xs text-muted-foreground">aguardando desde {formatDateTimeBR(p.updated_at as string)}</span>
                </div>
                <Link href={`/admin/captacao/${p.id}`} className="mt-2 inline-block font-semibold text-arini hover:underline">{p.codigo as string} — {(p.titulo as string) ?? ""}</Link>
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <Button asChild variant="outline" size="sm"><Link href={`/admin/captacao/${p.id}`}><Eye size={14} /> Ver detalhes</Link></Button>
                {ops ? <AprovacaoImovel propertyId={p.id as string} status={p.status as string} publicar={podePublicar} /> : <span className="text-xs text-muted-foreground">Quem aprova é Operações.</span>}
              </div>
            </CardContent>
          </Card>
        );
      })}

      {(marketing ?? []).map((p) => {
        const desde = (p.marketing_enviado_em as string | null) ?? (p.updated_at as string);
        return (
          <Card key={"m" + p.id}>
            <CardContent className="p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-sm flex-wrap">
                  <Badge variant="gold">marketing</Badge>
                  <span className="text-xs text-muted-foreground">aguardando desde {formatDateTimeBR(desde)}</span>
                </div>
                <Link href={`/admin/marketing/imoveis/${p.id}`} className="mt-2 inline-block font-semibold text-arini hover:underline">{p.codigo as string} — {(p.titulo as string) ?? ""}</Link>
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <Button asChild variant="outline" size="sm"><Link href={`/admin/marketing/imoveis/${p.id}`}><Eye size={14} /> Ver material</Link></Button>
                {dir && (
                  <span className="flex gap-2">
                    <BotaoAcao url="/api/admin/imoveis/fluxo" corpo={{ property_id: p.id, acao: "aprovar" }} variant="gold" size="sm">Aprovar</BotaoAcao>
                    <BotaoAcao url="/api/admin/imoveis/fluxo" corpo={{ property_id: p.id, acao: "ajustes" }} variant="outline" size="sm" pedirTexto="O que precisa ajustar?" textoObrigatorio>Pedir ajustes</BotaoAcao>
                  </span>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}

      {(revisoes ?? []).map((r) => {
        const prop = r.property as unknown as { codigo: string; titulo: string | null } | null;
        const dados = (r.dados ?? {}) as Record<string, unknown>;
        return (
          <Card key={"r" + r.id}>
            <CardContent className="p-5 flex flex-wrap items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-sm flex-wrap">
                  <Badge variant="gold">alteração</Badge>
                  <span className="text-xs text-muted-foreground">desde {formatDateTimeBR(r.created_at as string)}</span>
                </div>
                <Link href={`/admin/captacao/${r.property_id}`} className="mt-2 inline-block font-semibold text-arini hover:underline">{prop?.codigo ?? "Imóvel"} — {prop?.titulo ?? ""}</Link>
                <ul className="mt-2 text-sm text-muted-foreground space-y-0.5">
                  {Object.entries(dados).map(([k, v]) => <li key={k}><strong>{k}</strong>: {v == null || v === "" ? "—" : String(v).slice(0, 160)}</li>)}
                </ul>
              </div>
              {podePublicar && <DecisaoRevisao revisaoId={r.id as string} />}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
