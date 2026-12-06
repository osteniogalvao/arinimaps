import "./paletas.css";
import { paletaEfetiva } from "@/lib/atendimento-paleta";
import PresencaAtendimento from "@/components/atendimento/PresencaAtendimento";
import { supabaseAdmin } from "@/lib/supabase/admin";
import AvisosPessoais from "./AvisosPessoais";
import { Suspense } from "react";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { caixasDoAtendimento } from "@/lib/atendimento-caixas";
import MenuAtendimento from "@/components/atendimento/MenuAtendimento";

/** Menu lateral do Atendimento à esquerda e a tela à direita (como no atendimento da Arini Negócios). */
export default async function CascaAtendimento({ children }: { children: React.ReactNode }) {
  const { a, papel, triagem, diretoria } = await acessoAtendimento();
  const db=supabaseAdmin();
  const [{caixas},perfil,conta,prefs,cor]=await Promise.all([
    caixasDoAtendimento(a,papel),
    db.from("atendimento_atendentes").select("som_alerta,desktop_alerta").eq("user_id",a.userId).maybeSingle(),
    db.from("atendimento_menu").select("som_padrao").eq("id",1).maybeSingle(),
    db.from("profiles").select("preferencias").eq("user_id",a.userId).maybeSingle(),
    db.from("settings").select("valor").eq("chave","atendimento_paleta_padrao").maybeSingle(),
  ]);
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      {!a.somenteLeitura&&<PresencaAtendimento/>}
      <AvisosPessoais som={perfil.data?.som_alerta??(conta.data?.som_padrao===true)} desktop={perfil.data?.desktop_alerta===true}/>
      <Suspense fallback={<div className="cartao h-12 lg:h-96 lg:w-56" />}>
        <MenuAtendimento caixas={caixas} triagem={triagem} diretoria={diretoria} />
      </Suspense>
      <div className="caixa-paleta min-w-0 flex-1" data-paleta={paletaEfetiva(prefs.data?.preferencias?.atendimento_cor,cor.data?.valor)}>{children}</div>
    </div>
  );
}
