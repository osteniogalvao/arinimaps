import { redirect } from "next/navigation";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { lerConfiguracoes, numero } from "@/lib/settings";
import { mfaObrigatoriaEquipe } from "@/lib/seguranca/equipe";
import { perfilCrm2 } from "@/lib/crm2/sessao";
import { menuCrm2 } from "@/lib/crm2/menu";
import { TopBar } from "@/components/crm2/TopBar";
import { MenuLateral } from "@/components/crm2/MenuLateral";
import { ManterNaVersao2 } from "@/components/crm2/ManterNaVersao2";

export const metadata = { title: "CRM versão 2 · Arini" };

/**
 * CRM VERSÃO 2 (pedido do Stenio, 02/12/2026): o CRM da Arini Negócios
 * Imobiliários duplicado dentro do Arini Brasil, com o mesmo menu, as mesmas
 * telas e o mesmo jeito de usar, lendo e gravando no banco do Arini Brasil.
 * A versão 1 continua em /admin; as duas ficam no ar para o Carlos escolher.
 * Mesmas travas do layout da Central (/admin): equipe, segundo fator e prazo
 * da sessão.
 */
export default async function Crm2Layout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/entrar");
  if (!["admin_central", "analista_arini"].includes(user.role)) redirect("/");
  const supabase = await supabaseServer();
  const [{ data: aal }, { data: { user: authUser } }, cfg] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.getUser(),
    lerConfiguracoes(),
  ]);
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") redirect("/entrar?mfa=1");
  if (mfaObrigatoriaEquipe(user, cfg.seguranca_mfa_equipe === true) && aal?.nextLevel !== "aal2") redirect("/conta/seguranca?obrigatorio=1");
  const horas = numero(cfg, "seguranca_sessao_equipe_horas", 12);
  const entrou = authUser?.last_sign_in_at ? new Date(authUser.last_sign_in_at).getTime() : Date.now();
  if (Date.now() - entrou > horas * 3_600_000) redirect("/entrar?expirou=1");

  const profile = await perfilCrm2();
  const nav = menuCrm2(profile.setores);
  const setorLabel = profile.is_admin_central ? "Diretoria" : profile.gestor ? "Gerência" : "Equipe";

  return (
    <div className="crm2 min-h-screen flex bg-muted/30 w-full">
      <ManterNaVersao2 />
      <MenuLateral itens={nav.map((i) => ({ href: i.href, label: i.label }))} rodape={setorLabel} />
      <main className="flex-1 min-w-0 flex flex-col">
        <TopBar profile={{ id: profile.id, nome: profile.nome, email: profile.email, setor: setorLabel }} />
        {profile.somenteLeitura && <p role="status" className="mx-8 mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Acesso de leitura: você pode consultar. Alterações precisam de um operador ou gestor.</p>}
        <div className="flex-1 p-4 md:p-8 overflow-y-auto">{children}</div>
      </main>
    </div>
  );
}
