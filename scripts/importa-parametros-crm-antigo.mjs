import {pathToFileURL} from "node:url";
import {readFileSync} from "node:fs";
import {consultar} from "./importa-ponto-antigo.mjs";
import {executarImportacao} from "./importa-catalogo-atendimento.mjs";
const VERSAO="PARAM01";
const MIGRACAO="0207_categorias_despesa_sequencias_antigas.sql";
export async function capturarParametros() {
  const [categorias,sequencias]=await Promise.all([consultar("expense_categories","id,nome,ativo"),consultar("property_code_sequences","type,category,prefix,next_seq","type,category")]);
  return {versao:VERSAO,categorias,sequencias:sequencias.map(s=>({tipo:s.type,categoria:s.category,prefixo:s.prefix,proximo_numero:s.next_seq}))};
}
export async function gravarParametros(db,snapshot,instalar=false) {
  await db.query("begin");
  try {
    await db.query("select pg_advisory_xact_lock(hashtextextended('arini-parametros-antigos',0))");
    if(instalar && !(await db.query("select name from public._migrations where name=$1",[MIGRACAO])).rowCount) {
      await db.query(readFileSync(new URL("../supabase/migrations/"+MIGRACAO,import.meta.url),"utf8"));
      await db.query("insert into public._migrations(name) values($1)",[MIGRACAO]);
    }
    const resultados={};
    for(const [nome,linhas,chave] of [["despesa_categorias",snapshot.categorias,"id"],["imovel_sequencias_antigas",snapshot.sequencias,"tipo,categoria"]]) {
      const tabela="public."+nome,origem="jsonb_populate_recordset(null::"+tabela+",$1::jsonb)",args=[JSON.stringify(linhas)];
      const carga=await db.query("insert into "+tabela+" select * from "+origem+" on conflict ("+chave+") do nothing",args);
      const lidas=await db.query("select count(*)::int n from "+origem+" s join "+tabela+" d using("+chave+") where to_jsonb(s)=to_jsonb(d)",args);
      if(lidas.rows[0].n!==linhas.length) throw new Error("A classificação da origem diverge do destino.");
      resultados[nome]={conferidos:linhas.length,inseridos:carga.rowCount};
    }
    const antes=await db.query("select count(*)::int n from public.lancamentos_contabeis");
    const ligadas=await db.query(`update public.despesas d set categoria_id=c.id
      from public.crm_antigo_registros r join public.despesa_categorias c on c.id::text=r.dados->>'categoria_id' and c.ativo
      where r.tabela='expenses' and r.despesa_id=d.id and d.categoria_id is null`);
    const depois=await db.query("select count(*)::int n from public.lancamentos_contabeis");
    if(antes.rows[0].n!==depois.rows[0].n) throw new Error("A classificação alteraria os lançamentos.");
    await db.query("commit");return {...resultados,despesas_classificadas:ligadas.rowCount};
  } catch(e){await db.query("rollback");throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  executarImportacao(VERSAO,capturarParametros,gravarParametros).catch(e=>{console.error("Importação dos parâmetros interrompida.",/^[0-9A-Z]{5}$/.test(e?.code||"")?e.code:"Confira dados, chave e destino.");process.exitCode=1});
