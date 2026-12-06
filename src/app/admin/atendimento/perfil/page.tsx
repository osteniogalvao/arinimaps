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
export default async function Perfil({searchParams}:{searchParams:Promise<{salvo?:string}>}){
  const {a,diretoria}=await acessoAtendimento(), db=supabaseAdmin();
  const [p,c]=await Promise.all([db.from("atendimento_atendentes").select("assinatura,assinar,disponibilidade,som_alerta,desktop_alerta").eq("user_id",a.userId).maybeSingle(),diretoria?db.from("atendimento_menu").select("ocultar_assinatura,som_padrao").eq("id",1).maybeSingle():{data:null,error:null}]);
  if(p.error||c.error)throw Error("Não foi possível consultar as preferências.");
  return <div className="space-y-4"><CabecalhoPagina titulo="Meu perfil no atendimento" eyebrow="Atendimento"/>
    <section className="cartao flex flex-wrap items-center justify-between gap-4 p-5"><div><Link href="/conta" className="text-verde underline">Nome, telefone, foto e tema</Link><p><Link href="/conta/seguranca" className="text-verde underline">Segurança da conta</Link></p></div>
      {!a.somenteLeitura&&<MeuPerfilAtendimento atual={p.data}/>}</section>
    <Preferencias som={p.data?.som_alerta??null} desktop={p.data?.desktop_alerta===true} leitura={!!a.somenteLeitura}/>
    {diretoria&&<form id="operacao" action={salvarConta} className="cartao grid gap-3 p-5"><h2 className="font-semibold">Apresentação da equipe</h2>
      <fieldset disabled={!!a.somenteLeitura} className="grid gap-3"><label><input type="checkbox" name="ocultar" defaultChecked={!!c.data?.ocultar_assinatura}/> Ocultar assinaturas pessoais nas respostas ao cliente</label>
      <label><input type="checkbox" name="som" defaultChecked={!!c.data?.som_padrao}/> Ativar som por padrão para a equipe</label>
      <button className="btn-contorno justify-self-start px-4 py-2">Salvar configuração da equipe</button></fieldset>{(await searchParams).salvo==="1"&&<p role="status">Configuração salva.</p>}</form>}
    </div>;
}
