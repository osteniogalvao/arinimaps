import "server-only";
import { notFound, redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { daCarteira, soCaptacoesProprias } from "@/lib/crm2/acesso-captacao";
import type { PerfilCrm2 } from "@/lib/crm2/sessao";

export const idOrigemValido=(id:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export async function redirecionarImovelAntigo(id:string, perfil:PerfilCrm2, secao:"captacao"|"editar"|"juridico"|"marketing"):Promise<never> {
  if(!idOrigemValido(id))notFound();
  const db=supabaseAdmin(), mapa=await db.from("crm_negocios_imoveis").select("property_id").eq("origem_id",id).maybeSingle();
  if(mapa.error)throw Error("Falha ao conferir a origem do imóvel.");
  const nativo=mapa.data?.property_id;
  if(nativo){
    if((secao==="captacao"||secao==="editar")&&soCaptacoesProprias(perfil.setores)){
      const {data,error}=await db.from("properties").select("created_by,captador_user_id").eq("id",nativo).maybeSingle();
      if(error)throw Error("Falha ao conferir a carteira do imóvel.");
      if(!data||!daCarteira(perfil.id,data))notFound();
    }
    if(secao==="editar")redirect(`/admin/captacao/${nativo}/editar`);
    if(secao==="captacao")redirect(`/admin/captacao/${nativo}`);
    redirect(`/admin/${secao}/imoveis/${nativo}`);
  }
  if(!perfil.setores.some(s=>["operacoes","comercial","administrativo","diretoria"].includes(s)))notFound();
  const {data,error}=await db.from("crm_antigo_registros").select("id_antigo").eq("tabela","properties").eq("id_antigo",id).maybeSingle();
  if(error)throw Error("Falha ao consultar a ficha histórica.");
  if(data)redirect(`/admin/crm-antigo?aba=properties&origem=${id}`);
  notFound();
}

export async function procurarPessoaImobiliaria(id:string,tipo:"cliente"|"proprietario",incluirAtual:boolean) {
  if(!idOrigemValido(id))return null;
  let q=supabaseAdmin().from(tipo==="cliente"?"crm_clientes_equipe":"crm_proprietarios_equipe").select("id");
  q=incluirAtual?q.or(`id.eq.${id},origem_negocios_id.eq.${id}`):q.eq("origem_negocios_id",id);
  const {data,error}=await q.maybeSingle();
  if(error)throw Error("Falha ao conferir o cadastro indicado.");
  return data?.id??null;
}
