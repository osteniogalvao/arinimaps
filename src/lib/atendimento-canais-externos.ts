import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { avisarEntradaExterna, crmAutomatico } from "@/lib/atendimento";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CorpoMuitoGrande, limitarFluxo } from "@/lib/seguranca/corpo-limitado";
import { enviarWebhookHttps } from "@/lib/seguranca/webhook-https";

export type TipoCanalExterno = "email" | "sms" | "api";
type Canal={id:string; tipo:TipoCanalExterno; nome:string; setor:string; remetente:string|null; endpoint_saida:string|null; ativo:boolean};
type Registro=Record<string,unknown>;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const objeto=(v:unknown):Registro=>v&&typeof v==="object"&&!Array.isArray(v)?v as Registro:{};
const texto=(obj:Registro,...nomes:string[])=>{for(const k of nomes)if(typeof obj[k]==="string" && (obj[k] as string).trim())return (obj[k] as string).trim();return ""};
const igual=(a:string,b:string)=>timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());
class ErroCanal extends Error {constructor(mensagem:string,readonly status=400){super(mensagem)}}
export function credencialCanal(id:string) {
  if(!UUID.test(id))return null;
  try {
    const dados=objeto(JSON.parse(process.env["ATENDIMENTO_CANAL_"+id.replaceAll("-","").toUpperCase()] || "{}"));
    const entrada=texto(dados,"entrada"),saida=texto(dados,"saida");
    return entrada.length>=24 && saida ? {entrada,saida} : null;
  } catch{return null}
}
export function enderecoCanal(valor:unknown,tipo:TipoCanalExterno) {
  if(tipo==="email") {
    const bruto=typeof valor==="string"?valor:texto(objeto(valor),"address","email");
    const s=(bruto.match(/<([^<>]+)>/)?.[1]||bruto).trim().toLowerCase();
    return s.length<=254 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(s)?s:"";
  }
  if(typeof valor!=="string"||!valor.trim())return "";
  if(tipo==="api")return valor.length<=320 && !/[\u0000-\u001f\u007f]/.test(valor)?valor.trim():"";
  const s=valor.trim();if(!/^[+0-9(). -]+$/.test(s))return "";
  let n=s.replace(/\D/g,"");
  if(s.startsWith("00"))n=n.slice(2); else if(!s.startsWith("+") && (n.length===10||n.length===11))n="55"+n;
  return /^[1-9]\d{7,14}$/.test(n)?"+"+n:"";
}
function itensEmail(d:Registro) {
  const para=d.to??d.para??d.recipient;
  return (Array.isArray(para)?para:[para]).map(x=>enderecoCanal(x,"email")).filter(Boolean);
}
function autenticado(req:Request,raw:string,segredo:string,tipo:TipoCanalExterno) {
  const cab=req.headers.get("authorization")?.match(/^Bearer +(.+)$/i)?.[1]||req.headers.get("x-arini-secret")||"";
  if(cab && igual(cab,segredo))return true;
  if(tipo!=="email" || !segredo.startsWith("whsec_"))return false;
  const id=req.headers.get("svix-id"),ts=req.headers.get("svix-timestamp")||"",sigs=req.headers.get("svix-signature")||"";
  if(!id||!/^\d+$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300)return false;
  const mac=createHmac("sha256",Buffer.from(segredo.slice(6),"base64")).update(id+"."+ts+"."+raw).digest("base64");
  return sigs.split(" ").some(s=>s.startsWith("v1,")&&igual(s.slice(3),mac));
}
const publico=(v:unknown)=>{if(typeof v!=="string" || v.length>2048)return "";try {const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password?u.href:""}catch{return ""}};
const semHtml=(v:string)=>v.replace(/<style[^>]*>[\s\S]*?<\/style>|<script[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<[^>]{1,512}>/g," ").replace(/[ \t]+/g," ").trim();
function anexos(d:Registro) {
  const arr=Array.isArray(d.attachments)?d.attachments:[];
  return arr.slice(0,20).map(a=>{const x=objeto(a);return [texto(x,"filename","name")||"Anexo",publico(x.url)].filter(Boolean).join(" · ")}).join("\n");
}
export function normalizarEntrada(tipo:TipoCanalExterno,p:Registro,chaveHeader:string|null) {
  const d=tipo==="email"&&p.data?objeto(p.data):p;
  let destino="",nome="",mensagem="",evento="";
  if(tipo==="api") {
    destino=enderecoCanal(p.contatoId??p.contato_id,"api");nome=texto(p,"nome");
    const midia=publico(p.mediaUrl);
    if(p.mediaUrl && !midia)throw new ErroCanal("Link de mídia inválido.");
    mensagem=[texto(p,"texto"),midia?[texto(p,"mediaNome")||"Arquivo",midia].join(" · "):""].filter(Boolean).join("\n");
    evento=texto(p,"externalId","external_id","id");
  } else if(tipo==="sms") {
    destino=enderecoCanal(texto(p,"de","from","From","origem","sender","msisdn","telefone"),tipo);
    mensagem=texto(p,"mensagem","message","Body","text","texto","content");
    evento=texto(p,"id","messageId","message_id","sid","MessageSid");
  } else {
    const from=d.from??d.sender;
    destino=enderecoCanal(from,tipo);nome=typeof from==="string"?from.match(/^([^<>]{1,120})\s*</)?.[1]?.trim()||"":texto(objeto(from),"name");
    const assunto=texto(d,"subject","assunto");
    mensagem=[assunto,texto(d,"text","texto")||semHtml(texto(d,"html")),anexos(d)].filter(Boolean).join("\n");
    evento=texto(d,"email_id","message_id","messageId","id");
    if(!evento) {const h=Array.isArray(d.headers)?d.headers.map(objeto).find(x=>String(x.name).toLowerCase()==="message-id")?.value:objeto(d.headers)["message-id"];if(typeof h==="string")evento=h}
  }
  evento=evento||chaveHeader?.trim()||"";
  if(!destino||!mensagem||!evento||evento.length>500)throw new ErroCanal("Informe remetente ou contato, conteúdo e identificador único da mensagem.");
  if(Buffer.byteLength(mensagem)>262144)throw new ErroCanal("Mensagem muito extensa.",413);
  return {destino,nome:nome.slice(0,120),mensagem,evento};
}
export async function receberCanalExterno(req:Request,tipo:TipoCanalExterno) {
  try{
    if(!req.body)throw new ErroCanal("Corpo vazio.");
    const raw=await new Response(limitarFluxo(req.body,1_048_576)).text();
    let p:Registro;
    try {p=req.headers.get("content-type")?.includes("application/x-www-form-urlencoded") ? Object.fromEntries(new URLSearchParams(raw)) : objeto(JSON.parse(raw))}catch{throw new ErroCanal("Formato inválido.")}
    const dados=p.data?objeto(p.data):p;
    const destinatarios=tipo==="email"?itensEmail(dados):tipo==="sms"?[enderecoCanal(texto(p,"para","to","To","destino"),tipo)].filter(Boolean):[];
    const id=new URL(req.url).searchParams.get("canal");
    if(id ? !UUID.test(id) : !destinatarios.length)throw new ErroCanal("Canal não autorizado.",401);
    const db=supabaseAdmin();let q=db.from("atendimento_canais_externos").select("id,tipo,nome,setor,remetente,endpoint_saida,ativo").eq("tipo",tipo).eq("ativo",true);
    q=id?q.eq("id",id):q.in("remetente",destinatarios);
    const {data,error}=await q.limit(2);
    if(error)throw new ErroCanal("Canal indisponível.",503);
    const canal=data?.length===1?data[0] as Canal:null;
    const cred=canal && credencialCanal(canal.id);
    if(!canal||!cred||!autenticado(req,raw,cred.entrada,tipo))throw new ErroCanal("Canal não autorizado.",401);
    if(destinatarios.length && canal.remetente && !destinatarios.includes(canal.remetente))throw new ErroCanal("Destinatário diferente do canal.",403);
    if(tipo==="email" && p.type && !["email.received","inbound.email"].includes(String(p.type)))return Response.json({ok:true,ignored:true});
    if(tipo==="email" && p.type==="email.received" && UUID.test(texto(dados,"email_id")) && !texto(dados,"text","html")) {
      const detalhe=await fetch("https://api.resend.com/emails/receiving/"+dados.email_id,{headers:{Authorization:"Bearer "+cred.saida},redirect:"error",signal:AbortSignal.timeout(8000),cache:"no-store"});
      if(!detalhe.ok||!detalhe.body)throw new ErroCanal("Não foi possível consultar o conteúdo recebido.",503);
      const info=objeto(await new Response(limitarFluxo(detalhe.body,1_048_576)).json());p={...p,data:{...dados,text:info.text,html:info.html}};
    }
    const msg=normalizarEntrada(tipo,p,req.headers.get("idempotency-key"));
    const {data:resultado,error:falha}=await db.rpc("fn_entrada_canal_externo",{p_canal:canal.id,p_tipo:tipo,p_destino:msg.destino,p_evento:msg.evento,p_nome:msg.nome,p_texto:msg.mensagem,p_momento:null});
    if(falha)throw new ErroCanal("Não foi possível registrar a mensagem.",falha.code==="22023"?409:503);
    if (!resultado?.bloqueado && !resultado?.duplicate && resultado?.conversation_id) {
      await Promise.all([crmAutomatico(resultado.conversation_id), avisarEntradaExterna(resultado.conversation_id, createHash("sha256").update(msg.evento).digest("hex"))]);
    }
    return Response.json({ok:true,...(resultado?.bloqueado?{ignored:true}:resultado)});
  }catch(e){return Response.json({error:e instanceof ErroCanal?e.message:e instanceof CorpoMuitoGrande?"Corpo muito grande.":"Canal indisponível."},{status:e instanceof ErroCanal?e.status:e instanceof CorpoMuitoGrande?413:503})}
}

export async function canalExternoDisponivel(telefone: string) {
  const [tipo, id] = telefone.split(":");
  if (!["api", "email", "sms"].includes(tipo) || !credencialCanal(id || "")) return false;
  const { data, error } = await supabaseAdmin().from("atendimento_canais_externos")
    .select("id,ativo,tipo,endpoint_saida,remetente").eq("id", id).eq("tipo", tipo).eq("ativo", true).maybeSingle();
  return !error && !!data && (tipo === "email" ? !!data.remetente : !!data.endpoint_saida);
}

export async function responderCanalExterno(telefone:string,textoMensagem:string) {
  const db=supabaseAdmin();
  const [{data:contato,error},{data:bloqueado,error:erroBloqueio}]=await Promise.all([
    db.from("atendimento_contatos_externos").select("destino,canal:atendimento_canais_externos(id,tipo,nome,setor,remetente,endpoint_saida,ativo)").eq("telefone",telefone).maybeSingle(),
    db.from("atendimento_bloqueados").select("telefone").eq("telefone",telefone).maybeSingle(),
  ]);
  const c=contato?.canal as unknown as Canal|null;
  const cred=c&&credencialCanal(c.id);
  if(error||erroBloqueio||bloqueado||!c?.ativo||!cred||!telefone.startsWith(c.tipo+":"+c.id+":"))throw new Error("O canal não está disponível para esta resposta.");
  let url="",corpo="";
  const headers:Record<string,string>={"Content-Type":"application/json"};
  if(c.tipo==="email") {
    url="https://api.resend.com/emails";headers.Authorization="Bearer "+cred.saida;
    corpo=JSON.stringify({from:c.remetente,to:[contato!.destino],subject:"Atendimento · "+c.nome,text:textoMensagem,reply_to:c.remetente});
  } else if(c.tipo==="sms") {
    url=c.endpoint_saida||"";headers.Authorization="Bearer "+cred.saida;
    corpo=JSON.stringify({para:contato!.destino,mensagem:textoMensagem,remetente:c.remetente});
  } else {
    url=c.endpoint_saida||"";
    const {data:conversa,error:indisponivel}=await db.from("atendimento_conversas").select("id").eq("telefone",telefone).single();
    if(indisponivel||!conversa)throw new Error("Conversa indisponível.");
    corpo=JSON.stringify({evento:"mensagem_enviada",enviado_em:new Date().toISOString(),dados:{conversation_id:conversa.id,contato_id:contato!.destino,texto:textoMensagem,media:null}});
    headers["X-Arini-Evento"]="mensagem_enviada";headers["X-Arini-Signature"]="sha256="+createHmac("sha256",cred.saida).update(corpo).digest("hex");
  }
  const {status}=await enviarWebhookHttps(url,corpo,headers);
  if(status<200||status>=300)throw new Error("O provedor não aceitou a resposta.");
  return "";
}
