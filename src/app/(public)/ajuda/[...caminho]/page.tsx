import Link from "next/link";
import { notFound } from "next/navigation";
import Moldura from "@/components/shell/Moldura";
import { CabecalhoPagina, Conteudo } from "@/components/ui/Pagina";
import { currentUser } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerEmLotes } from "@/lib/supabase/lotes";

export const dynamic = "force-dynamic";
type Artigo = { id: string; portal: string; portal_slug: string; portal_descricao: string | null; categoria: string | null; categoria_slug: string | null; slug: string; titulo: string; resumo: string | null; conteudo: string };
const URL_SEGURA = /^(https?:\/\/|mailto:|\/(?!\/))/i;

function Trecho({ linha }: {linha:string}) {
  const partes=linha.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^\s)]+\)|`[^`]+`)/g);
  return <>{partes.map((p,i)=>{
    if(p.startsWith("**") && p.endsWith("**"))return <strong key={i}>{p.slice(2,-2)}</strong>;
    if(p.startsWith("`") && p.endsWith("`"))return <code key={i}>{p.slice(1,-1)}</code>;
    const link=p.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
    if(link && URL_SEGURA.test(link[2]))return <a key={i} className="text-verde underline" href={link[2]} rel="noreferrer">{link[1]}</a>;
    return p;
  })}</>;
}
function ArtigoCompleto({ texto }: {texto:string}) {
  return <article className="max-w-3xl space-y-3">{texto.split(/\r?\n/).map((linha,i)=>{
    if(!linha.trim())return null;
    if(/^#{1,6} /.test(linha))return <h2 key={i} className="mt-6 text-xl font-semibold"><Trecho linha={linha.replace(/^#{1,6} /,"")}/></h2>;
    return <p className="leading-relaxed" key={i}><Trecho linha={linha.replace(/^[-*] /,"• ")}/></p>;
  })}</article>;
}
export default async function PortalAjuda({params,searchParams}: PageProps<"/ajuda/[...caminho]">) {
  const {caminho}=await params;
  if(caminho.length>3 || caminho.some(s=>!s || s.length>150))notFound();
  const [portal,categoria,slug]=caminho;
  const db=supabaseAdmin();
  const [user,dados,sp]=await Promise.all([currentUser(),lerEmLotes<Artigo>((de,ate)=>db.rpc("ajuda_portal_artigos_publicados",{p_portal:portal})
    .order("ordem_categoria").order("ordem").order("id").range(de,ate),{maximo:Infinity}),searchParams]);
  if(dados.error) throw new Error("Não foi possível carregar a Central de Ajuda.");
  const primeira=dados.data[0];
  if(!primeira)notFound();
  const base="/ajuda/"+encodeURIComponent(portal);
  const chaveCategoria=(a: Artigo)=>a.categoria_slug||"geral";
  const busca=categoria==="busca" && !slug;
  const termo=typeof sp.q==="string" ? sp.q.trim().slice(0,120) : "";
  const categoriaExiste=!categoria || busca || dados.data.some(a=>chaveCategoria(a)===categoria);
  if(!categoriaExiste)notFound();
  const artigos=dados.data.filter(a=>(!categoria||busca||chaveCategoria(a)===categoria) &&
    (!busca || !termo || [a.titulo,a.resumo,a.conteudo].join(" ").toLocaleLowerCase("pt-BR").includes(termo.toLocaleLowerCase("pt-BR"))));
  const selecionado=slug ? artigos.find(a=>a.slug===slug) : null;
  if(slug && !selecionado)notFound();
  const titulo=selecionado?.titulo ?? (busca?"Buscar artigos":categoria ? artigos[0]?.categoria || "Geral" : primeira.portal);
  const usuario=user ? {nome:user.nome||"Conta",papel:"Usuário",avatar:user.avatarUrl} : null;
  return <Moldura usuario={usuario}><Conteudo>
    <nav className="mb-5 flex flex-wrap gap-3 text-sm text-verde"><Link href="/ajuda">Ajuda</Link><Link href={base}>{primeira.portal}</Link>
      {selecionado && <Link href={base+"/"+encodeURIComponent(chaveCategoria(selecionado))}>{selecionado.categoria||"Geral"}</Link>}
    </nav>
    <CabecalhoPagina eyebrow="Central de Ajuda" titulo={titulo} subtitulo={selecionado?.resumo || (!categoria ? primeira.portal_descricao : undefined) || undefined}/>
    {selecionado ? <ArtigoCompleto texto={selecionado.conteudo}/> : <div className="space-y-5">
      <form action={base+"/busca"} method="get" className="flex flex-wrap gap-2"><input name="q" aria-label="Buscar artigos" placeholder="Buscar artigos" defaultValue={termo} className="rounded-md border border-linha px-3 py-2"/><button className="btn-contorno px-4 py-2">Buscar</button></form>
      {!categoria && <nav className="flex flex-wrap gap-3">{[...new Map(dados.data.map(a=>[chaveCategoria(a),a.categoria||"Geral"])).entries()].map(([s,n])=><Link key={s} href={base+"/"+encodeURIComponent(s)} className="text-verde underline">{n}</Link>)}</nav>}
      <ul className="divide-y divide-linha">{artigos.map(a=><li key={a.id} className="py-3"><Link className="font-semibold text-verde" href={base+"/"+encodeURIComponent(chaveCategoria(a))+"/"+encodeURIComponent(a.slug)}>{a.titulo}</Link>{a.resumo && <p>{a.resumo}</p>}</li>)}</ul>
      {!artigos.length && <p>Nenhum artigo encontrado.</p>}
    </div>}
  </Conteudo></Moldura>;
}
