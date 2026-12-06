import { redirecionarImovelAntigo } from "@/lib/imovel/origem-negocios";
import { daCarteira, soCaptacoesProprias } from "@/lib/crm2/acesso-captacao";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, ExternalLink, MapPin, Send, Megaphone, Trash2, Map as MapaIcone } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2, isDiretoria } from "@/lib/crm2/sessao";
import { lerImovel, nomesEquipe, urlMidia } from "@/lib/crm2/imoveis";
import { StatusBadge } from "@/components/crm2/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { Badge } from "@/components/crm2/ui/badge";
import { Button } from "@/components/crm2/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/crm2/ui/tabs";
import { BotaoAcao } from "@/components/crm2/BotaoAcao";
import { AprovacaoImovel, DecisaoRevisao } from "@/components/crm2/AprovacaoImovel";
import { FotosImovel } from "@/components/crm2/FotosImovel";
import { Observacoes } from "@/components/crm2/Observacoes";
import { DadosCaptacaoHistorica, DadosPartes } from "@/components/crm/DadosImobiliarios";
import { DocumentosImovel } from "@/components/crm2/DocumentosImovel";
import { formatArea, formatCurrencyBRL, formatDateBR, formatDateTimeBR } from "@/lib/crm2/utils";
import { CATEGORY_LABELS, PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";
import { FLUXO_STATUS } from "@/lib/fluxo-imovel";
import { STATUS_LABEL } from "@/lib/format";

const PRE_APROVACAO = ["rascunho", "pendente", "em_analise", "correcao", "reprovado"];

/** Ficha do imóvel do CRM antigo (captacao/[id]) sobre os dados do Arini Brasil. */
export default async function FichaImovelV2({ params }: { params: Promise<{ id: string }> }) {
  const profile = await exigirCrm2(["operacoes", "comercial", "marketing", "juridico", "administrativo", "captacao"]);
  const { id } = await params;
  const p = await lerImovel(id);
  if (!p) return redirecionarImovelAntigo(id, profile, "captacao");
  if (soCaptacoesProprias(profile.setores) && !daCarteira(profile.id, p)) notFound();
  const admin = supabaseAdmin();
  const [{ data: media }, { data: obs }, { data: fluxo }, { data: audit }, { data: revisao }, nomes] = await Promise.all([
    admin.from("property_media").select("id, tipo, storage_path, capa, ordem").eq("property_id", id).order("capa", { ascending: false }).order("ordem"),
    admin.from("imovel_observacoes").select("id, setor, texto, autor, created_at").eq("property_id", id).order("created_at", { ascending: false }).limit(100),
    admin.from("imovel_fluxo_eventos").select("id, acao, de_status, para_status, texto, autor, created_at").eq("property_id", id).order("created_at", { ascending: false }).limit(100),
    admin.from("audit_log").select("id, acao, user_id, created_at, dados_depois").eq("property_id", id).order("created_at", { ascending: false }).limit(100),
    admin.from("property_revisions").select("id, dados, dados_anteriores, created_at, created_by").eq("property_id", id).eq("status", "pendente").maybeSingle(),
    nomesEquipe(),
  ]);

  const s = profile.setores;
  const operacoes = !profile.somenteLeitura && (s.includes("operacoes") || s.includes("administrativo"));
  const podePublicar = !profile.somenteLeitura && s.includes("operacoes");
  const diretoria = !profile.somenteLeitura && isDiretoria(profile);
  const souCaptador = p.captador_user_id === profile.id || p.created_by === profile.id;
  const canEdit = !profile.somenteLeitura && (operacoes || (s.includes("captacao") && souCaptador));
  const canDelete = canEdit && PRE_APROVACAO.includes(p.status) && (profile.gestor || s.includes("administrativo") || souCaptador);
  const aguardaCaptacao = ["pendente", "em_analise"].includes(p.status);
  const aguardaMarketing = p.marketing_status === "aguardando_aprovacao";
  const cap = (p.caracteristicas.captacao_info ?? null) as { equipamentos?: string[]; materiais?: string[]; placa?: boolean; link_midias?: string; relatorio?: string } | null;
  const mapsHref = (p.caracteristicas.maps_url as string | undefined)
    || (p.endereco ? `https://www.google.com/maps?q=${encodeURIComponent([p.endereco, p.bairro, p.cidade, p.uf].filter(Boolean).join(", "))}` : null);

  const historico = [
    ...(fluxo ?? []).map((f) => ({ id: "f" + f.id, em: f.created_at as string, quem: nomes.get(f.autor as string) ?? "—", texto: `Marketing: ${FLUXO_STATUS[f.para_status as string] ?? f.acao}${f.texto ? ` — ${f.texto}` : ""}` })),
    ...(audit ?? []).map((a) => ({ id: "a" + a.id, em: a.created_at as string, quem: nomes.get(a.user_id as string) ?? "Sistema", texto: rotuloAuditoria(a.acao as string, a.dados_depois) })),
  ].sort((a, b) => b.em.localeCompare(a.em));

  return (
    <div className="crm2 space-y-6 max-w-5xl">
      {p.status === "correcao" && p.motivo_correcao && (
        <div className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"><strong>Correção pedida:</strong> {p.motivo_correcao}</div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs text-muted-foreground font-mono">{p.codigo}</div>
          <h1 className="font-display text-3xl text-arini">{p.titulo || PROPERTY_TYPE_LABELS[p.tipoNegocios]}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline">{PROPERTY_TYPE_LABELS[p.tipoNegocios] ?? p.tipoNegocios}</Badge>
            <Badge variant="gold">{CATEGORY_LABELS[p.categoria] ?? p.categoria}</Badge>
            <StatusBadge status={p.etapa} />
            <Badge variant="muted">Arini Brasil: {STATUS_LABEL[p.status] ?? p.status}</Badge>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs uppercase text-muted-foreground">Valor</div>
          <div className="text-3xl text-gold-gradient font-semibold">{formatCurrencyBRL(p.valor)}</div>
          <div className="mt-3 flex flex-wrap gap-2 justify-end">
            {canEdit && (
              <Button asChild variant="gold" size="sm"><Link href={`/admin/captacao/${p.id}/editar`}><Pencil size={14} /> Editar imóvel</Link></Button>
            )}
            {["publicado", "em_negociacao"].includes(p.status) && (
              <Button asChild variant="ghost" size="sm"><Link href={`/imovel/${p.codigo}`} target="_blank"><ExternalLink size={14} /> Ver no site</Link></Button>
            )}
            {s.some((setor) => ["operacoes", "juridico", "comercial", "marketing"].includes(setor)) && <Button asChild variant="ghost" size="sm"><Link href={`/admin/imoveis/${p.id}`}><MapaIcone size={14} /> Divisa e ficha completa</Link></Button>}
            {canDelete && (
              <BotaoAcao url="/api/crm2/imoveis" metodo="PATCH" corpo={{ id: p.id, acao: "excluir" }} variant="ghost" size="sm" className="text-red-600"
                confirmar={`Excluir o imóvel ${p.codigo}? Ele sai das listas (fica inativo).`} depois="/admin/captacao"><Trash2 size={14} /> Excluir</BotaoAcao>
            )}
          </div>
          {canEdit && ["rascunho", "correcao"].includes(p.status) && (
            <div className="mt-2 flex justify-end">
              <BotaoAcao url="/api/crm2/imoveis" metodo="PATCH" corpo={{ id: p.id, acao: "enviar" }} variant="gold" size="sm">
                <Send size={14} /> {p.status === "correcao" ? "Reenviar para aprovação" : "Enviar para aprovação"}
              </BotaoAcao>
            </div>
          )}
          {operacoes && p.status === "aprovado" && !p.marketing_status && (
            <div className="mt-2 flex justify-end">
              <BotaoAcao url="/api/admin/imoveis/fluxo" corpo={{ property_id: p.id, acao: "enviar" }} variant="outline" size="sm"
                pedirTexto="Recado para o Marketing (opcional)"><Megaphone size={14} /> Enviar para o Marketing</BotaoAcao>
            </div>
          )}
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Visão geral</TabsTrigger>
          <TabsTrigger value="history">Histórico</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          {operacoes && aguardaCaptacao && (
            <Card className="border-gold/40 bg-gold/5">
              <CardHeader><CardTitle>Aprovação pendente — etapa captação</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted-foreground max-w-md">Revise as informações, as mídias e os documentos e decida. Para aprovar, a matrícula precisa estar conferida em Documentos.</p>
                <AprovacaoImovel propertyId={p.id} status={p.status} />
              </CardContent>
            </Card>
          )}
          {podePublicar && ["aprovado", "suspenso"].includes(p.status) && (
            <Card className="border-gold/40 bg-gold/5">
              <CardHeader><CardTitle>Pronto para publicar</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted-foreground max-w-md">
                  {p.marketing_status ? `Marketing: ${FLUXO_STATUS[p.marketing_status] ?? p.marketing_status}.` : "Ainda não foi enviado ao Marketing."} Publicar coloca o imóvel no site e no mapa.
                </p>
                <AprovacaoImovel propertyId={p.id} status={p.status} />
              </CardContent>
            </Card>
          )}
          {diretoria && aguardaMarketing && (
            <Card className="border-gold/40 bg-gold/5">
              <CardHeader><CardTitle>Aprovação pendente — etapa marketing</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted-foreground">O Marketing enviou o material para a Diretoria aprovar.</p>
                <div className="flex gap-2">
                  <BotaoAcao url="/api/admin/imoveis/fluxo" corpo={{ property_id: p.id, acao: "aprovar" }} variant="gold" size="sm">Aprovar material</BotaoAcao>
                  <BotaoAcao url="/api/admin/imoveis/fluxo" corpo={{ property_id: p.id, acao: "ajustes" }} variant="outline" size="sm" pedirTexto="O que precisa ajustar?" textoObrigatorio>Pedir ajustes</BotaoAcao>
                </div>
              </CardContent>
            </Card>
          )}
          {revisao && podePublicar && (
            <Card className="border-amber-300 bg-amber-50/50">
              <CardHeader><CardTitle>Alteração esperando decisão</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap items-start justify-between gap-4 text-sm">
                <ul className="space-y-1">
                  {Object.entries((revisao.dados ?? {}) as Record<string, unknown>).map(([k, v]) => (
                    <li key={k}><span className="text-muted-foreground">{k}:</span> {String(((revisao.dados_anteriores ?? {}) as Record<string, unknown>)[k] ?? "—")} → <strong>{String(v ?? "—")}</strong></li>
                  ))}
                </ul>
                <DecisaoRevisao revisaoId={revisao.id} />
              </CardContent>
            </Card>
          )}

          <FotosImovel propertyId={p.id} podeEditar={!profile.somenteLeitura && (canEdit || s.includes("marketing"))}
            fotos={(media ?? []).map((m) => ({ id: m.id, tipo: m.tipo, capa: !!m.capa, url: urlMidia(m.storage_path) }))} />

          <div className="grid md:grid-cols-2 gap-4">
            <Card>
              <CardHeader><CardTitle>Localização</CardTitle></CardHeader>
              <CardContent className="text-sm space-y-1">
                <div>{p.endereco ?? "—"}</div>
                <div>{p.bairro} {p.cidade && `· ${p.cidade}`} {p.uf && `/${p.uf}`}</div>
                <div className="text-muted-foreground text-xs">CEP: {String(p.caracteristicas.cep ?? "—")}</div>
                {mapsHref && (
                  <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-arini hover:text-gold-dark text-xs font-semibold mt-1">
                    <MapPin size={12} /> Ver no Google Maps →
                  </a>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Características</CardTitle></CardHeader>
              <CardContent className="text-sm grid grid-cols-2 gap-2">
                <div>Dorm: {p.quartos ?? "—"}</div>
                <div>Banh: {p.banheiros ?? "—"}</div>
                <div>Suítes: {p.suites ?? "—"}</div>
                <div>Vagas: {p.vagas ?? "—"}</div>
                <div>Área total: {formatArea(p.area, p.tipo) ?? "—"}</div>
                <div>Área const.: {p.area_construida ? `${p.area_construida} m²` : "—"}</div>
                <div>Data entrada: {formatDateBR(p.created_at)}</div>
                <div>Captador: {nomes.get(p.captador_user_id ?? p.created_by ?? "") ?? "—"}</div>
              </CardContent>
            </Card>
          </div>

          <DadosCaptacaoHistorica id={id} />
          {(isDiretoria(profile) || profile.setores.some((setor) => ["juridico", "administrativo"].includes(setor))) &&
            <DadosPartes id={id} editar={!profile.somenteLeitura} />}
          {p.descricao && (
            <Card>
              <CardHeader><CardTitle>Descrição</CardTitle></CardHeader>
              <CardContent className="text-sm whitespace-pre-line">{p.descricao}</CardContent>
            </Card>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            <Card>
              <CardHeader><CardTitle>Proprietário</CardTitle></CardHeader>
              <CardContent className="text-sm space-y-1">
                <div className="font-medium">{p.proprietario ?? "—"}</div>
                <div className="text-muted-foreground">{p.proprietario_telefone ?? ""}</div>
                {p.owner_id && <Link href={`/admin/proprietarios/${p.owner_id}`} className="text-xs text-arini hover:text-gold-dark font-semibold">Abrir ficha do proprietário →</Link>}
              </CardContent>
            </Card>
            {cap && (
              <Card>
                <CardHeader><CardTitle>Informações da captação</CardTitle></CardHeader>
                <CardContent className="text-sm space-y-2">
                  <div>Equipamentos: {cap.equipamentos?.join(", ") || "—"}</div>
                  <div>Material: {cap.materiais?.join(", ") || "—"}</div>
                  <div>Placa: {cap.placa ? "Colocada" : "Não colocada"}</div>
                  {cap.link_midias && (
                    <a href={cap.link_midias} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-arini hover:text-gold-dark font-semibold"><ExternalLink size={12} /> Abrir pasta de mídias →</a>
                  )}
                  {cap.relatorio && <div className="mt-2 p-3 rounded-md bg-muted text-muted-foreground whitespace-pre-line">{cap.relatorio}</div>}
                </CardContent>
              </Card>
            )}
          </div>

          {s.some((setor) => ["operacoes", "administrativo", "juridico"].includes(setor)) && (
            <DocumentosImovel propertyId={p.id} podeConferir={!profile.somenteLeitura && s.some((setor) => ["operacoes", "juridico"].includes(setor))} podeEnviar={!profile.somenteLeitura} />
          )}

          <Observacoes propertyId={p.id} meusSetores={profile.somenteLeitura ? [] : s}
            itens={(obs ?? []).map((o) => ({ id: o.id, setor: o.setor, texto: o.texto, created_at: o.created_at, autor: nomes.get(o.autor) ?? "—" }))} />
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardContent className="pt-6">
              {historico.length === 0 ? <p className="text-sm text-muted-foreground">Sem eventos registrados.</p> : (
                <ol className="relative border-l pl-5 space-y-4">
                  {historico.map((h) => (
                    <li key={h.id}>
                      <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-gold-gradient" />
                      <div className="text-sm text-arini">{h.texto}</div>
                      <div className="text-xs text-muted-foreground">{h.quem} · {formatDateTimeBR(h.em)}</div>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function rotuloAuditoria(acao: string, depois: unknown): string {
  const d = (depois ?? {}) as Record<string, unknown>;
  const st = typeof d.status === "string" ? ` (${STATUS_LABEL[d.status] ?? d.status})` : "";
  const mapa: Record<string, string> = {
    crm2_captacao_criada: "Captação criada (CRM versão 2)", crm2_enviado_aprovacao: "Enviado para aprovação", crm2_imovel_editado: "Dados editados",
    crm2_imovel_caracteristicas: "Características atualizadas", crm2_fotos_enviadas: "Fotos enviadas", crm2_foto_removida: "Foto removida",
    crm2_imovel_excluido: "Imóvel excluído", imovel_em_analise: "Entrou em análise", imovel_aprovado: "Aprovado", imovel_publicado: "Publicado",
    imovel_correcao: "Correção pedida", imovel_reprovado: "Reprovado", imovel_suspenso: "Suspenso", documento_anexado: "Documento anexado",
    documento_conferido: "Documento conferido", documento_nova_versao: "Nova versão de documento", imovel_captacao_alterada: "Captador/placa alterados",
  };
  return (mapa[acao] ?? acao.replace(/_/g, " ")) + st;
}
