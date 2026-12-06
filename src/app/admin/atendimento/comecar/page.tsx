import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { PASSOS_ATENDIMENTO, passoValido, type PassoAtendimento } from "@/lib/atendimento-preferencias";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";

const caminho="/admin/atendimento/comecar";
async function conferir(form:FormData){
  "use server";
  const {a,diretoria}=await acessoAtendimento(), passo=form.get("passo");
  if(!diretoria||a.somenteLeitura||!passoValido(passo))redirect(caminho);
  const db=supabaseAdmin(), marcado=form.get("conferido")==="1";
  const r=marcado?await db.from("atendimento_passos_conferidos").upsert({passo,conferido_por:a.userId,conferido_em:new Date().toISOString()})
    :await db.from("atendimento_passos_conferidos").delete().eq("passo",passo);
  if(r.error)throw Error("Não foi possível salvar a conferência.");
  await logAudit({user_id:a.userId,entidade:"atendimento_passos_conferidos",acao:marcado?"passo_conferido":"passo_reaberto",dados_depois:{passo}});
  revalidatePath(caminho);
}
export default async function Comecar(){
  const {a,diretoria}=await acessoAtendimento(),db=supabaseAdmin();
  const [marca,equipe,bloqueios,canal,externos,horario,respostas,etiquetas,manuais]=await Promise.all([
    db.from("settings").select("valor").eq("chave","nome_sistema").maybeSingle(),
    db.from("profiles").select("user_id,role,setores").in("role",["analista_arini","admin_central"]).eq("ativo",true),
    db.from("atendimento_permissoes").select("user_id").eq("papel","bloqueado"),
    db.from("settings").select("valor").eq("chave","atendimento_chat_site").maybeSingle(),
    db.from("atendimento_canais_externos").select("id",{head:true,count:"exact"}).eq("ativo",true),
    db.from("atendimento_setores_horario").select("setor",{head:true,count:"exact"}),
    db.from("atendimento_respostas").select("id",{head:true,count:"exact"}),
    db.from("atendimento_etiquetas").select("nome",{head:true,count:"exact"}),
    db.from("atendimento_passos_conferidos").select("passo")
  ]);
  if([marca,equipe,bloqueios,canal,externos,horario,respostas,etiquetas,manuais].some(r=>r.error))throw Error("Não foi possível verificar os primeiros passos.");
  const bloqueados=new Set((bloqueios.data??[]).map(p=>p.user_id));
  const habilitados=(equipe.data??[]).filter(p=>p.role==="admin_central" || p.setores?.includes("diretoria") || !bloqueados.has(p.user_id)).length;
  const manual=new Set((manuais.data??[]).map(p=>p.passo));
  const detectado:Record<PassoAtendimento,boolean>={conta:typeof marca.data?.valor==="string"&&!!marca.data.valor.trim(),agentes:habilitados>1,canal:canal.data?.valor===true||!!externos.count,horario:!!horario.count,respostas:!!respostas.count,etiquetas:!!etiquetas.count};
  const total=PASSOS_ATENDIMENTO.filter(p=>detectado[p.id]||manual.has(p.id)).length;
  return <div className="space-y-4"><CabecalhoPagina titulo="Primeiros passos" eyebrow="Atendimento" subtitulo={total+" de "+PASSOS_ATENDIMENTO.length+" etapas conferidas"}/>
    <ol className="space-y-2">{PASSOS_ATENDIMENTO.map(p=><li key={p.id} className="cartao flex flex-wrap items-center justify-between gap-3 p-4"><div><strong>{p.titulo}</strong><p>{detectado[p.id]?"Cadastro detectado":manual.has(p.id)?"Conferido pela administração":"Pendente de conferência"}</p>{p.id==="canal"&&<small>O chat do site e os canais externos ativos entram na verificação automática. Confira o estado de outros provedores em Canais.</small>}</div>
      {diretoria&&<div className="flex flex-wrap items-center gap-3"><Link className="text-verde underline" href={p.href}>Abrir {p.titulo.toLowerCase()}</Link>
        {!a.somenteLeitura&&!detectado[p.id]&&<form action={conferir}><input type="hidden" name="passo" value={p.id}/><input type="hidden" name="conferido" value={manual.has(p.id)?"0":"1"}/><button className="btn-contorno px-3 py-1">{manual.has(p.id)?"Reabrir":"Confirmar conferência"}</button></form>}</div>}
    </li>)}</ol><Link href="/admin/atendimento" className="text-verde underline">Abrir minha caixa</Link></div>;
}
