import { supabaseAdmin } from "@/lib/supabase/admin";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { PERFIL_LABEL, SETORES_ATENDIMENTO, nomeSetor } from "@/lib/atendimento-rotulos";
import CampanhasAtendimento from "@/components/atendimento/CampanhasAtendimento";

export const metadata = { title: "Campanhas do atendimento" };

/** Perfis que aparecem nas conversas, sem repetir rótulo (Equipe ARINI, Cliente com conta). */
const PERFIS = Object.entries(PERFIL_LABEL)
  .filter(([id, nome], i, l) => !["admin_central", "analista_arini"].includes(id) && l.findIndex(([, n]) => n === nome) === i)
  .map(([id, nome]) => ({ id, nome }));

/** Campanhas do atendimento (0182), no lugar das Campanhas do CRM da Arini Negócios. */
export default async function Campanhas() {
  await acessoAtendimento();
  const {data:caixas}=await supabaseAdmin().from("atendimento_filas").select("id,nome").eq("tipo","caixa").eq("ativo",true).order("nome");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="lp-display text-2xl text-texto">Campanhas</h1>
        <p className="mt-1 max-w-3xl text-sm text-texto-2">
          Disparo pelo WhatsApp para quem já conversou com a ARINI, e mensagem ao vivo no chat do site.
          As respostas caem no Atendimento como qualquer conversa.
        </p>
      </div>
      <CampanhasAtendimento caixas={caixas??[]} setores={SETORES_ATENDIMENTO.map((s) => ({ id: s, nome: nomeSetor(s) }))} perfis={PERFIS} />
    </div>
  );
}
