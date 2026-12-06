import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { exigirEquipe } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";

const pagina="/admin/equipe/identidades";
const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const mensagens={
  salvo:"Vínculo atualizado.", colisao:"A identidade ou a conta já possui um vínculo diferente. Confira os vínculos existentes.",
  conta:"A conta interna precisa estar ativa, ter concluído o primeiro acesso pelo convite e corresponder ao e-mail confirmado informado. Confira também se o vínculo ainda está vigente.",
  invalido:"Confira o cadastro escolhido, a conta e a confirmação da identidade.",falha:"Falha ao alterar o vínculo."
};
async function acesso(){
  const u=await exigirEquipe();
  if(u.role!=="admin_central")redirect("/admin/equipe");
  return u;
}
async function salvar(form:FormData){
  "use server";
  const u=await acesso();if(u.equipe_acesso==="leitura")redirect(pagina);
  const acao=form.get("acao"),tipo=form.get("tipo"),origem=String(form.get("origem")??""),anterior=String(form.get("anterior")??"");
  const email=String(form.get("email")??"").trim();
  if(!form.has("conferido")||!["crm","perfil","colaborador"].includes(String(tipo))||!uuid.test(origem)||!["vincular","desvincular"].includes(String(acao))
    ||(acao==="vincular"&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))||(acao==="desvincular"&&!uuid.test(anterior)))redirect(pagina+"?aviso=invalido");
  const {error}=await supabaseAdmin().rpc("fn_crm_alterar_identidade",{p_ator:u.id,p_tipo:tipo,p_origem:origem,p_acao:acao,p_email:email||null,p_anterior:anterior||null});
  if(error)redirect(pagina+"?aviso="+(error.code==="23505"?"colisao":["P0002","P0003"].includes(error.code)?"conta":"falha"));
  revalidatePath(pagina);revalidatePath("/admin/ponto/historico");revalidatePath("/admin/atendimento","layout");
  redirect(pagina+"?aviso=salvo");
}
type Item={tipo:string;id:string;nome:string;destino?:string;filas?:string[];ativo?:boolean};
export default async function Identidades({searchParams}:{searchParams:Promise<{item?:string;aviso?:string}>}){
  const u=await acesso(),db=supabaseAdmin(),sp=await searchParams;
  const [perfis,ponto,crm,horas,membros,filas,contas]=await Promise.all([
    db.from("crm_perfis_origem_negocios").select("origem_id,nome,ativo_na_origem").order("nome"),
    db.from("ponto_antigo_pessoas").select("tipo,id_antigo,nome").order("nome"),
    db.from("crm_identidades_negocios").select("origem_id,user_id"),
    db.from("ponto_antigo_vinculos").select("titular_tipo,titular_id,user_id"),
    db.from("atendimento_filas_membros_origem").select("fila_id,perfil_antigo"),
    db.from("atendimento_filas").select("id,nome"),db.from("profiles").select("user_id,nome").in("role",["admin_central","analista_arini"])
  ]);
  if([perfis,ponto,crm,horas,membros,filas,contas].some(x=>x.error))throw Error("Não foi possível consultar as identidades históricas.");
  const itens:Item[]=[...(perfis.data??[]).map(p=>({tipo:"crm",id:p.origem_id,nome:p.nome,ativo:p.ativo_na_origem,
      destino:crm.data?.find(v=>v.origem_id===p.origem_id)?.user_id,filas:membros.data?.filter(v=>v.perfil_antigo===p.origem_id).map(v=>filas.data?.find(f=>f.id===v.fila_id)?.nome??"Fila histórica")})),
    ...(ponto.data??[]).map(p=>({tipo:p.tipo,id:p.id_antigo,nome:p.nome,destino:horas.data?.find(h=>h.titular_tipo===p.tipo&&h.titular_id===p.id_antigo)?.user_id}))];
  const s=itens.find(x=>x.tipo+"/"+x.id===sp.item),crmSelecionado=s?.tipo==="crm";
  return <div className="max-w-3xl space-y-4"><CabecalhoPagina titulo="Identidades da imobiliária" eyebrow="Equipe · Diretoria"/>
    <p>Vincule apenas uma identidade confirmada pessoalmente a uma conta interna real que já aceitou o convite e confirmou o próprio e-mail. A conta conserva seus setores e cargos.</p>
    {sp.aviso&&Object.hasOwn(mensagens,sp.aviso)&&<p role="status">{mensagens[sp.aviso as keyof typeof mensagens]}</p>}
    <form className="cartao grid gap-3 p-5"><label>Cadastro antigo<select className="campo" name="item" defaultValue={sp.item??""} required><option value="">Escolher</option>
      {itens.map(v=><option key={v.tipo+"/"+v.id} value={v.tipo+"/"+v.id}>{v.nome} · {v.tipo==="crm"?"CRM e filas":"Ponto · "+(v.tipo==="perfil"?"perfil":"titular do terminal")} · {v.id.slice(-8)}{v.destino?" · vinculado":""}</option>)}</select></label><button className="btn-contorno justify-self-start px-3 py-1.5">Conferir alcance</button></form>
    {s&&<section className="cartao space-y-3 p-5"><h2 className="font-semibold">{s.nome}</h2><p>{crmSelecionado?"O vínculo permite consultar os avisos particulares da origem e habilita as filiações históricas elegíveis na Caixa. O gestor pode revogar cada filiação no Atendimento.":"O vínculo libera somente a consulta das marcações históricas do titular selecionado. A conta do operador do terminal não identifica automaticamente quem bateu o ponto."}</p>
      {crmSelecionado&&<p>{s.filas?.length?"Filiações de origem · "+s.filas.join(", "):"Sem filiações de origem."}{s.ativo===false?" O perfil estava inativo na origem. As filas não serão concedidas.":""}</p>}
      <p>{s.destino?"Vinculada a "+(contas.data?.find(c=>c.user_id===s.destino)?.nome??"conta interna")+" · "+s.destino.slice(-8):"Nenhuma conta vinculada."}</p>
      {u.equipe_acesso!=="leitura"&&<form key={s.tipo+s.id+String(s.destino)} action={salvar} className="grid gap-3">
        <input type="hidden" name="origem" value={s.id}/><input type="hidden" name="tipo" value={s.tipo}/><input type="hidden" name="acao" value={s.destino?"desvincular":"vincular"}/><input type="hidden" name="anterior" value={s.destino??""}/>
        {!s.destino&&<label>E-mail confirmado da conta real no Brasil<input className="campo" type="email" name="email" autoComplete="off" maxLength={254} required/></label>}
        <label><input type="checkbox" name="conferido" required/> {s.destino?"Confirmo a retirada deste vínculo e dos acessos que ele concedeu.":"Conferi a identidade da pessoa e autorizo o acesso histórico indicado acima."}</label>
        <button className="btn-contorno justify-self-start px-4 py-1.5">{s.destino?"Retirar vínculo":"Vincular conta confirmada"}</button></form>}</section>}
    <Link className="text-verde underline" href="/admin/equipe">Voltar à equipe</Link></div>;
}
