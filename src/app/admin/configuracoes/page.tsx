import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { comPadroes } from "@/lib/configuracoes";
import { currentUser } from "@/lib/supabase/server";
import ConfiguracoesForm from "./ConfiguracoesForm";
import { exigirSetor } from "@/lib/setores-servidor";
import { CabecalhoPagina, Etiqueta, Secao } from "@/components/ui/Pagina";
import { CheckCircle2, CircleDashed, Plug } from "lucide-react";
import { provedorWhatsapp } from "@/lib/meta";

export default async function AdminConfiguracoes() {
  await exigirSetor("diretoria");
  const [{ data }, user, sequencia, categoriasAntigas, sequenciasAntigas] = await Promise.all([
    supabaseAdmin().from("settings").select("chave, valor"),
    currentUser(),
    supabaseAdmin().rpc("proximo_numero_imovel"),
    supabaseAdmin().from("despesa_categorias").select("id,nome,ativo").order("nome"),
    supabaseAdmin().from("imovel_sequencias_antigas").select("tipo,categoria,prefixo,proximo_numero").order("tipo").order("categoria"),
  ]);

  // integrações vêm de variável de ambiente (chave nunca no navegador):
  // aqui a tela só mostra se estão ligadas.
  const integracoes = [
    { nome: "Resend (e-mails automáticos)", ligado: !!process.env.RESEND_API_KEY,
      dica: "Sem isso, leads e avisos ficam só no painel." },
    { nome: "Asaas (cobrança)", ligado: !!process.env.ASAAS_API_KEY,
      dica: "Habilita “Cobrar via Asaas” nas faturas." },
    { nome: "Esri ArcGIS (satélite licenciado)", ligado: !!process.env.NEXT_PUBLIC_ARCGIS_KEY,
      dica: "Sem isso, o satélite usa a fonte de demonstração, sem licença comercial." },
    { nome: "WhatsApp (" + (provedorWhatsapp() === "meta" ? "Meta Cloud API" : "Evolution API") + ")", ligado: provedorWhatsapp() !== null,
      dica: "Sem isso, o CRM não conversa pelo WhatsApp e o atendimento automático fica desligado. Conexão em Central › WhatsApp › Conexão do número." },
    { nome: "Anthropic (assistente de IA)", ligado: !!process.env.ANTHROPIC_API_KEY,
      dica: "Sem isso, o assistente aparece como “em configuração” e a rota responde 503." },
  ];

  return (
    <div className="mx-auto max-w-[1280px] space-y-12">
      <CabecalhoPagina
        variante="simples"
        eyebrow="Central · Diretoria"
        titulo="Configurações do sistema"
        subtitulo="O que você mudar aqui vale imediatamente no site, no mapa e nas regras comerciais."
      />

      <Secao titulo="Cadastros e classificação financeira">
        <p>Próximo código de imóvel na consulta <strong>{sequencia.error || sequencia.data == null ? "Indisponível" : "AIB-" + String(sequencia.data).padStart(6,"0")}</strong></p>
        <div className="mt-3 flex flex-wrap gap-4 text-verde">
          <Link href="/admin/registros/centros-custo">Centros de custo</Link>
          <Link href="/admin/registros/plano-contas">Plano de contas</Link>
          <Link href="/admin/marketing/integracoes">Integrações do Marketing</Link>
        </div>
      </Secao>
      <Secao titulo="Referências da Arini Negócios">
        <details className="cartao p-4"><summary className="cursor-pointer font-semibold">Categorias de despesa</summary>
          {categoriasAntigas.error ? <p role="alert">Consulta indisponível.</p> : <ul className="mt-3 space-y-1">{categoriasAntigas.data?.map(c=><li key={c.id}>{c.nome}{c.ativo ? "" : " (inativa)"}</li>)}</ul>}
        </details>
        <details className="cartao p-4"><summary className="cursor-pointer font-semibold">Códigos do imóvel no sistema anterior</summary>
          <p className="my-3 text-sm">O contador histórico mostra o último número reservado no Negócios. Os novos imóveis recebem o código AIB da Central.</p>
          {sequenciasAntigas.error ? <p role="alert">Consulta indisponível.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{["Tipo","Categoria","Prefixo","Último reservado","Próximo no antigo"].map(t=><th key={t} className="py-2 text-left">{t}</th>)}</tr></thead><tbody>
            {sequenciasAntigas.data?.map(s=><tr key={s.tipo+"/"+s.categoria} className="border-t border-linha"><td>{s.tipo}</td><td>{s.categoria}</td><td>{s.prefixo}</td>
              <td>{s.proximo_numero>1?s.prefixo+"-"+String(s.proximo_numero-1).padStart(5,"0"):"Nenhum"}</td><td>{s.proximo_numero}</td></tr>)}</tbody></table></div>}
        </details>
      </Secao>
      <ConfiguracoesForm
        inicial={comPadroes(data ?? [])}
        ehDiretoria={user?.role === "admin_central"}
      />

      <Secao
        eyebrow="Servidor"
        titulo="Integrações"
        subtitulo="Configuradas no servidor por segurança (as chaves nunca chegam ao navegador). Peça ao desenvolvedor para ligar as que faltam."
      >
        <div className="grid gap-5 md:grid-cols-2">
          {integracoes.map((i) => (
            <div key={i.nome} className={"cartao flex items-start gap-4 border-l-4 p-5 " + (i.ligado ? "border-l-verde" : "border-l-linha-forte")}>
              <span className={"grid size-10 shrink-0 place-items-center rounded-xl " + (i.ligado ? "bg-verde/12 text-verde" : "bg-superficie-2 text-texto-2")}>
                <Plug className="size-5" />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-texto">{i.nome}</p>
                  <Etiqueta tom={i.ligado ? "verde" : "neutro"}>
                    {i.ligado ? <CheckCircle2 className="size-3.5" /> : <CircleDashed className="size-3.5" />}
                    {i.ligado ? "ligada" : "não configurada"}
                  </Etiqueta>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-texto-2">{i.dica}</p>
              </div>
            </div>
          ))}
        </div>
      </Secao>
    </div>
  );
}
