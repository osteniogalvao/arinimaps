import "server-only";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { canalDoContato,enviarPeloCanal } from "@/lib/meta-mensagens";
import { textoSemEnderecoDoAnexo } from "@/lib/atendimento-anexos-legado";
import { jsonLimitado } from "@/lib/seguranca/json-limitado";
import { decifrar } from "@/lib/seguranca/cripto";
import { enviarMidiaNaConversa } from "@/lib/whatsapp/midia-saida";
import { enviarWebhookHttps, lerArquivoWebhookHttps, destinoWebhook } from "@/lib/seguranca/webhook-https";
import { limitar,ipDoPedido,respostaLimite } from "@/lib/seguranca/limite";

export const EVENTOS_EXTERNOS=["mensagem_criada","conversa_criada","conversa_atualizada","conversa_resolvida","contato_criado"];
const CONVERSA="id,telefone,nome,canal,prioridade,status,etiquetas,fila_caixa_id,responsavel,bot_transferido_em,created_at,atributos_conversa";
const MENSAGEM="id,direcao,tipo,texto,status,created_at";
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const erro=(erro:string,status:number)=>Response.json({erro},{status});
export const hashTokenBot=(v:string)=>createHash("sha256").update(v).digest("hex");

type ConversaExterna={id:string;telefone:string;nome:string|null;canal:string|null;prioridade:string;status:string;etiquetas:string[]|null;fila_caixa_id:string|null;responsavel:string|null;bot_transferido_em:string|null;created_at:string;atributos_conversa:object|null};
type Msg={origem_dispositivo?:boolean;id:string;direcao:string;tipo:string|null;texto:string|null;status:string|null;created_at:string};
function resumo(c:ConversaExterna){
  return {id:c.id,canal:c.canal??canalDoContato(c.telefone),status:c.status,prioridade:c.prioridade,etiquetas:c.etiquetas??[],inbox_id:c.fila_caixa_id,
    bot_status:c.bot_transferido_em||c.responsavel?"transferida":"ativo",criada_em:c.created_at,atributos:c.atributos_conversa??{}};
}
function contato(c:ConversaExterna){return {id:c.id,nome:c.nome,telefone:/^\+?\d+$/.test(c.telefone)?c.telefone:null};}
function mensagem(m:Msg){return {id:m.id,direcao:m.direcao==="entrada"?"in":"out",tipo:m.tipo,status:m.status,
  ...(m.origem_dispositivo?{origem:"dispositivo"}:{}),
  texto:m.status==="deleted"||m.status==="apagada"?null:textoSemEnderecoDoAnexo(m.texto??""),
  criada_em:m.created_at};}
