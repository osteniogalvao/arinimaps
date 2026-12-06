import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { canalDoContato,enviarPeloCanal } from "@/lib/meta-mensagens";

export async function entregarSaidasDeRegras(){
  const db=supabaseAdmin();
  for(let i=0;i<5;i++){
    const {data,error}=await db.rpc("fn_atendimento_reservar_saida_regra");
    const s=data?.[0];
    if(error||!s)break;
    let estado="conferir";
    try{
      const bloqueio=await db.from("atendimento_bloqueados").select("telefone").eq("telefone",s.telefone).maybeSingle();
      if(bloqueio.error)break;
      if(bloqueio.data)estado="cancelada";
      else{
        const canal=canalDoContato(s.telefone);
        const wa=await enviarPeloCanal(s.telefone,s.texto);
        const r=await db.from("whatsapp_mensagens").insert({conversa_id:s.conversa_id,telefone:s.telefone,wa_id:wa||null,direcao:"saida",
          texto:s.texto,canal,status:"sent",automacao_saida_id:s.id});
        estado=r.error?(canal==="site"?"falha":"conferir"):"enviada";
      }
    }catch{estado="conferir";}
    const salvo=await db.from("atendimento_regra_saidas").update({estado}).eq("id",s.id).eq("estado","processando");
    if(salvo.error)break;
  }
}
