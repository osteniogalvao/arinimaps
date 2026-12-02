import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerConfiguracoes, numero } from "@/lib/settings";
import {
  AVISO_PADRAO_DIAS, CATEGORIA_LABEL, COM_ITBI, diasAte, exclusividadeVencendo, itbiPendente,
  type CategoriaId, type EtapaId,
} from "@/lib/juridico-setor";

export async function avisoPadrao() {
  return numero(await lerConfiguracoes(), "juridico_aviso_exclusividade_dias", AVISO_PADRAO_DIAS);
}

export type ContratoJur = {
  id: string; codigo: string; tipo: CategoriaId; tipoRotulo: string; partes: string; etapa: EtapaId; etapa_em: string | null;
  validade: string | null; aviso_dias: number | null; itbi_status: string | null; status: string; valor: number | null;
  imovel: string | null; propertyId: string | null; responsavel: string | null;
  docsTotal: number; docsEntregues: number; vencendo: boolean; diasParaVencer: number | null; itbiPendente: boolean;
};

/** Contratos do Jurídico com a contagem de documentos e os alertas. `semMigration` = 0188 ainda não rodada. */
export async function lerContratosJuridico(opts: { incluirEncerrados?: boolean } = {}) {
  const admin = supabaseAdmin();
  let q = admin.from("contratos_gerais")
    .select("id, codigo, tipo, partes, etapa, etapa_em, validade, aviso_dias, itbi_status, status, valor, responsavel, property:properties(id, codigo, titulo)")
    .order("etapa_em", { ascending: false }).limit(500);
  if (!opts.incluirEncerrados) q = q.neq("etapa", "encerrado");
  const [{ data, error }, padrao, { data: equipe }] = await Promise.all([
    q, avisoPadrao(),
    admin.from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]),
  ]);
  if (error) return { contratos: [] as ContratoJur[], semMigration: true, avisoPadrao: padrao };
  const ids = (data ?? []).map((c) => c.id);
  const { data: docs } = ids.length
    ? await admin.from("contratos_documentos").select("contrato_id, entregue").in("contrato_id", ids)
    : { data: [] as { contrato_id: string; entregue: boolean }[] };
  const cont = new Map<string, { t: number; e: number }>();
  for (const d of docs ?? []) { const x = cont.get(d.contrato_id) ?? { t: 0, e: 0 }; x.t++; if (d.entregue) x.e++; cont.set(d.contrato_id, x); }
  const nome = new Map((equipe ?? []).map((p) => [p.user_id, p.nome as string | null]));
  const contratos: ContratoJur[] = (data ?? []).map((c) => {
    const im = c.property as unknown as { id: string; codigo: string; titulo: string } | null;
    const tipo = c.tipo as CategoriaId;
    return {
      id: c.id, codigo: c.codigo, tipo, tipoRotulo: CATEGORIA_LABEL[tipo] ?? tipo, partes: c.partes, etapa: c.etapa as EtapaId, etapa_em: c.etapa_em,
      validade: c.validade, aviso_dias: c.aviso_dias, itbi_status: c.itbi_status, status: c.status, valor: c.valor === null ? null : Number(c.valor),
      imovel: im ? `${im.codigo} · ${im.titulo}` : null, propertyId: im?.id ?? null, responsavel: c.responsavel ? nome.get(c.responsavel) ?? null : null,
      docsTotal: cont.get(c.id)?.t ?? 0, docsEntregues: cont.get(c.id)?.e ?? 0,
      vencendo: exclusividadeVencendo({ tipo, etapa: c.etapa, validade: c.validade, aviso_dias: c.aviso_dias }, padrao),
      diasParaVencer: diasAte(c.validade),
      itbiPendente: COM_ITBI.includes(tipo) && itbiPendente(c.itbi_status) && c.etapa !== "encerrado",
    };
  });
  return { contratos, semMigration: false, avisoPadrao: padrao };
}
