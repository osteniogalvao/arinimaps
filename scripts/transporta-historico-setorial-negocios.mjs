import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { pathToFileURL } from "node:url";

export function assinaturaHistorico(value) {
  const canonico = (v) => Array.isArray(v) ? v.map(canonico) : v && typeof v==="object"
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonico(v[k])])) : v;
  return createHash("sha256").update(JSON.stringify(canonico(value))).digest("hex");
}

async function rodar() {
  const args = process.argv.slice(2);
  if (args.some(a=>a!=="--aplicar")) throw Error("Use somente --aplicar para autorizar escrita.");
  const aplicar = args.includes("--aplicar");
  const abrir = (variavel) => {
    if (!process.env[variavel]) throw Error("Informe o arquivo de ambiente em "+variavel+".");
    const e=parseEnv(readFileSync(resolve(process.env[variavel]),"utf8"));
    return { url:e.NEXT_PUBLIC_SUPABASE_URL, db:createClient(e.NEXT_PUBLIC_SUPABASE_URL,e.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}}) };
  };
  const velho=abrir("ARINI_NEGOCIOS_ENV"),novo=abrir("ARINI_BRASIL_ENV");
  if(new URL(velho.url).origin===new URL(novo.url).origin)throw Error("Origem e destino devem ser diferentes.");
  const resumido={};
  for(const tabela of ["agenda_events","sector_observations","approvals"]) {
    const ids=new Set(), copias=new Set();
    let existentes=0;
    for(let de=0;;de+=200) {
      const {data,error}=await velho.db.from(tabela).select("*").order("id").range(de,de+199);
      if(error)throw Error("Falha ao consultar origem de "+tabela);
      if(!data.length)break;
      const linhas=data.map(d=>({tabela,origem_id:d.id,dados:d,ocorrido_em:(tabela==="agenda_events"?d.data_hora:null)??d.created_at}));
      const pagina=linhas.map(l=>l.origem_id);
      const ler=async()=>{
        const {data:gravadas,error}=await novo.db.from("crm_historico_negocios").select("origem_id,dados,ocorrido_em").eq("tabela",tabela).in("origem_id",pagina);
        if(error) throw Error("Falha ao conferir destino de "+tabela);
        return new Map(gravadas.map(g=>[g.origem_id,g]));
      };
      let salvas=await ler();existentes+=salvas.size;
      const faltantes=linhas.filter(l=>!salvas.has(l.origem_id));
      if(aplicar&&faltantes.length){
        const {error}=await novo.db.from("crm_historico_negocios").upsert(faltantes,{onConflict:"tabela,origem_id",ignoreDuplicates:true});
        if(error)throw Error("Falha ao importar "+tabela+" ("+error.code+").");
        salvas=await ler();
      }
      for(const l of linhas){
        if(ids.has(l.origem_id))throw Error("Origem duplicada durante a leitura.");
        ids.add(l.origem_id);
        const v=salvas.get(l.origem_id);
        if(v && assinaturaHistorico(l.dados)===assinaturaHistorico(v.dados) && Date.parse(l.ocorrido_em)===Date.parse(v.ocorrido_em))copias.add(l.origem_id);
        else if(aplicar||v)throw Error("Conteúdo divergente na cópia de "+tabela);
      }
      if(data.length<200)break;
    }
    const {count,error}=await novo.db.from("crm_historico_negocios").select("origem_id",{head:true,count:"exact"}).eq("tabela",tabela);
    if(error||count!==copias.size)throw Error("Inventário de destino diverge da conferência individual.");
    resumido[tabela]={origem:ids.size,antes:existentes,verificados:copias.size};
  }
  console.log(JSON.stringify({modo:aplicar?"aplicacao":"conferencia",...resumido}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)rodar().catch(e=>{console.error(e.message);process.exitCode=1});
