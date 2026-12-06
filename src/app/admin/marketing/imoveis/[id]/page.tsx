import { redirecionarImovelAntigo } from "@/lib/imovel/origem-negocios";
import { AbrirPauta } from "@/components/crm2/AbrirPauta";
import Link from "next/link";
import { ExternalLink, Trash2 } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2, isDiretoria } from "@/lib/crm2/sessao";
import { lerImovel, nomesEquipe, urlMidia } from "@/lib/crm2/imoveis";
import { StatusBadge } from "@/components/crm2/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { Badge } from "@/components/crm2/ui/badge";
import { Button } from "@/components/crm2/ui/button";
import { BotaoAcao } from "@/components/crm2/BotaoAcao";
import { FotosImovel } from "@/components/crm2/FotosImovel";
import { Observacoes } from "@/components/crm2/Observacoes";
import { NovoMaterial } from "@/components/crm2/NovoMaterial";
import { formatArea, formatCurrencyBRL, formatDateTimeBR } from "@/lib/crm2/utils";
import { CATEGORY_LABELS, PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";
import { FLUXO_STATUS, type Material } from "@/lib/fluxo-imovel";

const FLUXO = "/api/admin/imoveis/fluxo";

/** Tela "Configurar divulgação" do Marketing do CRM antigo, sobre o fluxo do Arini Brasil. */
export default async function MarketingImovelV2({ params }: { params: Promise<{ id: string }> }) {
  const profile = await exigirCrm2(["marketing", "operacoes", "administrativo"]);
  const { id } = await params;
  const p = await lerImovel(id);
  if (!p) return redirecionarImovelAntigo(id, profile, "marketing");
  const admin = supabaseAdmin();
  const [{ data: extra }, { data: media }, { data: obs }, { data: fluxo }, nomes] = await Promise.all([
    admin.from("properties").select("marketing_material, marketing_enviado_em").eq("id", id).maybeSingle(),
    admin.from("property_media").select("id, tipo, storage_path, capa, ordem").eq("property_id", id).order("capa", { ascending: false }).order("ordem"),
    admin.from("imovel_observacoes").select("id, setor, texto, autor, created_at").eq("property_id", id).order("created_at", { ascending: false }).limit(100),
    admin.from("imovel_fluxo_eventos").select("id, acao, de_status, para_status, texto, autor, created_at").eq("property_id", id).order("created_at", { ascending: false }).limit(100),
    nomesEquipe(),
  ]);
  const material = (Array.isArray(extra?.marketing_material) ? extra!.marketing_material : []) as Material[];
  const s = profile.setores;
  const mkt = !profile.somenteLeitura && s.includes("marketing");
  const ops = !profile.somenteLeitura && (s.includes("operacoes") || s.includes("administrativo"));
  const dir = !profile.somenteLeitura && isDiretoria(profile);
  const pauta = await admin.from("crm_mkt_pautas").select("id").eq("property_id",id).maybeSingle();
  const st = p.marketing_status;

  const Info = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div><div className="text-xs uppercase text-muted-foreground">{label}</div><div className="font-medium">{value ?? "—"}</div></div>
  );

  return (
    <div className="crm2 space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/marketing/imoveis" className="text-xs text-muted-foreground hover:text-arini">← Marketing</Link>
          <div className="text-xs text-muted-foreground font-mono mt-2">{p.codigo}</div>
          <h1 className="font-display text-3xl text-arini">{p.titulo || PROPERTY_TYPE_LABELS[p.tipoNegocios]}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusBadge status={p.etapa} />
            <Badge variant="gold">{st ? FLUXO_STATUS[st] ?? st : "Não enviado ao Marketing"}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {pauta.data ? <Link className="lp-btn lp-btn-verde" href={`/admin/marketing/producao/${pauta.data.id}`}>Pauta, peças e arquivos</Link> :
            (mkt || (!profile.somenteLeitura && s.includes("administrativo"))) && <AbrirPauta imovel={id}/>}
          <Button asChild variant="outline" size="sm"><Link href={`/admin/captacao/${p.id}`}>Ficha do imóvel</Link></Button>
          {["publicado", "em_negociacao"].includes(p.status) && (
            <Button asChild variant="ghost" size="sm"><Link href={`/imovel/${p.codigo}`} target="_blank"><ExternalLink size={14} /> Ver no site</Link></Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>Informações do imóvel</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <Info label="Tipo" value={PROPERTY_TYPE_LABELS[p.tipoNegocios] ?? p.tipoNegocios} />
          <Info label="Categoria" value={CATEGORY_LABELS[p.categoria] ?? p.categoria} />
          <Info label="Valor" value={formatCurrencyBRL(p.valor)} />
          <Info label="Área" value={formatArea(p.area, p.tipo)} />
          <Info label="Cidade" value={[p.cidade, p.uf].filter(Boolean).join("/") || "—"} />
          <Info label="Bairro" value={p.bairro} />
          <Info label="Quartos" value={p.quartos} />
          <Info label="Vagas" value={p.vagas} />
        </CardContent>
      </Card>

      {st === "aguardando_aprovacao" && dir && (
        <Card className="border-gold">
          <CardHeader><CardTitle>Aprovação da Diretoria</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <BotaoAcao url={FLUXO} corpo={{ property_id: p.id, acao: "aprovar" }} variant="gold">Aprovar material</BotaoAcao>
            <BotaoAcao url={FLUXO} corpo={{ property_id: p.id, acao: "ajustes" }} variant="outline" pedirTexto="O que precisa ajustar?" textoObrigatorio>Pedir ajustes</BotaoAcao>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Divulgação</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {ops && (!st || st === "aprovado") && (
              <BotaoAcao url={FLUXO} corpo={{ property_id: p.id, acao: "enviar" }} pedirTexto="Recado para o Marketing (opcional)">Enviar para o Marketing</BotaoAcao>
            )}
            {mkt && (st === "enviado" || st === "ajustes") && (
              <BotaoAcao url={FLUXO} corpo={{ property_id: p.id, acao: "iniciar" }} variant="gold">Iniciar produção</BotaoAcao>
            )}
            {mkt && ["em_producao", "ajustes", "enviado"].includes(st ?? "") && (
              <BotaoAcao url={FLUXO} corpo={{ property_id: p.id, acao: "enviar_aprovacao" }} variant="outline" pedirTexto="Recado para a Diretoria (opcional)">Enviar para aprovação</BotaoAcao>
            )}
          </div>
          <div>
            <div className="text-sm font-semibold text-arini mb-2">Materiais ({material.length})</div>
            {material.length === 0 && <p className="text-sm text-muted-foreground">Nenhum material ainda. Cole o link do Drive, Canva ou pasta de fotos.</p>}
            <ul className="divide-y rounded-md border">
              {material.map((m) => (
                <li key={m.url} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <a href={m.url} target="_blank" rel="noreferrer" className="text-arini hover:text-gold-dark underline break-all">{m.titulo}</a>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {m.em ? formatDateTimeBR(m.em) : ""}
                    {mkt && (
                      <BotaoAcao url={FLUXO} corpo={{ property_id: p.id, acao: "remover_material", url: m.url }} variant="ghost" size="sm" confirmar="Remover este material?"><Trash2 size={14} /></BotaoAcao>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {mkt && st && <NovoMaterial propertyId={p.id} />}
          </div>
        </CardContent>
      </Card>

      <FotosImovel propertyId={p.id} podeEditar={mkt || ops}
        fotos={(media ?? []).map((m) => ({ id: m.id as string, tipo: m.tipo as string, url: urlMidia(m.storage_path as string), capa: !!m.capa }))} />

      <Observacoes propertyId={p.id} meusSetores={profile.somenteLeitura ? [] : s}
        itens={(obs ?? []).map((o) => ({ id: o.id as string, setor: o.setor as string, texto: o.texto as string, autor: nomes.get(o.autor as string) ?? "—", created_at: o.created_at as string }))} />

      <Card>
        <CardHeader><CardTitle>Histórico do Marketing</CardTitle></CardHeader>
        <CardContent>
          {(fluxo ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Sem movimentação.</p> : (
            <ul className="space-y-2 text-sm">
              {(fluxo ?? []).map((f) => (
                <li key={f.id as string} className="border-l-2 border-gold pl-3">
                  <div className="text-xs text-muted-foreground">{formatDateTimeBR(f.created_at as string)} · {nomes.get(f.autor as string) ?? "—"}</div>
                  <div>{FLUXO_STATUS[f.para_status as string] ?? f.acao}{f.texto ? ` — ${f.texto}` : ""}</div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
