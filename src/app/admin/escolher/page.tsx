import { redirect } from "next/navigation";
import { exigirEquipe } from "@/lib/setores-servidor";
import Link from "next/link";
import { setoresDe } from "@/lib/setores";
import { inicioColaborador } from "@/lib/paineis";
import { Handshake, Inbox, LayoutGrid, ArrowRight, Sparkles } from "lucide-react";
import { escolherPainel } from "./acoes";

/**
 * Escolha do painel logo depois de entrar (pedido do Stenio, 27/11/2026):
 * o CRM da Arini Brasil (fluxo por setores), o Atendimento (área só de
 * atendimento, como na Arini Negócios, 01/12/2026), o sistema completo e o
 * CRM versão 2 (/crm2, o CRM da Arini Negócios copiado, 02/12/2026). Dá para trocar depois pelo botão "Trocar painel" do menu.
 */
export default async function EscolherPainel() {
  const user = await exigirEquipe();
  // Colaborador não escolhe painel: entra direto no setor dele, onde está tudo o que ele usa
  // (áudio do Carlos, 02/12/2026 11h27). Os três painéis ficam só para a Diretoria.
  const setores = setoresDe(user.role, user.setores);
  if (!setores.includes("diretoria")) redirect(inicioColaborador(setores));
  const primeiro = (user.nome ?? "").split(" ")[0];

  const cartao = (painel: "crm" | "atendimento" | "sistema", Icone: typeof Handshake, titulo: string, texto: string, itens: string) => (
    <form action={escolherPainel}>
      <input type="hidden" name="painel" value={painel} />
      <button type="submit"
        className="cartao group flex h-full w-full flex-col items-start gap-4 p-7 text-left transition-colors hover:border-ouro focus-visible:border-ouro focus-visible:outline-none">
        <span className="grid size-14 place-items-center rounded-2xl border border-linha-forte text-ouro">
          <Icone className="size-7" />
        </span>
        <span className="lp-display text-3xl text-texto">{titulo}</span>
        <span className="text-texto-2">{texto}</span>
        <span className="text-sm text-texto-2/80">{itens}</span>
        <span className="mt-auto inline-flex items-center gap-2 pt-2 font-semibold text-verde group-hover:text-ouro">
          Entrar <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
        </span>
      </button>
    </form>
  );

  return (
    <div className="mx-auto max-w-6xl py-6">
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-texto-2">Central Arini</p>
      <h1 className="lp-display mt-2 text-4xl text-texto">{primeiro ? `Olá, ${primeiro}.` : "Olá."} Onde você vai trabalhar?</h1>
      <p className="mt-2 text-texto-2">Você pode trocar a qualquer momento pelo botão “Trocar painel”, no alto do menu.</p>
      <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {cartao("crm", Handshake, "CRM versão 1",
          "O fluxo por setores: leads, funil, tarefas, captação, imóveis, jurídico, financeiro e aprovações.",
          "Só com as telas do seu setor.")}
        {/* CRM versão 2 (02/12/2026): o CRM da Arini Negócios copiado para cá, mesmos dados */}
        <Link href="/crm2"
          className="cartao group flex h-full w-full flex-col items-start gap-4 p-7 text-left transition-colors hover:border-ouro focus-visible:border-ouro focus-visible:outline-none">
          <span className="grid size-14 place-items-center rounded-2xl border border-linha-forte text-ouro">
            <Sparkles className="size-7" />
          </span>
          <span className="lp-display text-3xl text-texto">CRM versão 2</span>
          <span className="text-texto-2">O CRM da Arini Negócios, com o mesmo menu e as mesmas telas, usando os dados da Arini Brasil.</span>
          <span className="text-sm text-texto-2/80">Os mesmos dados da versão 1: o que muda numa aparece na outra.</span>
          <span className="mt-auto inline-flex items-center gap-2 pt-2 font-semibold text-verde group-hover:text-ouro">
            Entrar <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
        {cartao("atendimento", Inbox, "Atendimento",
          "Caixa central, minhas conversas, chat da equipe, contatos, campanhas, macros e agentes IA.",
          "A área só de atendimento, como na Arini Negócios.")}
        {cartao("sistema", LayoutGrid, "Sistema completo",
          "Matriz, tarefas, cartografia, planos, marketing, suporte, segurança e configurações.",
          "Tudo o que não é CRM, organizado por setor.")}
      </div>
    </div>
  );
}
