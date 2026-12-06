import { NextResponse } from "next/server";
import { ator, temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function POST(req: Request, ctx: RouteContext<"/api/admin/crm-comercial/importados/[id]">) {
  const a = await ator();
  if (!a || !temSetor(a, "comercial", "recepcao", "administrativo") || a.somenteLeitura) return NextResponse.json({error:"Acesso de edição de leads necessário."},{status:403});
  const { id } = await ctx.params;
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) return NextResponse.json({error:"Identificador inválido."},{status:400});
  const corpo = await req.json().catch(() => null);
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return NextResponse.json({error:"Dados inválidos."},{status:400});
  if (corpo.codigo_imovel !== undefined && (typeof corpo.codigo_imovel !== "string" || !corpo.codigo_imovel.trim() || corpo.codigo_imovel.length > 40)) {
    return NextResponse.json({error:"Informe o código do imóvel."},{status:400});
  }
  const {data,error} = await supabaseAdmin().rpc("fn_trabalhar_lead_importado",{
    p_lead:id,p_autor:a.userId,p_codigo_imovel:corpo.codigo_imovel?.trim() ?? null,p_vincular:corpo.vincular === true,
  });
  if (error) return NextResponse.json({error:error.code === "P0001" ? error.message : "Não foi possível trabalhar o lead importado."},{status:error.code === "P0001" ? 409 : 500});
  return NextResponse.json(data);
}
