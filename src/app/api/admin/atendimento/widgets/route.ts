import { atorAtendimento, papelAtendimento } from "@/lib/atendimento";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { TOKEN_WIDGET, validarWidget } from "@/lib/atendimento-widget";
import { conferirOrigem } from "@/lib/seguranca/origem";

export async function POST(req:Request) {
  const a=await atorAtendimento();
  if(!a?.ehArini||a.somenteLeitura||await papelAtendimento(a)!=="administrador")return Response.json({error:"Acesso restrito aos administradores do Atendimento."},{status:403});
  if(!conferirOrigem(req).ok)return Response.json({error:"Origem não autorizada."},{status:403});
  const b=await req.json().catch(()=>null);
  if(!b||typeof b!=="object")return Response.json({error:"Dados inválidos."},{status:400});
  const config=validarWidget(b);
  if(!config||b.id&&!TOKEN_WIDGET.test(b.id))return Response.json({error:"Confira título, cor, posição e até 12 origens HTTPS exatas."},{status:400});
  const db=supabaseAdmin();
  const op=b.id?db.from("atendimento_widgets").update(config).eq("id",b.id).eq("updated_at",b.versao):db.from("atendimento_widgets").insert({...config,criado_por:a.userId});
  const {data,error}=await op.select("id").maybeSingle();
  if(error)return Response.json({error:"Não foi possível salvar o chat."},{status:503});
  if(!data)return Response.json({error:"Outra pessoa atualizou a configuração. Recarregue a página."},{status:409});
  await logAudit({user_id:a.userId,acao:b.id?"widget_atualizado":"widget_criado",entidade:"atendimento_widgets",entidade_id:data.id});
  return Response.json({ok:true},{status:b.id?200:201});
}
