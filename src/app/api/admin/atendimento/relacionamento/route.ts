import { NextResponse } from "next/server";
import { atorAtendimento,papelAtendimento,podeVer,filtroVisivel } from "@/lib/atendimento";
import { acoesValidas,condicoesValidas,EVENTOS,idValido } from "@/lib/atendimento-relacionamento";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";

const erro=(error:string,status=400)=>NextResponse.json({error},{status});
const ok=(v:unknown={ok:true})=>NextResponse.json(v,{headers:{"Cache-Control":"private,no-store"}});
const txt=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
export async function GET(){
  const a=await atorAtendimento();
  const papel=a?await papelAtendimento(a):"atendente";
  if(!a || papel==="atendente")return erro("Acesso aos relatórios do atendimento necessário.",403);
  const db=supabaseAdmin(),escopo=filtroVisivel(a,papel);
  const abertas=()=>{const r=db.from("atendimento_conversas").select("id",{count:"exact",head:true});return escopo?r.or(escopo):r;};
  let antiga=db.from("atendimento_conversas").select("id,codigo,ultima_entrada_em");
  if(escopo)antiga=antiga.or(escopo);
  const [ab,pend,sem,aguardando,maisAntiga,agentes]=await Promise.all([
    abertas().eq("status","aberta"),abertas().eq("status","pendente"),abertas().eq("status","aberta").is("responsavel",null),
    abertas().eq("status","aberta").gt("nao_lidas",0),
    antiga.eq("status","aberta").gt("nao_lidas",0)
      .not("ultima_entrada_em","is",null).order("ultima_entrada_em").order("id").limit(1).maybeSingle(),
    db.rpc("fn_atendimento_agentes_ao_vivo",{p_ator:a.userId}),
  ]);
  if([ab,pend,sem,aguardando,maisAntiga,agentes].some(r=>r.error))return erro("Falha ao consultar indicadores.",503);
  return ok({agentes:agentes.data??[],abertas:ab.count,pendentes:pend.count,semResponsavel:sem.count,naoLidas:aguardando.count,maisAntiga:maisAntiga.data,atualizado:new Date().toISOString()});
}
export async function POST(req:Request){
  const a=await atorAtendimento();
  if(!a) return erro("Acesso ao Atendimento necessário.",403);
  const b=await req.json().catch(()=>null);
  if(!b || typeof b!=="object" || Array.isArray(b))return erro("Dados inválidos.");
  const db=supabaseAdmin();
  if(b.acao==="previa"){
    if(!condicoesValidas(b.condicoes))return erro("Confira as condições.");
    const {data,error}=await db.rpc("fn_atendimento_resultados_segmento",{p_ator:a.userId,p_condicoes:b.condicoes,p_pagina:Number.isInteger(b.pagina)?b.pagina:1});
    return error?erro("Falha na consulta.",503):ok({itens:data??[]});
  }
  if(a.somenteLeitura)return erro("Acesso de edição necessário.",403);
  if(b.id!=null && !idValido(b.id))return erro("Identificador inválido.");
  const nome=txt(b.nome,150);
  if(b.acao==="vincular_empresa"){
    if(!idValido(b.conversa) || (b.empresa!==null && !idValido(b.empresa)))return erro("Dados inválidos.");
    const {data:c,error}=await db.from("atendimento_conversas").select("id,setor,responsavel,fila_caixa_id,fila_equipe_id").eq("id",b.conversa).maybeSingle();
    if(error)return erro("Falha ao consultar.",503);
    if(!c || !podeVer(a,await papelAtendimento(a),c))return erro("Conversa indisponível.",403);
    const r=await db.from("atendimento_conversas").update({empresa_contato_id:b.empresa}).eq("id",b.conversa);
    if(r.error)return erro("Não foi possível vincular a empresa.",409);
  }else if(b.acao==="segmento" || b.acao==="excluir_segmento"){
    let autor=a.userId;
    if(b.id){
      const {data:s,error}=await db.from("atendimento_segmentos").select("autor,pessoal").eq("id",b.id).maybeSingle();
      if(error)return erro("Falha ao consultar.",503);
      if(!s || (s.autor!==a.userId && (s.pessoal || !a.administradorCaixa)))return erro("Segmento indisponível.",403);
      autor=s.autor;
    }
    if(b.acao==="excluir_segmento"){
      if(!b.id)return erro("Selecione o segmento.");
      const r=await db.from("atendimento_segmentos").delete().eq("id",b.id);
      if(r.error)return erro("Falha ao remover.",503);
    }else{
      if(!nome || !condicoesValidas(b.condicoes) || !["conversa","contato"].includes(b.tipo))return erro("Confira o nome e as condições.");
      if(b.pessoal!==true && !a.administradorCaixa)return erro("Só a administração publica segmentos para toda a equipe.",403);
      const dados={nome,autor,tipo:b.tipo,pessoal:b.pessoal===true,condicoes:b.condicoes};
      const r=b.id?await db.from("atendimento_segmentos").update(dados).eq("id",b.id):await db.from("atendimento_segmentos").insert(dados);
      if(r.error)return erro("Falha ao salvar o segmento.",503);
    }
  }else{
    if(!a.administradorCaixa)return erro("Administração da Caixa necessária.",403);
    if(b.acao==="empresa"){
      if(!nome)return erro("Informe o nome da empresa.");
      const dados={nome,dominio:txt(b.dominio,150),email:txt(b.email,160),telefone:txt(b.telefone,40),cidade:txt(b.cidade,150),uf:txt(b.uf,2),setor:txt(b.setor,120),observacoes:txt(b.observacoes,2000)};
      const r=b.id?await db.from("atendimento_empresas").update(dados).eq("id",b.id):await db.from("atendimento_empresas").insert(dados);
      if(r.error)return erro("Falha ao salvar a empresa.",503);
    }else if(b.acao==="regra"){
      if(!nome||!Object.hasOwn(EVENTOS,String(b.evento))||!condicoesValidas(b.condicoes,true)||!acoesValidas(b.acoes))return erro("Confira o evento, as condições e as ações.");
      const dados={nome,evento:b.evento,condicoes:b.condicoes,acoes:b.acoes,ativo:false};
      const r=b.id?await db.from("atendimento_regras").update(dados).eq("id",b.id):await db.from("atendimento_regras").insert(dados);
      if(r.error)return erro("Falha ao salvar a regra.",503);
    }else if(b.acao==="ativar_regra" || b.acao==="pesquisa"){
      if(!idValido(b.id) || typeof b.ativo!=="boolean")return erro("Selecione o cadastro.");
      if(b.mensagem!==undefined && (typeof b.mensagem!=="string" || b.mensagem.trim().length>450)) return erro("Use até 450 caracteres no convite.");
      const convite=typeof b.mensagem==="string"?{mensagem_satisfacao:b.mensagem.trim()||null}:{};
      const r=b.acao==="pesquisa"?await db.from("atendimento_filas").update({pesquisa_satisfacao:b.ativo,...convite}).eq("id",b.id).eq("tipo","caixa")
        :await db.from("atendimento_regras").update({ativo:b.ativo}).eq("id",b.id);
      if(r.error)return erro("Falha ao atualizar.",503);
    }else return erro("Ação desconhecida.");
  }
  await logAudit({user_id:a.userId,acao:"atendimento_"+b.acao,entidade:"atendimento",entidade_id:b.id||b.conversa||undefined});
  return ok();
}
