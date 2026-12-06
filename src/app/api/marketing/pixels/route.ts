import { tagsMarketingAtivas } from "@/lib/tags-marketing-servidor";
import { paginaPublicaParaTags, tagValeEm } from "@/lib/tags-marketing";
import { urlDoSite } from "@/lib/compartilhar";

const headers={
  "Content-Type":"text/html; charset=utf-8",
  "Cache-Control":"private, no-store",
  "Content-Security-Policy":"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' https:; connect-src https:; img-src https: data:; style-src 'unsafe-inline' https:; form-action 'none'; frame-ancestors 'self'; base-uri 'none'; object-src 'none'",
  "Permissions-Policy":"camera=(), microphone=(), geolocation=(), payment=()",
  "Referrer-Policy":"no-referrer", "X-Content-Type-Options":"nosniff",
};

/** O sandbox também vale no acesso direto ao URL deste documento de medição. */
export async function GET(request:Request) {
  const pagina=new URL(request.url).searchParams.get("pagina");
  if(!pagina || !paginaPublicaParaTags(pagina))return new Response(null,{status:404,headers});
  const cookies=request.headers.get("cookie")??"";
  if (/(?:^|;\s*)sb-[\w-]+-auth-token(?:\.\d+)?=/.test(cookies))return new Response(null,{status:204,headers});
  const destino=request.headers.get("sec-fetch-dest");
  if(destino && destino!=="iframe")return new Response(null,{status:204,headers});
  const tags=(await tagsMarketingAtivas()).filter(t=>tagValeEm(t,pagina));
  if(!tags.length)return new Response(null,{status:204,headers});
  const inserir=(posicao:string)=>tags.filter(t=>t.posicao===posicao).map(t=>t.codigo).join("\n");
  const evento=JSON.stringify({event:"page_view",page_path:pagina,page_location:new URL(pagina,urlDoSite()).href}).replaceAll("<","\\u003c");
  return new Response('<!doctype html><html><head><meta charset="utf-8"><script>window.dataLayer=['+evento+']</script>'+inserir("head")+'</head><body>'+inserir("body_inicio")+inserir("body_fim")+'</body></html>',{headers});
}
