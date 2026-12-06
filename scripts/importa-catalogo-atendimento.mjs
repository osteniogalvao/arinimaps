// Cópia dos cadastros de atendimento. As definições das macros são inseridas sem execução.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { abrir, cifrar, consultar } from "./importa-ponto-antigo.mjs";

const VERSAO="CAIXA01";
const MIGRACAO="0202_portal_ajuda_e_catalogo_antigo.sql";
class ErroCatalogo extends Error {}
const exigir=(ok,mensagem)=>{if(!ok)throw new ErroCatalogo(mensagem)};
const hash=d=>createHash("sha256").update(JSON.stringify(d)).digest("hex");

export async function capturarCatalogo() {
  const [portais,categorias,artigos,respostas,etiquetas,macros]=await Promise.all([
    consultar("atendimento_portals","id,slug,nome,descricao,ativo"),
    consultar("atendimento_categories","id,portal_id,slug,nome,descricao,ordem"),
    consultar("atendimento_articles","id,portal_id,category_id,titulo,slug,resumo,conteudo,status,ordem,published_at,created_at,updated_at"),
    consultar("canned_responses","id,atalho,titulo,conteudo,created_at"),
    consultar("atendimento_labels","id,nome,cor,created_at"),
    consultar("atendimento_macros","id,nome,descricao,visibilidade,acoes,created_at"),
  ]);
  return {versao:VERSAO,portais,categorias,artigos,respostas,etiquetas,macros};
}
export function passosAntigos(acoes,etiquetas) {
  exigir(Array.isArray(acoes) && acoes.length>=1 && acoes.length<=10,"Quantidade de passos incompatível.");
  return acoes.map(a=>{
    if(a.tipo==="enviar_mensagem" || a.tipo==="adicionar_nota") {
      exigir(typeof a.valor==="string" && a.valor.trim() && a.valor.length<=4000,"Texto de macro incompatível.");
      return {tipo:a.tipo==="enviar_mensagem"?"mensagem":"nota",texto:a.valor};
    }
    if(a.tipo==="adicionar_etiqueta") {
      const livre=typeof a.valor==="string" ? a.valor.trim().toLowerCase().replace(/^#/,"").replace(/\s+/g,"-") : "";
      const nome=etiquetas.get(a.valor) ?? etiquetas.get(livre) ?? livre;
      // Na origem, adicionar_etiqueta também aceita um texto avulso fora do catálogo.
      exigir(/^[a-z0-9à-ú_-]{1,30}$/.test(nome),"Etiqueta da macro sem correspondência.");
      return {tipo:"etiqueta",texto:nome};
    }
    if(a.tipo==="mudar_status" && ["resolvida","pendente"].includes(a.valor))return {tipo:a.valor==="resolvida"?"resolver":"pendente"};
    throw new ErroCatalogo("Passo sem correspondência segura na Central.");
  });
}
export async function gravarCatalogo(db,dados,instalar=false) {
  const q=(sql,params)=>db.query(sql,params);
  const uma=async(sql,params)=>(await q(sql,params)).rows[0];
  const quantidades={};
  const ausentes={};
  const portais=new Map(dados.portais.map(p=>[p.id,p]));
  const etiquetas=new Map();
  async function importar(tipo,linha,gravar,existe) {
    const anterior=await uma("select chave_nativa,sha256_origem from public.atendimento_catalogo_antigo where tipo=$1 and id_antigo=$2",[tipo,linha.id]);
    quantidades[tipo]=(quantidades[tipo]??0)+1;
    const soma=hash(linha);
    if(anterior) {
      exigir(anterior.sha256_origem===soma && await existe(anterior.chave_nativa),"Objeto anterior mudou ou o destino foi removido.");
      return anterior.chave_nativa;
    }
    const chave=await gravar();
    await q("insert into public.atendimento_catalogo_antigo(tipo,id_antigo,chave_nativa,sha256_origem) values ($1,$2,$3,$4)",[tipo,linha.id,chave,soma]);
    ausentes[tipo]=(ausentes[tipo]??0)+1;
    return chave;
  }
  await q("begin");
  try {
    await q("select pg_advisory_xact_lock(hashtextextended('arini-caixa-historica',0))");
    if(instalar && !(await uma("select name from public._migrations where name=$1",[MIGRACAO]))) {
      await q(readFileSync(new URL("../supabase/migrations/"+MIGRACAO,import.meta.url),"utf8"));
      await q("insert into public._migrations(name) values($1)",[MIGRACAO]);
    }
    for(const [tabela,linhas] of [["ajuda_portais_antigos",dados.portais],["ajuda_categorias_antigas",dados.categorias]]) {
      const nome="public."+tabela, origem="jsonb_populate_recordset(null::"+nome+",$1::jsonb)";
      const args=[JSON.stringify(linhas)];
      await q("insert into "+nome+" select * from "+origem+" on conflict (id) do nothing",args);
      const n=await uma("select count(*)::integer n from "+origem+" s join "+nome+" d using(id) where to_jsonb(s)=to_jsonb(d)",args);
      exigir(n.n===linhas.length,"Metadados do portal divergentes.");
    }
    for(const a of dados.artigos) await importar("artigo",a,async()=>{
      const portal=portais.get(a.portal_id);
      exigir(portal,"Portal do artigo inexistente.");
      const estado=a.status==="publicado" && !portal.ativo?"rascunho":a.status;
      const slug=(await uma("select id from public.kb_artigos where slug=$1",[a.slug])) ? "negocios-"+a.id : a.slug;
      await q("insert into public.kb_artigos(id,slug,titulo,conteudo,fonte,data_referencia,status,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [a.id,slug,a.titulo,a.conteudo??"","Central de Ajuda · "+portal.nome,(a.published_at??a.updated_at).slice(0,10),estado,a.created_at,a.updated_at]);
      await q("insert into public.ajuda_artigos_antigos(id,portal_id,categoria_id,slug,resumo,ordem) values($1,$2,$3,$4,$5,$6)",[a.id,a.portal_id,a.category_id,a.slug,a.resumo,a.ordem]);
      return a.id;
    },key=>uma("select from public.ajuda_artigos_antigos join public.kb_artigos using(id) where id=$1",[key]));
    for(const r of dados.respostas) await importar("resposta",r,async()=>{
      let atalho=r.atalho.replace(/^\//,"").toLowerCase();
      exigir(/^[a-z0-9_-]{2,30}$/.test(atalho),"Atalho antigo incompatível.");
      const tomada=await uma("select id,titulo,texto,setor from public.atendimento_respostas where atalho=$1",[atalho]);
      if(tomada && tomada.titulo===r.titulo && tomada.texto===r.conteudo && !tomada.setor) return tomada.id;
      if(tomada) atalho="negocios-"+atalho.slice(0,22);
      await q("insert into public.atendimento_respostas(id,atalho,titulo,texto,created_at) values($1,$2,$3,$4,$5)",[r.id,atalho,r.titulo,r.conteudo,r.created_at]);
      return r.id;
    },key=>uma("select from public.atendimento_respostas where id=$1",[key]));
    for(const e of dados.etiquetas) {
      const chave=await importar("etiqueta",e,async()=>{
        let nome=e.nome.trim().toLowerCase();
        exigir(/^[a-z0-9à-ú_-]{1,30}$/.test(nome),"Nome de etiqueta incompatível.");
        const tomada=await uma("select cor from public.atendimento_etiquetas where nome=$1",[nome]);
        if(tomada && tomada.cor.toLowerCase()===e.cor.toLowerCase()) return nome;
        if(tomada) nome="negocios-"+nome.slice(0,22);
        await q("insert into public.atendimento_etiquetas(nome,cor,created_at) values ($1,$2,$3)",[nome,e.cor,e.created_at]);
        return nome;
      },key=>uma("select from public.atendimento_etiquetas where nome=$1",[key]));
      etiquetas.set(e.id,chave);etiquetas.set(e.nome,chave);
    }
    for(const m of dados.macros) await importar("macro",m,async()=>{
      exigir(m.visibilidade==="global","Macro pessoal exige vínculo de identidade verificado.");
      const passos=passosAntigos(m.acoes,etiquetas);
      await q("insert into public.atendimento_macros(id,nome,passos,publica,ativo,created_at,descricao) values($1,$2,$3,true,true,$4,$5)",[m.id,m.nome,JSON.stringify(passos),m.created_at,m.descricao]);
      return m.id;
    },key=>uma("select from public.atendimento_macros where id=$1",[key]));
    await q("commit");
    return {conferidos:quantidades,inseridosOuConciliados:ausentes};
  } catch(e) {await q("rollback");throw e;}
}
export async function executarImportacao(versao,capturar,gravar) {
  const [modo,arquivo,...rest]=process.argv.slice(2);
  exigir(["exportar","conferir","aplicar"].includes(modo) && arquivo && rest.length===0,"Uso: exportar|conferir|aplicar arquivo");
  const env=process.env;
  if(modo==="exportar") {
    const dados=await capturar();
    exigir(hash(dados)===hash(await capturar()),"A origem mudou entre leituras.");
    writeFileSync(arquivo,cifrar(dados,env.BACKUP_CHAVE,versao),{mode:0o600,flag:"wx"});
  }
  const snapshot=abrir(readFileSync(arquivo),env.BACKUP_CHAVE,versao);
  if(modo!=="aplicar") {console.log(JSON.stringify(Object.fromEntries(Object.entries(snapshot).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length]))));return}
  exigir(env.BACKUP_PGHOST && env.BACKUP_PGUSER && env.SUPABASE_DB_PASSWORD,"Destino PostgreSQL incompleto.");
  const db=new pg.Client({host:env.BACKUP_PGHOST,port:Number(env.BACKUP_PGPORT||5432),user:env.BACKUP_PGUSER,password:env.SUPABASE_DB_PASSWORD,database:"postgres",ssl:{rejectUnauthorized:true,...(env.BACKUP_PGSSLROOTCERT?{ca:readFileSync(env.BACKUP_PGSSLROOTCERT,"utf8")}:{})}});
  await db.connect();try{console.log(JSON.stringify(await gravar(db,snapshot,true)))}finally{await db.end()}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) executarImportacao(VERSAO,capturarCatalogo,gravarCatalogo).catch(e=>{console.error("Importação do catálogo interrompida.",/^[0-9A-Z]{5}$/.test(e?.code||"")?e.code:e instanceof ErroCatalogo?e.message:"Confira dados, chave e destino.");process.exitCode=1});
