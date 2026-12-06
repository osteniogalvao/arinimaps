import { IDIOMAS_CONTA,FUSOS_CONTA,contaValida } from "@/lib/atendimento-conta";
import Paleta from "./Paleta";
import { temSetor } from "@/lib/authz";
import { paletaEfetiva, paletaValida, PALETAS_ATENDIMENTO } from "@/lib/atendimento-paleta";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import MeuPerfilAtendimento from "@/components/atendimento/MeuPerfilAtendimento";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import Preferencias from "./Preferencias";

const caminho="/admin/atendimento/perfil";
async function salvarConta(form:FormData){
  "use server";
  const {a,diretoria}=await acessoAtendimento();
  if(!diretoria||a.somenteLeitura)redirect(caminho);
  const {data,error}=await supabaseAdmin().from("atendimento_menu").update({som_padrao:form.has("som"),ocultar_assinatura:form.has("ocultar")}).eq("id",1).select("id").maybeSingle();
  if(error||!data)throw Error("Falha ao salvar a apresentação da conta.");
  await logAudit({user_id:a.userId,acao:"atendimento_conta_apresentacao",entidade:"atendimento_menu"});
  revalidatePath("/admin/atendimento","layout");redirect(caminho+"?salvo=1#operacao");
}
async function salvarPoliticaConta(form:FormData){
  "use server";
  const {a}=await acessoAtendimento(),idioma=form.get("idioma"),fuso=form.get("fuso");
  if(!temSetor(a,"diretoria")||a.somenteLeitura||!contaValida(idioma,fuso))redirect(caminho);
  const dados={idioma_conta:idioma,fuso_conta:fuso,recepcao_ve_atribuidas:form.has("recepcao")};
  const {error,data}=await supabaseAdmin().from("atendimento_menu").update(dados).eq("id",1).select("id").maybeSingle();
  if(error||!data)throw Error("Falha ao atualizar a conta.");
  await logAudit({user_id:a.userId,acao:"atendimento_politica_conta",entidade:"atendimento_menu",dados_depois:dados});
  revalidatePath("/admin/atendimento","layout");redirect(caminho+"?salvo=politica#conta");
}
async function salvarPaletaConta(form:FormData){
  "use server";
  const {a}=await acessoAtendimento(), cor=form.get("cor");
  if(!temSetor(a,"diretoria")||a.somenteLeitura||!paletaValida(cor))redirect(caminho);
  const {error}=await supabaseAdmin().from("settings").upsert({chave:"atendimento_paleta_padrao",valor:cor},{onConflict:"chave"});
  if(error)throw Error("Falha ao salvar a cor da equipe.");
  await logAudit({user_id:a.userId,acao:"atendimento_paleta_padrao",entidade:"settings",dados_depois:{cor}});
  revalidatePath("/admin/atendimento","layout"); redirect(caminho+"?salvo=paleta#aparencia");
}
export default async function Perfil({searchParams}:{searchParams:Promise<{salvo?:string}>}){
  const {a,diretoria}=await acessoAtendimento(), db=supabaseAdmin();
  const [prefs,cor,p,c]=await Promise.all([db.from("profiles").select("preferencias").eq("user_id",a.userId).maybeSingle(),db.from("settings").select("valor").eq("chave","atendimento_paleta_padrao").maybeSingle(),db.from("atendimento_atendentes").select("assinatura,assinar,disponibilidade,som_alerta,desktop_alerta").eq("user_id",a.userId).maybeSingle(),diretoria?db.from("atendimento_menu").select("ocultar_assinatura,som_padrao,idioma_conta,fuso_conta,recepcao_ve_atribuidas").eq("id",1).maybeSingle():{data:null,error:null}]);
  if(p.error||c.error||prefs.error||cor.error)throw Error("Não foi possível consultar as preferências.");
  const padrao=paletaEfetiva(null,cor.data?.valor),pessoal=prefs.data?.preferencias?.atendimento_cor;
  return <div className="space-y-4"><CabecalhoPagina titulo="Meu perfil no atendimento" eyebrow="Atendimento"/>
    <section className="cartao flex flex-wrap items-center justify-between gap-4 p-5"><div><Link href="/conta" className="text-verde underline">Nome, telefone, foto e tema</Link><p><Link href="/conta/seguranca" className="text-verde underline">Segurança da conta</Link></p></div>
      {!a.somenteLeitura&&<MeuPerfilAtendimento atual={p.data}/>}</section>
    <Preferencias som={p.data?.som_alerta??null} desktop={p.data?.desktop_alerta===true} leitura={!!a.somenteLeitura}/>
    <section id="aparencia" className="cartao grid gap-4 p-5"><h2 className="font-semibold">Aparência da caixa</h2>
      <p>A cor se aplica aos botões e às suas mensagens enviadas. Padrão da equipe · {PALETAS_ATENDIMENTO[padrao]}.</p>
      <Paleta pessoal={paletaValida(pessoal)?pessoal:"auto"} padrao={padrao} leitura={!!a.somenteLeitura}/>
      {temSetor(a,"diretoria")&&!a.somenteLeitura&&<form action={salvarPaletaConta} className="grid gap-2"><label>Cor padrão da equipe<select className="campo" name="cor" defaultValue={padrao}>
        {Object.entries(PALETAS_ATENDIMENTO).map(([id,n])=><option value={id} key={id}>{n}</option>)}</select></label><button className="btn-contorno justify-self-start px-4 py-1.5">Aplicar à equipe</button></form>}
      {(await searchParams).salvo==="paleta"&&<p role="status">Cor da equipe salva.</p>}</section>
    {temSetor(a,"diretoria")&&<form id="conta" action={salvarPoliticaConta} className="cartao grid gap-3 p-5"><h2 className="font-semibold">Conta e política de triagem</h2><fieldset disabled={!!a.somenteLeitura} className="grid gap-2">
      <label>Idioma de referência da conta<select className="campo" name="idioma" defaultValue={c.data?.idioma_conta??"pt-BR"}>{Object.entries(IDIOMAS_CONTA).map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></label>
      <label>Fuso de referência da conta<select className="campo" name="fuso" defaultValue={c.data?.fuso_conta??"America/Sao_Paulo"}>{FUSOS_CONTA.map(f=><option key={f}>{f}</option>)}</select></label>
      <p className="text-sm text-texto-2">Os horários de expediente são configurados em cada caixa. Os modelos do WhatsApp usam o idioma aprovado pela Meta.</p>
      <label><input type="checkbox" name="recepcao" defaultChecked={!!c.data?.recepcao_ve_atribuidas}/> Permitir à Recepção acompanhar conversas de outras equipes após a triagem</label>
      <small>Desmarcada, a Recepção acompanha a central, sua carteira e suas filas.</small><button className="btn-contorno justify-self-start px-4 py-1.5">Salvar política da conta</button></fieldset>
      {(await searchParams).salvo==="politica"&&<p role="status">Política da conta salva.</p>}</form>}
    {diretoria&&<form id="operacao" action={salvarConta} className="cartao grid gap-3 p-5"><h2 className="font-semibold">Apresentação da equipe</h2>
      <fieldset disabled={!!a.somenteLeitura} className="grid gap-3"><label><input type="checkbox" name="ocultar" defaultChecked={!!c.data?.ocultar_assinatura}/> Ocultar assinaturas pessoais nas respostas ao cliente</label>
      <label><input type="checkbox" name="som" defaultChecked={!!c.data?.som_padrao}/> Ativar som por padrão para a equipe</label>
      <button className="btn-contorno justify-self-start px-4 py-2">Salvar configuração da equipe</button></fieldset>{(await searchParams).salvo==="1"&&<p role="status">Configuração salva.</p>}</form>}
    </div>;
}
