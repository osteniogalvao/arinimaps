import { ator, temSetor } from "@/lib/authz";
import { daCarteira, soCaptacoesProprias } from "@/lib/crm2/acesso-captacao";
import { supabaseAdmin } from "@/lib/supabase/admin";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const erro = (error: string, status: number) => Response.json({ error }, { status });

export async function GET(req: Request, ctx: RouteContext<"/api/admin/imoveis/[id]/materiais">) {
  const a = await ator();
  if (!a || !temSetor(a, "operacoes", "administrativo", "marketing", "comercial", "captacao", "juridico", "diretoria")) return erro("Sem acesso à captação.", 403);
  const { id } = await ctx.params;
  const material = new URL(req.url).searchParams.get("arquivo");
  if (!uuid.test(id) || !material || !uuid.test(material)) return erro("Arquivo inválido.", 400);
  const db = supabaseAdmin();
  const [imovel, vinculo] = await Promise.all([
    db.from("properties").select("id,created_by,captador_user_id").eq("id", id).maybeSingle(),
    db.from("crm_negocios_imoveis").select("origem_id").eq("property_id", id).maybeSingle(),
  ]);
  if (imovel.error || vinculo.error) return erro("Falha ao consultar o imóvel.", 503);
  if (!imovel.data || !vinculo.data || (soCaptacoesProprias(a.setores) && !daCarteira(a.userId, imovel.data))) return erro("Imóvel indisponível.", 404);
  const { data, error } = await db.from("crm_negocios_materiais").select("storage_path").eq("id", material).eq("origem_imovel", vinculo.data.origem_id).maybeSingle();
  if (error) return erro("Falha ao procurar o arquivo.", 503);
  if (!data?.storage_path?.startsWith("crm/negocios/materiais/" + vinculo.data.origem_id + "/" + material + ".")) return erro("Arquivo indisponível.", 404);
  const {data: assinatura, error: erroAssinatura} = await db.storage.from("docs").createSignedUrl(data.storage_path, 60);
  if (erroAssinatura || !assinatura) return erro("Falha ao abrir o arquivo.", 503);
  return new Response(null, {status:302,headers:{Location:assinatura.signedUrl,"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}
