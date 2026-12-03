import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { lerContratosJuridico } from "@/lib/juridico-servidor";
import { diasAte, ETAPA_LABEL } from "@/lib/juridico-setor";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { Secao, dataBR } from "@/components/admin/Painel";
import { LISTA, LISTA_VAZIA, LINHA_LISTA, CODIGO } from "@/components/admin/estilos";
import ConfigJuridico from "@/components/admin/juridico/ConfigJuridico";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";

export const metadata = { title: "Prazos e vencimentos" };

/**
 * Prazos e vencimentos do Jurídico (Setor 02 §14 e §17): termos de
 * exclusividade por data de vencimento (os mais urgentes no topo, em vermelho
 * dentro da antecedência), contratos enviados para assinar e ainda sem
 * assinatura, ITBI pendente e autorizações de venda vencendo.
 */
export default async function PrazosJuridico() {
  await exigirSetor("juridico", "diretoria");
  const admin = supabaseAdmin();
  const [{ contratos, semMigration, avisoPadrao }, { data: modelos }, { data: auts }] = await Promise.all([
    lerContratosJuridico(),
    admin.from("juridico_checklist_modelos").select("tipo, itens"),
    admin.from("property_authorizations").select("id, tipo, validade, property:properties(id, codigo, titulo, status)").not("validade", "is", null).order("validade").limit(300),
  ]);
  if (semMigration) return <div className="space-y-6"><CabecalhoPagina eyebrow="Jurídico" titulo="Prazos e vencimentos" /><AvisoMigration /></div>;

  const exclus = contratos.filter((c) => c.tipo === "exclusividade" && c.validade).sort((a, b) => (a.validade! < b.validade! ? -1 : 1));
  const semAssinar = contratos.filter((c) => c.etapa === "enviado_assinatura")
    .map((c) => ({ ...c, ha: c.etapa_em ? Math.floor((Date.now() - new Date(c.etapa_em).getTime()) / 86_400_000) : 0 }))
    .sort((a, b) => b.ha - a.ha);
  const itbi = contratos.filter((c) => c.itbiPendente);
  type Aut = { id: string; tipo: string; validade: string; property: { id: string; codigo: string; titulo: string; status: string } | null };
  const autorizacoes = ((auts ?? []) as unknown as Aut[])
    .filter((a) => a.property && ["pendente", "em_analise", "correcao", "aprovado", "publicado", "em_negociacao"].includes(a.property.status))
    .map((a) => ({ ...a, d: diasAte(a.validade) ?? 0 })).filter((a) => a.d <= avisoPadrao);

  return (
    <div className="space-y-10">
      <CabecalhoPagina eyebrow="Jurídico" titulo="Prazos e vencimentos"
        subtitulo={`Exclusividades ficam em vermelho a partir de ${avisoPadrao} dias antes do fim (ajustável abaixo). Ao renovar, o termo ganha nova data e a anterior fica no histórico do contrato.`} />

      <Secao titulo="Termos de exclusividade por vencimento">
        <div className={LISTA}>
          {exclus.map((c) => {
            const d = c.diasParaVencer ?? 0;
            return (
              <Link key={c.id} href={`/admin/juridico/contratos/${c.id}`} className={LINHA_LISTA + (c.vencendo ? " bg-critico/10" : "")}>
                <span className={CODIGO}>{c.codigo}</span>
                <span className="min-w-40 flex-1 font-medium text-texto">{c.partes}{c.imovel && <span className="block text-xs font-normal text-texto-2">{c.imovel}</span>}</span>
                <Etiqueta>{ETAPA_LABEL[c.etapa]}</Etiqueta>
                <span className={"tabular-nums text-sm " + (c.vencendo ? "font-semibold text-critico" : "text-texto-2")}>
                  {dataBR(c.validade)} · {d < 0 ? `venceu há ${-d} dia(s)` : d === 0 ? "vence hoje" : `faltam ${d} dia(s)`}
                </span>
              </Link>
            );
          })}
          {!exclus.length && <p className={LISTA_VAZIA}>Nenhum termo de exclusividade com data de vencimento.</p>}
        </div>
      </Secao>

      <Secao titulo="Enviados para assinar e ainda sem assinatura">
        <div className={LISTA}>
          {semAssinar.map((c) => (
            <Link key={c.id} href={`/admin/juridico/contratos/${c.id}`} className={LINHA_LISTA}>
              <span className={CODIGO}>{c.codigo}</span><span className="flex-1 font-medium text-texto">{c.partes}</span>
              <Etiqueta tom={c.ha >= 7 ? "alerta" : "neutro"}>há {c.ha} dia(s)</Etiqueta>
            </Link>
          ))}
          {!semAssinar.length && <p className={LISTA_VAZIA}>Nenhum contrato esperando assinatura.</p>}
        </div>
      </Secao>

      <Secao titulo="ITBI pendente (a escritura depende dele)">
        <div className={LISTA}>
          {itbi.map((c) => (
            <Link key={c.id} href={`/admin/juridico/contratos/${c.id}`} className={LINHA_LISTA}>
              <span className={CODIGO}>{c.codigo}</span><span className="flex-1 font-medium text-texto">{c.partes}</span>
              <Etiqueta tom="alerta">{c.itbi_status === "emitida" ? "guia emitida, falta pagar" : "guia a emitir"}</Etiqueta>
            </Link>
          ))}
          {!itbi.length && <p className={LISTA_VAZIA}>Nenhum ITBI pendente.</p>}
        </div>
      </Secao>

      <Secao titulo="Autorizações de venda vencidas ou vencendo">
        <div className={LISTA}>
          {autorizacoes.map((a) => (
            <Link key={a.id} href={`/admin/imoveis/${a.property!.id}`} className={LINHA_LISTA + (a.d < 0 ? " bg-critico/10" : "")}>
              <span className={CODIGO}>{a.property!.codigo}</span><span className="flex-1 font-medium text-texto">{a.property!.titulo}</span>
              <span className={"tabular-nums text-sm " + (a.d < 0 ? "font-semibold text-critico" : "text-alerta")}>{dataBR(a.validade)}{a.d < 0 ? " · vencida" : ` · faltam ${a.d} dia(s)`}</span>
            </Link>
          ))}
          {!autorizacoes.length && <p className={LISTA_VAZIA}>Nenhuma autorização perto de vencer.</p>}
        </div>
      </Secao>

      <Secao titulo="Configurações do Jurídico">
        <ConfigJuridico avisoDias={avisoPadrao} modelos={Object.fromEntries((modelos ?? []).map((m) => [m.tipo, m.itens as string[]]))} />
      </Secao>
    </div>
  );
}
