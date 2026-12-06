import { jsonLimitado } from "@/lib/seguranca/json-limitado";
import { randomBytes, createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { entradaAtendimento } from "@/lib/atendimento";
import { ipDoPedido, limitar } from "@/lib/seguranca/limite";
import { origemWidget, TOKEN_VISITA, TOKEN_WIDGET } from "@/lib/atendimento-widget";
import { montarScript } from "@/lib/atendimento-widget-script";

type Contexto=RouteContext<"/api/widget/[token]/[operacao]">;
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
const negado=()=>Response.json({erro:"Chat indisponível."},{status:404,headers:{"Cache-Control":"no-store","Vary":"Origin"}});
async function atender(req:Request,ctx:Contexto){
  const {token,operacao}=await ctx.params;
  if(!TOKEN_WIDGET.test(token)||!["script","config","session","messages"].includes(operacao))return negado();
  if(operacao==="script" && req.method==="GET"){
    return new Response(montarScript(new URL(req.url).origin,token),{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"public, max-age=300","Access-Control-Allow-Origin":"*","X-Content-Type-Options":"nosniff"}});
  }
  const origem=req.headers.get("origin");
  if(!origem || origemWidget(origem)!==origem)return negado();
  const db=supabaseAdmin();
  const {data:w,error:falha}=await db.from("atendimento_widgets").select("id,titulo,saudacao,cor,posicao,pedir_nome,origens").eq("token",token).eq("ativo",true).maybeSingle();
  if(falha||!w||!w.origens.includes(origem))return negado();
  const headers={"Access-Control-Allow-Origin":origem,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type","Cache-Control":"no-store","Vary":"Origin"};
  const json=(valor:unknown,status=200)=>Response.json(valor,{status,headers});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method==="GET"&&operacao==="config")return json({titulo:w.titulo,saudacao:w.saudacao,cor:w.cor,posicao:w.posicao,preChatAtivo:w.pedir_nome,preChatCampos:w.pedir_nome?[{chave:"nome",rotulo:"Seu nome",tipo:"texto",obrigatorio:true}]:[]});
  if(!["session","messages"].includes(operacao)||!["POST","GET"].includes(req.method))return negado();
  const sessao=req.headers.get("authorization")?.replace(/^Bearer /,"")??"";
  if(sessao&&!TOKEN_VISITA.test(sessao))return json({erro:"Sessão inválida."},400);
  const limite=await limitar("widget:"+w.id+":"+operacao+":"+req.method+":"+ipDoPedido(req),req.method==="GET"?120:30,60);
  if(!limite.permitido)return json({erro:"Muitas solicitações. Tente novamente em instantes."},429);
  const b=req.method==="POST"?await jsonLimitado(req,9000):null;
  if(req.method==="POST"&&(!b||typeof b!=="object"))return json({erro:"Requisição inválida."},400);
  const existente=sessao?await db.from("atendimento_widget_sessoes").select("telefone,nome").eq("hash",sha(sessao)).eq("widget_id",w.id).eq("origem",origem).maybeSingle():null;
  if(existente?.error)return json({erro:"Chat temporariamente indisponível."},503);
  if(operacao==="session"&&req.method==="POST"){
    if(existente?.data)return json({contactToken:sessao});
    const pre=b?.preChat && typeof b.preChat==="object" && "nome" in b.preChat ? b.preChat.nome : null;
    const nome=typeof pre==="string"?pre.trim().slice(0,80):"";
    if(w.pedir_nome&&!nome)return json({erro:"Informe seu nome para iniciar a conversa."},400);
    const novo=randomBytes(32).toString("hex"), hash=sha(novo);
    const {error}=await db.from("atendimento_widget_sessoes").insert({hash,widget_id:w.id,origem,nome:nome||null,telefone:"site:"+sha("widget:"+hash).slice(0,32)});
    return error?json({erro:"Falha ao iniciar a conversa."},503):json({contactToken:novo},201);
  }
  if(operacao!=="messages"||!existente?.data)return json({erro:"Sessão indisponível."},404);
  const {telefone,nome}=existente.data;
  if(req.method==="GET"){
    const {data,error}=await db.from("whatsapp_mensagens").select("id,direcao,texto,created_at").eq("telefone",telefone).eq("canal","site").or("status.is.null,status.neq.apagada").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
    if(error)return json({erro:"Falha ao ler a conversa."},503);
    return json({mensagens:(data??[]).reverse().map(m=>({id:m.id,direcao:m.direcao==="entrada"?"in":"out",conteudo:m.texto,criadaEm:m.created_at}))});
  }
  const texto=typeof b?.texto==="string"?b.texto.trim():"";
  if(!texto||texto.length>2000)return json({erro:"Envie um texto de até 2.000 caracteres."},400);
  const bloqueio=await db.from("atendimento_bloqueados").select("telefone").eq("telefone",telefone).maybeSingle();
  if(bloqueio.error||bloqueio.data)return json({erro:"Envio indisponível."},bloqueio.error?503:403);
  if(!(await limitar("widget:sessao:"+sha(sessao),15,300)).permitido)return json({erro:"Aguarde antes de enviar outra mensagem."},429);
  const {data:m,error}=await db.from("whatsapp_mensagens").insert({telefone,canal:"site",direcao:"entrada",tipo:"text",texto,recebida_em:new Date().toISOString()}).select("id,created_at").single();
  if(error||!m)return json({erro:"Falha ao enviar a mensagem."},503);
  const ok=await entradaAtendimento({telefone,nome:nome||"",texto,mensagemId:m.id,opp:null});
  if(!ok)return json({erro:"A mensagem foi registrada. O atendimento está em atualização."},503);
  return json({mensagem:{id:m.id,direcao:"in",conteudo:texto,criadaEm:m.created_at}},201);
}
export const GET=atender;
export const POST=atender;
export const OPTIONS=atender;
