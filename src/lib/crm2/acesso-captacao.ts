import type { SetorId } from "@/lib/setores";

/** O setor Captação atua na carteira que criou ou que lhe foi atribuída. */
export function soCaptacoesProprias(setores: readonly SetorId[]) {
  return setores.includes("captacao") && !setores.some((s) =>
    ["operacoes", "administrativo", "diretoria", "comercial"].includes(s));
}

export function daCarteira(userId: string, imovel: { captador_user_id: string | null; created_by: string | null }) {
  return imovel.captador_user_id === userId || imovel.created_by === userId;
}
