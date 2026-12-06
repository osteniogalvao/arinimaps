import { contaCatalogoMeta } from "@/lib/atendimento-modelos-meta-servidor";
import { CatalogoModelos } from "@/components/atendimento/ModelosMetaAtendimento";
import { WidgetsAtendimento } from "@/components/atendimento/WidgetsAtendimento";
import Link from "next/link";
import { redirect } from "next/navigation";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { falta0156, lerMenu } from "@/lib/atendimento";
import { setoresDe } from "@/lib/setores";
import ConfigAtendimento from "@/components/atendimento/ConfigAtendimento";
import ConfigExtraAtendimento from "@/components/atendimento/ConfigExtraAtendimento";
import { evolutionAjustes, evolutionConfigurada, EvolutionErro } from "@/lib/whatsapp/evolution";
import type { HorarioSetor } from "@/lib/atendimento-horario";
import { telegramConfigurado } from "@/lib/meta-mensagens";

export const metadata = { title: "Configurar atendimento" };

/** Diretoria: menu automático do WhatsApp, respostas prontas, recepção e prazo de resposta. */
export default async function ConfigurarAtendimento() {
  const { a, papel } = await acessoAtendimento();
  if (papel !== "administrador") redirect("/admin/atendimento");
  const admin = supabaseAdmin();
  const [{ menu, opcoes, erro }, respostas, equipe, prazo, horarios, chatSite, crmAuto, etiquetas, ligacoes, delegacoes] = await Promise.all([
    lerMenu(),
    admin.from("atendimento_respostas").select("id, atalho, titulo, texto, setor").order("atalho"),
    admin.from("profiles").select("user_id, nome, role, setores, atendimento_recepcao").in("role", ["admin_central", "analista_arini"]).eq("ativo", true).order("nome"),
    admin.from("settings").select("valor").eq("chave", "atendimento_prazo_minutos").maybeSingle(),
    admin.from("atendimento_setores_horario").select("setor, dias, inicio, fim, prazo_minutos, mensagem_fora"),
    admin.from("settings").select("valor").eq("chave", "atendimento_chat_site").maybeSingle(),
    // a 0183 grava esta chave: sem ela, a tela não oferece autoatendimento nem CRM automático
    admin.from("settings").select("valor").eq("chave", "atendimento_crm_automatico").maybeSingle(),
    // 0185: catálogo de etiquetas e ajustes do número na Evolution
    admin.from("atendimento_etiquetas").select("nome, cor, descricao").order("nome"),
    evolutionConfigurada()
      ? evolutionAjustes().then((l) => ({ l, erro: null }), (e) => ({ l: null, erro: e instanceof EvolutionErro ? `A Evolution não respondeu: ${e.mensagem}` : "A Evolution não respondeu." }))
      : Promise.resolve({ l: null, erro: "O WhatsApp não está na Evolution; recusar ligações e os demais ajustes do número só existem lá." }),
    admin.from("atendimento_permissoes").select("user_id,papel"),
  ]);
  const contaMeta=contaCatalogoMeta();
  const catalogo=contaMeta ? await admin.from("atendimento_catalogo_meta").select("modelos,sincronizado_em").eq("conta",contaMeta).maybeSingle() : {data:null,error:null};
  const widgets=await admin.from("atendimento_widgets").select("id,titulo,saudacao,token,cor,posicao,origens,pedir_nome,ativo,updated_at").order("titulo");
  if (erro || !menu) {
    return (
      <div className="space-y-4">
        <CabecalhoPagina titulo="Configurar atendimento" eyebrow="Diretoria" />
        <p className="cartao p-5" role="alert">{falta0156(erro) || !menu ? "Falta rodar a migration 0156 (Atendimento por setores) no Supabase." : "Falha ao carregar."}</p>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <CabecalhoPagina titulo="Configurar atendimento" eyebrow="Diretoria" />
      <p className="text-sm text-texto-2">
        Um número de WhatsApp para a empresa toda. O cliente recebe o menu, escolhe o assunto e cai na fila do setor; quem já tem negociação
        aberta vai direto ao corretor, e proprietário ou parceiro reconhecido pelo telefone pula o menu. O que não for escolhido fica na caixa
        central para a recepção triar. <Link href="/admin/atendimento" className="font-semibold text-verde underline">Abrir o atendimento</Link>
      </p>
      <Link className="btn-contorno inline-block px-4 py-2" href="/admin/atendimento/filas">Gerenciar equipes, caixas, prazos e atributos</Link>
      {temSetor(a, "diretoria") && <Link className="btn-contorno inline-block px-4 py-2" href="/admin/atendimento/configurar/canais-externos">Configurar e-mail, SMS e API</Link>}
      {a.role==="admin_central" && <a className="text-verde underline" href="/admin/atendimento/integracoes">Bots e webhooks externos</a>}
      <Link href="/admin/atendimento/perfil#aparencia" className="btn-contorno inline-block px-4 py-2">Aparência da caixa</Link>
      {temSetor(a,"diretoria")&&<Link href="/admin/atendimento/configurar/apps" className="btn-contorno inline-block px-4 py-2">Apps externos da conversa</Link>}
      <ConfigAtendimento
        podeDelegar={temSetor(a, "diretoria") && !a.somenteLeitura && !delegacoes.error}
        menu={menu}
        opcoes={opcoes}
        respostas={respostas.data ?? []}
        prazo={Number(prazo.data?.valor ?? 30) || 30}
        horarios={horarios.error ? null : (horarios.data ?? []).map((h) => ({
          ...h, inicio: String(h.inicio).slice(0, 5), fim: String(h.fim).slice(0, 5),
        })) as HorarioSetor[]}
        chatSite={chatSite.data?.valor === true}
        crmAutomatico={crmAuto.data ? crmAuto.data.valor === true : null}
        telegram={telegramConfigurado()}
        equipe={(equipe.data ?? []).map((p) => ({
          user_id: p.user_id as string, nome: (p.nome as string) || "Sem nome", diretoria: p.role === "admin_central",
          recepcao: !!p.atendimento_recepcao, permissaoCaixa: delegacoes.data?.find(d => d.user_id === p.user_id)?.papel || "atendente",
          setores: setoresDe(p.role as string, p.setores as string[] | null),
        }))}
      />
      {catalogo.error ? <p role="alert">Não foi possível carregar os modelos do WhatsApp.</p>:<CatalogoModelos configurado={!!contaMeta} dados={catalogo.data} editar={!a.somenteLeitura}/>}
      {widgets.error ? <p role="alert">Não foi possível carregar os chats externos.</p> : <WidgetsAtendimento widgets={widgets.data??[]} editar={!a.somenteLeitura}/> }
      <ConfigExtraAtendimento
        autoResolverDias={"auto_resolver_dias" in menu ? (menu as { auto_resolver_dias: number | null }).auto_resolver_dias : undefined}
        etiquetas={etiquetas.error ? null : etiquetas.data ?? []}
        ligacoes={ligacoes.l} ligacoesErro={ligacoes.erro}
      />
    </div>
  );
}
