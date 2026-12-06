import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { destinoAppPainel } from "@/lib/atendimento-conta";
import { temSetor } from "@/lib/authz";
import { urlDoSite } from "@/lib/compartilhar";
import { logAudit } from "@/lib/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";

const rota="/admin/atendimento/configurar/apps", uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
async function salvar(form:FormData){
  "use server";
  const {a}=await acessoAtendimento();
  if(!temSetor(a,"diretoria")||a.somenteLeitura)redirect("/admin/atendimento");
  const id=String(form.get("id")??""),acao=form.get("acao"),db=supabaseAdmin();
  if(id&&!uuid.test(id))redirect(rota+"?erro=1");
  if(acao==="remover"&&id) {
    const {error}=await db.from("atendimento_apps_painel").delete().eq("id",id);
    if(error)throw Error("Falha ao remover o app.");
  } else {
    const destino=destinoAppPainel(form.get("endereco"),form.get("origem"),urlDoSite()),nome=String(form.get("nome")??"").trim();
    if(!destino||!nome||nome.length>100)redirect(rota+"?erro=1");
    const linha={nome,...destino,ativo:form.has("ativo")};
    const {error}=id?await db.from("atendimento_apps_painel").update(linha).eq("id",id):await db.from("atendimento_apps_painel").insert(linha);
    if(error)redirect(rota+"?erro=1");
  }
  await logAudit({user_id:a.userId,acao:acao==="remover"?"atendimento_app_remover":"atendimento_app_salvar",entidade:"atendimento_apps_painel",entidade_id:id||undefined});
  revalidatePath(rota);redirect(rota+"?salvo=1");
}
type App={id:string;nome:string;endereco:string;origem:string;ativo:boolean};
function Campos({app,leitura}:{app?:App;leitura:boolean}){
  return <form action={salvar} className="cartao grid gap-3 p-5"><h2 className="font-semibold">{app?.nome??"Novo app da conversa"}</h2>
    <fieldset disabled={leitura} className="grid gap-3">{app&&<input type="hidden" name="id" value={app.id}/>}
    <label>Nome<input className="campo" name="nome" defaultValue={app?.nome} maxLength={100} required/></label>
    <label>Origem HTTPS autorizada pela Diretoria<input className="campo" name="origem" type="url" defaultValue={app?.origem} maxLength={255} required/></label>
    <label>Endereço da página incorporada<input className="campo" name="endereco" type="url" defaultValue={app?.endereco} maxLength={1000} required/></label>
    <label><input type="checkbox" name="ativo" defaultChecked={app?.ativo}/> Disponibilizar na lateral das conversas da equipe</label>
    <div className="flex flex-wrap gap-3"><button className="btn-contorno px-3 py-1.5">Salvar app</button>{app&&<button className="text-critico underline" formNoValidate name="acao" value="remover">Remover app</button>}</div></fieldset></form>;
}
export default async function Apps({searchParams}:{searchParams:Promise<{erro?:string;salvo?:string}>}){
  const {a}=await acessoAtendimento();if(!temSetor(a,"diretoria"))redirect("/admin/atendimento");
  const {data,error}=await supabaseAdmin().from("atendimento_apps_painel").select("id,nome,origem,endereco,ativo").order("nome");
  if(error)throw Error("Falha ao consultar os apps.");
  const sp=await searchParams;
  return <div className="space-y-4"><CabecalhoPagina titulo="Apps externos da conversa" eyebrow="Atendimento" subtitulo="O app abre sob demanda. Cadastre somente o endereço público aprovado; a integração não envia dados da conversa."/>
    {sp.erro&&<p role="alert">Confira o nome, a origem e a URL HTTPS, sem credenciais, parâmetros ou fragmento. O endereço precisa pertencer à origem autorizada.</p>}{sp.salvo&&<p role="status">Lista atualizada.</p>}
    {(data??[]).map(p=><Campos key={p.id} app={p} leitura={!!a.somenteLeitura}/>)}{!a.somenteLeitura&&<Campos leitura={false}/>}</div>;
}
