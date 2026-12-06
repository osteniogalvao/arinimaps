import type { SetorId } from "@/lib/setores";

/** Catálogo de balcão, com os dados compartilháveis do imóvel. */
export const SETORES_CATALOGO: SetorId[] = ["comercial", "marketing", "operacoes", "juridico", "financeiro", "administrativo", "recepcao", "captacao"];

export function editaPeloCatalogo(perfil: { setores: readonly SetorId[]; somenteLeitura: boolean; is_admin_central: boolean }) {
  return !perfil.somenteLeitura && (perfil.is_admin_central || perfil.setores.some((s) => ["diretoria", "operacoes", "administrativo"].includes(s)));
}

/** O setor Captação atua na carteira que criou ou que lhe foi atribuída. */
export function soCaptacoesProprias(setores: readonly SetorId[]) {
  return setores.includes("captacao") && !setores.some((s) =>
    ["operacoes", "administrativo", "diretoria", "comercial"].includes(s));
}

export function daCarteira(userId: string, imovel: { captador_user_id: string | null; created_by: string | null }) {
  return imovel.captador_user_id === userId || imovel.created_by === userId;
}
