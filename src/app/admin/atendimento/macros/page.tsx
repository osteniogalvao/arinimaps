import { supabaseAdmin } from "@/lib/supabase/admin";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { SETORES_ATENDIMENTO, nomeSetor } from "@/lib/atendimento-rotulos";
import MacrosAtendimento from "@/components/atendimento/MacrosAtendimento";

export const metadata = { title: "Macros do atendimento" };

/** Macros do atendimento (0179): sequências de passos aplicadas com um clique na conversa. */
export default async function Macros() {
  await acessoAtendimento();
  const db=supabaseAdmin();
  const [pessoas,equipes]=await Promise.all([
    db.from("profiles").select("user_id,nome").in("role",["admin_central","analista_arini"]).eq("ativo",true).order("nome"),
    db.from("atendimento_filas").select("id,nome").eq("ativo",true).eq("tipo","equipe").order("nome"),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="lp-display text-2xl text-texto">Macros</h1>
        <p className="mt-1 max-w-3xl text-sm text-texto-2">
          Uma macro faz vários passos de uma vez na conversa aberta: responder, anotar, etiquetar, transferir, assumir ou encerrar.
          Use no botão <strong className="text-texto">Macros</strong> da conversa. Pública: a equipe toda usa; pessoal: só você.
        </p>
      </div>
      <MacrosAtendimento pessoas={(pessoas.data??[]).map(p=>({id:p.user_id,nome:p.nome||"Sem nome"}))} equipes={equipes.data??[]} setores={SETORES_ATENDIMENTO.map((s) => ({ id: s, nome: nomeSetor(s) }))} />
    </div>
  );
}
