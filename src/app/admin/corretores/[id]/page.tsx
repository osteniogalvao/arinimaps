import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";

export default async function FichaCorretor({ params }: PageProps<"/admin/corretores/[id]">) {
  const user=await exigirSetor("administrativo","diretoria");
  const {id}=await params;
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))notFound();
  const db=supabaseAdmin();
  const {data:corretor,error}=await db.from("crm_corretores_equipe").select("id,nome,creci,cpf_cnpj,telefone,email,observacoes,usuario_vinculado").eq("id",id).maybeSingle();
  if(error)throw Error("Falha ao ler o cadastro do corretor.");
  if(!corretor)notFound();
  const perfil=corretor.usuario_vinculado?await db.from("profiles").select("nome,ativo").eq("user_id",corretor.usuario_vinculado).maybeSingle():null;
  const leads=corretor.usuario_vinculado?await db.from("oportunidades_oficiais").select("id,codigo,etapa").eq("responsavel_user_id",corretor.usuario_vinculado).order("created_at",{ascending:false}):null;
  if(perfil?.error||leads?.error)throw Error("Falha ao consultar a conta ou as oportunidades vinculadas.");
  return <div className="max-w-4xl space-y-5"><Link href="/admin/registros/corretores-equipe" className="text-sm text-verde underline">Voltar aos corretores</Link>
    <h1 className="text-3xl font-semibold">{corretor.nome}</h1><section className="cartao space-y-1 p-5 text-sm"><h2 className="font-semibold">Dados do corretor</h2>
      {([["CRECI",corretor.creci],["CPF/CNPJ",corretor.cpf_cnpj],["Telefone",corretor.telefone],["E-mail",corretor.email],["Observações",corretor.observacoes]] as const)
        .filter(([,v])=>v).map(([k,v])=><p key={k}>{k}: {v}</p>)}</section>
    <section className="cartao space-y-1 p-5 text-sm"><h2 className="font-semibold">Conta no sistema</h2><p>{perfil?.data?`${perfil.data.nome} · ${perfil.data.ativo?"Ativa":"Inativa"}`:"Sem conta vinculada."}</p></section>
    {corretor.usuario_vinculado&&<section className="cartao space-y-2 p-5 text-sm"><h2 className="font-semibold">Oportunidades atribuídas</h2>
      {!leads?.data?.length&&<p>Nenhuma oportunidade atribuída.</p>}{leads?.data?.map(v=><p key={v.id}>{user.setores.some(s=>s==="comercial"||s==="diretoria")?<Link className="text-verde underline" href={`/admin/oportunidades/${v.id}`}>{v.codigo}</Link>:v.codigo} · {v.etapa}</p>)}</section>}
  </div>;
}
