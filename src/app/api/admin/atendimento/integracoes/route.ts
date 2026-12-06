import {randomBytes,randomUUID} from "node:crypto";
import {conferirOrigem} from "@/lib/seguranca/origem";
import {ator} from "@/lib/authz";
import {cifrar} from "@/lib/seguranca/cripto";
import {destinoWebhook} from "@/lib/seguranca/webhook-https";
import {supabaseAdmin} from "@/lib/supabase/admin";
import {EVENTOS_EXTERNOS,hashTokenBot,testarEntrega} from "@/lib/atendimento-integracoes-externas";
import {logAudit} from "@/lib/audit";
import {limitar,respostaLimite} from "@/lib/seguranca/limite";

const falha=(error:string,status=400)=>Response.json({error},{status});
export async function POST(req:Request){
  if(!conferirOrigem(req).ok)return falha("Origem inválida.",403);
  const a=await ator();
  if(a?.role!=="admin_central"||!a.ehArini)return falha("Só a Diretoria gerencia integrações externas.",403);
  const b=await req.json().catch(()=>null);if(!b)return falha("Pedido inválido.");
  const db=supabaseAdmin();
  const id=typeof b.id==="string"?b.id:randomUUID();
  if(!/^[a-f0-9-]{36}$/i.test(id))return falha("Integração inválida.");
  const ant=await db.from("atendimento_integracoes_externas").select("id,tipo,nome,url,ativa,caixa_id,segredo_cifrado,token_hash").eq("id",id).maybeSingle();
  if(ant.error)return falha("Falha ao carregar a integração.",503);
  const alvo=ant.data;
  if(b.acao==="testar"){
    if(!alvo?.segredo_cifrado)return falha("Gere a chave de assinatura primeiro.");
    const rate=await limitar("teste-integracao:"+a.userId,8,60);if(!rate.permitido)return respostaLimite(rate,"testes");
    let status=0;try{status=(await testarEntrega(alvo,"teste",{teste:true},randomUUID())).status;}catch{return falha("O destino não confirmou o teste HTTPS.",502);}
    await logAudit({user_id:a.userId,acao:"integracao_externa_teste",entidade:"atendimento_integracoes_externas",entidade_id:id,dados_depois:{status}});
    return Response.json({ok:status>=200&&status<300,status,...(status>=200&&status<300?{}:{error:"O destino recusou o teste."})},{status:status>=200&&status<300?200:502});
  }
  if(b.acao==="chaves"){
    if(!alvo)return falha("Integração não encontrada.",404);
    const assinatura=randomBytes(32).toString("base64url"), cifrada=cifrar(assinatura);
    if(!cifrada)return falha("A chave de criptografia do servidor precisa ser configurada.",503);
    const token=alvo.tipo==="bot"?randomBytes(32).toString("base64url"):null;
    const r=await db.from("atendimento_integracoes_externas").update({segredo_cifrado:cifrada,token_hash:token?hashTokenBot(token):null,ativa:false,ligada_em:null}).eq("id",id);
    if(r.error)return falha("Não foi possível renovar as chaves.",503);
    await logAudit({user_id:a.userId,acao:"integracao_externa_chaves",entidade:"atendimento_integracoes_externas",entidade_id:id});
    return Response.json({ok:true,assinatura,token},{headers:{"Cache-Control":"no-store"}});
  }
  if(b.acao!=="salvar")return falha("Ação inválida.");
  const nome=String(b.nome??"").trim().slice(0,90),tipo=alvo?.tipo??b.tipo;
  if(!nome||!["bot","webhook"].includes(tipo))return falha("Informe nome e tipo.");
  let url:string;try{url=destinoWebhook(String(b.url)).href;}catch{return falha("Informe um domínio HTTPS público.");}
  const caixa=b.caixa_id||null;
  if(caixa){const r=await db.from("atendimento_filas").select("id").eq("tipo","caixa").eq("ativo",true).eq("id",caixa).maybeSingle();if(!r.data)return falha("Escolha uma caixa ativa.");}
  const eventos=Array.isArray(b.eventos)?[...new Set(b.eventos.filter((v:unknown)=>typeof v==="string"&&EVENTOS_EXTERNOS.includes(v)))]:[];
  const ativa=b.ativa===true;
  if(ativa && (!alvo?.segredo_cifrado||!caixa||(tipo==="bot"?!alvo.token_hash:!eventos.length)))return falha("Para ativar, selecione caixa e eventos e gere as credenciais.");
  if(ativa && alvo && (url!==alvo.url||caixa!==alvo.caixa_id))return falha("Salve o novo destino desativado e depois confirme a ativação.");
  const campos={nome,tipo,url,caixa_id:caixa,eventos,ativa,...(!ativa?{ligada_em:null}:!alvo?.ativa?{ligada_em:new Date().toISOString()}:{})};
  const r=alvo?await db.from("atendimento_integracoes_externas").update(campos).eq("id",id):await db.from("atendimento_integracoes_externas").insert({id,...campos});
  if(r.error)return falha(r.error.code==="23505"?"A caixa já tem um bot ativo.":"Não foi possível salvar.",409);
  await logAudit({user_id:a.userId,acao:"integracao_externa_salva",entidade:"atendimento_integracoes_externas",entidade_id:id,dados_depois:{tipo,ativa,caixa}});
  return Response.json({ok:true,id});
}