export async function testarEntrega(dest:{id:string;tipo:string;url:string;segredo_cifrado:string|null},evento:string,dados:object,id:string){
  const chave=decifrar(dest.segredo_cifrado);
  if(!chave)throw new Error("Gere uma chave de assinatura para este destino.");
  const corpo=JSON.stringify(dest.tipo==="bot"?{evento,enviado_em:new Date().toISOString(),...dados}:{evento,enviado_em:new Date().toISOString(),dados});
  return enviarWebhookHttps(dest.url,corpo,{"X-Arini-Signature":"sha256="+createHmac("sha256",chave).update(corpo).digest("hex"),
    "X-Arini-Evento":evento,"X-Arini-Entrega":id,...(dest.tipo==="bot"?{"X-Arini-Bot":dest.id}:{})});
}
export async function entregarEventosExternos(){
  const db=supabaseAdmin();
  const fila=await db.rpc("fn_reservar_entregas_caixa");
  if(fila.error)throw new Error("Fila de integrações indisponível.");
  const totais={entregues:0,descartadas:0,repetir:0,falhas:0};
  for(const e of fila.data??[]){
    const [d,c]=await Promise.all([
      db.from("atendimento_integracoes_externas").select("id,tipo,url,segredo_cifrado,ativa,caixa_id,ligada_em,eventos").eq("id",e.destino_id).single(),
      db.from("atendimento_conversas").select(CONVERSA).eq("id",e.conversa_id).maybeSingle(),
    ]);
    let estado="descartada",status=0;
    try{
      if(d.error || c.error)throw new Error("Estado indisponível.");
      const dest=d.data, conv=c.data as ConversaExterna|null;
      if(dest?.ativa && conv && dest.caixa_id===conv.fila_caixa_id && Date.parse(dest.ligada_em)<=Date.parse(e.criado_em)
        && (dest.tipo==="bot" ? !conv.bot_transferido_em&&!conv.responsavel&&conv.status!=="resolvida" : dest.eventos.includes(e.evento))){
        const bloqueio=await db.from("atendimento_bloqueados").select("telefone").eq("telefone",conv.telefone).maybeSingle();
        if(bloqueio.error)throw new Error("Falha ao conferir contato.");
        const m=e.mensagem_id?await db.from("whatsapp_mensagens").select(MENSAGEM).eq("id",e.mensagem_id).eq("conversa_id",conv.id).maybeSingle():null;
        if(m?.error)throw new Error("Falha ao consultar mensagem.");
        if(!bloqueio.data && (!e.mensagem_id||m?.data) && !["apagada","deleted"].includes(m?.data?.status??"")){
          const dados={conversa:resumo(conv),contato:contato(conv),...(m?.data?{mensagem:mensagem(m.data)}:{})};
          status=(await testarEntrega(dest,e.evento,dados,e.id)).status;estado=status>=200&&status<300?"entregue":"falha";
        }
      }
    }catch{estado="falha";}
    if(estado==="falha" && e.tentativas<3 && (status===0||status===429||status>=500))estado="pendente";
    const baixa=await db.from("atendimento_entregas_externas").update({estado,retorno:status||null,reserva:null,
      proxima_em:new Date(Date.now()+60000*Math.pow(2,Math.min(e.tentativas,4))).toISOString()}).eq("id",e.id).eq("reserva",e.reserva).select("id").maybeSingle();
    if(baixa.error)throw new Error("Falha ao registrar a entrega.");
    if(baixa.data)totais[estado==="entregue"?"entregues":estado==="pendente"?"repetir":estado==="descartada"?"descartadas":"falhas"]++;
  }
  return totais;
}
export async function requisicaoBot(req:Request,acao:string,idDaRota?:string){
  const limite=await limitar("bot-externo:"+ipDoPedido(req),180,60);
  if(!limite.permitido)return respostaLimite(limite,"solicitações");
  const header=req.headers.get("authorization")??"";const token=header.match(/^Bearer ([A-Za-z0-9_.-]{24,180})$/i)?.[1];
  if(!token)return erro("Não autorizado.",401);
  const db=supabaseAdmin();const b=await db.from("atendimento_integracoes_externas").select("id,caixa_id").eq("tipo","bot").eq("ativa",true).eq("token_hash",hashTokenBot(token)).maybeSingle();
  if(b.error)return erro("Serviço indisponível.",503);
  if(!b.data)return erro("Não autorizado.",401);
  if(Number(req.headers.get("content-length"))>32000)return erro("Pedido demasiado grande.",413);
  const body=req.method==="GET"?{}:await jsonLimitado(req,32000);
  if(!body)return erro("Corpo inválido.",400);
  const id=idDaRota??body.conversationId;
  if(!uuid(id))return erro("conversationId inválido.",400);
  const conv=await db.from("atendimento_conversas").select(CONVERSA).eq("id",id).eq("fila_caixa_id",b.data.caixa_id).maybeSingle();
  const c=conv.data as ConversaExterna|null;
  if(conv.error)return erro("Serviço indisponível.",503);
  if(!c||c.bot_transferido_em||c.responsavel||c.status==="resolvida")return erro("Conversa indisponível.",404);
  const proibido=await db.from("atendimento_bloqueados").select("telefone").eq("telefone",c.telefone).maybeSingle();
  if(proibido.error||proibido.data)return erro("Conversa indisponível.",404);
  if(acao==="consultar"){
    const ms=await db.from("atendimento_historico_mensagens").select("id,direcao,tipo,texto,status,created_at,origem_dispositivo").eq("conversa_id",c.id).order("created_at",{ascending:false}).limit(40);
    if(ms.error)return erro("Falha ao ler o histórico.",503);
    return Response.json({ok:true,conversa:resumo(c),contato:contato(c),mensagens:ms.data.reverse().map(mensagem)},{headers:{"Cache-Control":"private, no-store"}});
  }
  if(acao==="etiquetas"||acao==="transferir"){
    const tags=(v:unknown)=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==="string").map(x=>String(x).trim().toLowerCase().slice(0,30)).filter(Boolean))].slice(0,12):[];
    const r=await db.rpc("fn_bot_alterar_conversa",{p_bot:b.data.id,p_conversa:id,p_acao:acao,p_adicionar:tags(body.adicionar),p_remover:tags(body.remover),p_motivo:String(body.motivo??"").slice(0,500)});
    if(r.error)return erro("Não foi possível executar essa ação na conversa.",r.error.code==="22023"?400:409);
    return Response.json(r.data);
  }
  const msg=String(body.texto??"").trim();const privada=body.privada===true;
  const urlMedia=typeof body.mediaUrl==="string"?body.mediaUrl.trim():"";
  if((!msg&&!urlMedia)||msg.length>2000)return erro("Informe a mensagem ou o arquivo.",400);
  if(urlMedia){
    if(privada||canalDoContato(c.telefone)!=="whatsapp")return erro("Anexos do bot estão disponíveis no WhatsApp.",400);
    try{destinoWebhook(urlMedia);}catch{return erro("Informe uma origem HTTPS pública para o material.",400);}
  }
  const chave=req.headers.get("Idempotency-Key")??body.externalId??randomUUID();
  if(typeof chave!=="string"||!chave||chave.length>160)return erro("Identificador de chamada inválido.",400);
  const comando=await db.from("atendimento_bot_comandos").insert({bot_id:b.data.id,chave,conversa_id:id,estado:"reservada"});
  if(comando.error){
    if(comando.error.code!=="23505")return erro("Falha ao registrar o comando.",503);
    const antes=await db.from("atendimento_bot_comandos").select("estado,mensagem_id,conversa_id").eq("bot_id",b.data.id).eq("chave",chave).maybeSingle();
    return antes.data?.estado==="concluida"&&antes.data.conversa_id===id?Response.json({ok:true,id:antes.data.mensagem_id,duplicada:true}):erro("O comando já foi recebido. Consulte a conversa antes de repetir.",409);
  }
  try{
    let mid:string;
    if(privada){
      const r=await db.from("atendimento_eventos").insert({conversa_id:id,acao:"nota",texto:msg}).select("id").single();if(r.error)throw r.error;mid=r.data.id;
    }else if(urlMedia){
      const arq=await lerArquivoWebhookHttps(urlMedia);
      const tipo=arq.mime.startsWith("image/")?"image":arq.mime.startsWith("audio/")?"audio":arq.mime.startsWith("video/")?"video":"document";
      const saida=await enviarMidiaNaConversa({conversa:id,telefone:c.telefone,autor:null,dados:arq.dados,mime:arq.mime,tipo,
        nome:String(body.mediaNome??"arquivo").slice(0,100),legenda:msg});
      mid=saida.id;
    }else{
      const wa=await enviarPeloCanal(c.telefone,msg);
      const r=await db.from("whatsapp_mensagens").insert({wa_id:wa||null,telefone:c.telefone,direcao:"saida",texto:msg,
        conversa_id:id,canal:canalDoContato(c.telefone),status:"sent",tipo:"text"}).select("id").single();if(r.error)throw r.error;mid=r.data.id;

    }
    if(!privada){const agora=new Date().toISOString();await db.from("atendimento_conversas").update({ultima_saida_em:agora,ultima_mensagem_em:agora,ultimo_texto:msg.slice(0,300)||"Arquivo"}).eq("id",id);}
    const gravou=await db.from("atendimento_bot_comandos").update({estado:"concluida",mensagem_id:mid}).eq("bot_id",b.data.id).eq("chave",chave);
    if(gravou.error)throw gravou.error;
    return Response.json({ok:true,id:mid,message_id:mid,privada});
  }catch{
    await db.from("atendimento_bot_comandos").update({estado:"conferir"}).eq("bot_id",b.data.id).eq("chave",chave);
    return erro("Falha no envio. Confira a conversa antes de tentar outra mensagem.",502);
  }
}
