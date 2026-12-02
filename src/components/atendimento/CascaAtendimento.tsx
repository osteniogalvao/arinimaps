import { Suspense } from "react";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { caixasDoAtendimento } from "@/lib/atendimento-caixas";
import MenuAtendimento from "@/components/atendimento/MenuAtendimento";

/** Menu lateral do Atendimento à esquerda e a tela à direita (como no atendimento da Arini Negócios). */
export default async function CascaAtendimento({ children }: { children: React.ReactNode }) {
  const { a, papel, triagem, diretoria } = await acessoAtendimento();
  const { caixas } = await caixasDoAtendimento(a, papel);
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <Suspense fallback={<div className="cartao h-12 lg:h-96 lg:w-56" />}>
        <MenuAtendimento caixas={caixas} triagem={triagem} diretoria={diretoria} />
      </Suspense>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
