import { atorAtendimento,papelAtendimento,podeVer,type Conversa } from "@/lib/atendimento";
import { provedorWhatsapp } from "@/lib/meta";
import { evolutionEditarTexto,EvolutionErro } from "@/lib/whatsapp/evolution";
import { marcaSaida,permiteEditarSaida } from "@/lib/atendimento-edicao";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { jsonLimitado } from "@/lib/seguranca/json-limitado";
import { conferirOrigem } from "@/lib/seguranca/origem";
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const erro=(error:string,status:number)=>Response.json({error},{status});
export async function POST(req:Request,ctx:RouteContext<"/api/admin/atendimento/[id]/edicao">){
  const a=await atorAtendimento();
  if(!a?.ehArini||a.somenteLeitura||!conferirOrigem(req).ok)return erro("Sem acesso à edição.",403);
  const {id}=await ctx.params, b=await jsonLimitado(req,20000);
  if(!uuid.test(id)||!b||typeof b.registro!=="string"||!uuid.test(b.registro)||!["nota","mensagem"].includes(String(b.tipo))||typeof b.texto!=="string"||typeof b.anterior!=="string")return erro("Registro inválido.",400);
  const texto=b.texto.trim();
  if(!texto||texto.length>(b.tipo==="nota"?2000:4000))return erro("Confira o tamanho do texto.",400);
  const db=supabaseAdmin();
  const [conv,papel]=await Promise.all([db.from("atendimento_conversas").select("*").eq("id",id).maybeSingle(),papelAtendimento(a)]);
  if(conv.error)return erro("Falha ao consultar a conversa.",503);
  if(!conv.data)return erro("Conversa não encontrada.",404);
  if(!podeVer(a,papel,conv.data as Conversa))return erro("A conversa pertence a outra fila.",403);
  const admin=papel==="administrador";
  if(b.tipo==="nota"){
    const nota=await db.from("atendimento_eventos").select("id,autor,texto").eq("id",b.registro).eq("conversa_id",id).eq("acao","nota").maybeSingle();
    if(nota.error)return erro("Falha ao consultar a nota.",503);
    if(!nota.data)return erro("Nota não encontrada.",404);
    if(!nota.data.autor||(!admin&&nota.data.autor!==a.userId))return erro("Somente o autor ou a administração pode editar a nota.",403);
    const gravada=await db.from("atendimento_eventos").update({texto,editada_em:new Date().toISOString()}).eq("id",b.registro).eq("conversa_id",id).eq("texto",b.anterior).select("id").maybeSingle();
    if(gravada.error)return erro("Falha ao salvar a nota.",503);
    if(!gravada.data)return erro("A nota mudou. Reabra o registro.",409);
  }else{
    const m=await db.from("whatsapp_mensagens").select("id,direcao,tipo,status,enviado_por,texto,created_at,wa_id,canal,edicao_token,edicao_solicitada,edicao_texto").eq("id",b.registro).eq("conversa_id",id).maybeSingle();
    if(m.error)return erro("Falha ao consultar a mensagem.",503);
    if(!m.data)return erro("Mensagem não encontrada.",404);
    const atual=m.data, telefone=String(conv.data.telefone);
    if(!permiteEditarSaida(atual,a.userId,admin,Date.now())||!atual.wa_id||!/^[\w.:-]{1,180}$/.test(atual.wa_id)||!/^\+?\d{8,16}$/.test(telefone)||
      ![null,"whatsapp"].includes(atual.canal??null)||provedorWhatsapp()!=="evolution")return erro("Esta mensagem não pode ser editada no provedor atual.",403);
    const novo=marcaSaida(atual.texto)+texto;
    if(novo.length>4000)return erro("A mensagem com assinatura excede 4.000 caracteres.",400);
    if(atual.texto!==b.anterior)return erro("A mensagem mudou. Reabra o registro.",409);
    if(atual.texto===novo)return Response.json({ok:true});
    if(atual.edicao_token&&(atual.edicao_texto!==novo||Date.now()-Date.parse(atual.edicao_solicitada)<30000))return erro("Uma edição aguarda confirmação. Reabra a conversa em instantes.",409);
    const token=crypto.randomUUID();
    let q=db.from("whatsapp_mensagens").update({edicao_token:token,edicao_solicitada:new Date().toISOString(),edicao_texto:novo}).eq("id",atual.id).eq("conversa_id",id).eq("texto",atual.texto);
    q=atual.edicao_token?q.eq("edicao_token",atual.edicao_token):q.is("edicao_token",null);
    const reserva=await q.select("id").maybeSingle();
    if(reserva.error)return erro("Falha ao reservar a edição.",503);
    if(!reserva.data)return erro("Uma edição já está em andamento.",409);
    const limpar={edicao_token:null,edicao_solicitada:null,edicao_texto:null};
    try{await evolutionEditarTexto(telefone.replace(/^\+/,""),atual.wa_id,novo);}
    catch(e){
      if(e instanceof EvolutionErro&&!e.entregaIncerta){await db.from("whatsapp_mensagens").update(limpar).eq("id",atual.id).eq("edicao_token",token);return erro("O WhatsApp recusou a edição. O texto anterior foi preservado.",422);}
      return erro("O provedor não confirmou a edição. Confira a conversa e tente novamente com o mesmo texto.",503);
    }
    const gravada=await db.from("whatsapp_mensagens").update({...limpar,texto:novo,editada_em:new Date().toISOString()}).eq("id",atual.id).eq("edicao_token",token).eq("texto",atual.texto).select("id").maybeSingle();
    if(gravada.error||!gravada.data)return erro("O provedor aceitou a edição, mas a gravação local precisa de reconciliação.",503);
    const ultima=await db.from("whatsapp_mensagens").select("id").eq("conversa_id",id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
    if(ultima.data?.id===atual.id && conv.data.ultima_mensagem_em){
      await db.from("atendimento_conversas").update({ultimo_texto:texto.slice(0,300)}).eq("id",id).eq("ultima_mensagem_em",conv.data.ultima_mensagem_em).eq("ultimo_texto",atual.texto.replace(marcaSaida(atual.texto),"").slice(0,300));
    }
  }
  await logAudit({user_id:a.userId,acao:b.tipo==="nota"?"atendimento_nota_editada":"atendimento_saida_editada",entidade:b.tipo==="nota"?"atendimento_eventos":"whatsapp_mensagens",entidade_id:b.registro,dados_depois:{conversa_id:id}});
  return Response.json({ok:true});
}
