import "server-only";
import { redirect } from "next/navigation";
import { exigirEquipe } from "@/lib/setores-servidor";
import type { SetorId } from "@/lib/setores";
import { setoresDaTela } from "./menu";

/**
 * Perfil no formato do CRM da Arini Negócios (profile.nome, is_admin_central…)
 * a partir do perfil da equipe do Arini Brasil. A sessão, o segundo fator e o
 * prazo da sessão são conferidos no layout de /crm2, igual ao /admin.
 */
export type PerfilCrm2 = {
  id: string;
  nome: string;
  email: string;
  setores: SetorId[];
  is_admin_central: boolean;
  /** gestor de algum setor (equivalente à "Gerência" do CRM antigo) */
  gestor: boolean;
  somenteLeitura: boolean;
};

export async function perfilCrm2(): Promise<PerfilCrm2> {
  const u = await exigirEquipe();
  return {
    id: u.id,
    nome: u.nome ?? "",
    email: u.email ?? "",
    setores: u.setores,
    is_admin_central: u.role === "admin_central",
    gestor: u.role === "admin_central" || (u.setores_gestor ?? []).length > 0,
    somenteLeitura: u.equipe_acesso === "leitura",
  };
}

/**
 * Trava da página: equipe e (se a tela pede) um dos setores. Sem setor, volta
 * para o Dashboard do CRM 2 com o aviso, como o requireSector do antigo.
 */
export async function exigirCrm2(setores: SetorId[] | string = []): Promise<PerfilCrm2> {
  const p = await perfilCrm2();
  const exigidos = typeof setores === "string" ? setoresDaTela(setores) : setores;
  if (exigidos.length && !exigidos.some((s) => p.setores.includes(s))) redirect("/crm2?error=forbidden");
  return p;
}

/** Só a Diretoria pode editar/excluir dinheiro (regra do CRM antigo). */
export const isDiretoria = (p: PerfilCrm2) => p.is_admin_central || p.setores.includes("diretoria");
