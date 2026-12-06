// exportar <arquivo> conserva a origem em AES-256-GCM; conferir <arquivo> verifica a cópia.
// aplicar <arquivo> [--instalar-0199] importa só o espelho antigo dentro de uma transação.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";

const NOME = "0199_ponto_historico_arini_negocios.sql";
const SETOR = { admin_central:"diretoria", administrativo:"administrativo", aluguel:"locacao", captacao:"captacao",
  financeiro:"financeiro", juridico:"juridico", marketing:"marketing", recepcao:"recepcao", comercial:"comercial", vendas:"comercial" };
const versao = "PONTO01";

const exigir = (ok, mensagem) => { if (!ok) throw new Error(mensagem); };

export function montarSnapshot(colaboradores, perfis, registros) {
  const porId = new Map(perfis.map(p => [p.id,p]));
  const porColab = new Set(colaboradores.map(c => c.id));
  exigir(porColab.size === colaboradores.length && porId.size === perfis.length, "Identidade antiga duplicada.");
  const pessoas = colaboradores.map(c => ({
    tipo:"colaborador", id_antigo:c.id, nome:c.nome, setor_antigo:c.setor, setor_brasil:SETOR[c.setor] ?? null,
    cargo:c.cargo, perfil_antigo:c.profile_id, ativo_na_origem:c.ativo, jornada_min:c.carga_horaria_min, dias_semana:c.dias_semana,
  }));
  const web = new Set();
  const ids = new Set();
  const marcacoes = registros.map(m => {
    exigir(!ids.has(m.id) && !!m.id && !!m.user_id, "Marcação sem identificação única.");
    ids.add(m.id);
    if (m.colaborador_id) exigir(porColab.has(m.colaborador_id), "Colaborador da marcação não encontrado.");
    else {
      exigir(m.origem === "web" && porId.has(m.user_id), "Marcação sem titular comprovado na origem.");
      web.add(m.user_id);
    }
    return { id_antigo:m.id, titular_tipo:m.colaborador_id ? "colaborador" : "perfil", titular_id:m.colaborador_id ?? m.user_id,
      operador_antigo:m.user_id, tipo:m.tipo, registrado_em:m.registrado_em, origem:m.origem,
      observacoes:m.observacoes, criado_em:m.created_at };
  });
  for (const id of [...web].sort()) {
    const p=porId.get(id);
    pessoas.push({ tipo:"perfil", id_antigo:id, nome:p.nome, setor_antigo:p.sector, setor_brasil:SETOR[p.sector] ?? null, cargo:p.cargo,
      perfil_antigo:id, ativo_na_origem:p.ativo, jornada_min:null, dias_semana:null });
  }
  return { versao, pessoas, marcacoes };
}

export async function consultar(tabela, colunas, ordem = "id") {
  const raiz = new URL(process.env.CRM_ANTIGO_SUPABASE_URL);
  exigir(raiz.protocol === "https:", "A origem deve usar HTTPS.");
  const token = process.env.CRM_ANTIGO_SERVICE_ROLE;
  exigir(!!token, "Falta a credencial de leitura da origem.");
  const url = new URL("/rest/v1/" + tabela, raiz);
  url.searchParams.set("select", colunas);
  url.searchParams.set("order", ordem);
  const linhas = [];
  let total;
  do {
    const res = await fetch(url, { headers:{apikey:token, Authorization:"Bearer "+token, Range:linhas.length+"-"+(linhas.length+249), Prefer:"count=exact"}, signal:AbortSignal.timeout(30000) });
    exigir(res.ok, "Falha ao consultar a origem.");
    const tamanho = res.headers.get("content-range")?.split("/").at(-1);
    exigir(/^\d+$/.test(tamanho ?? "") && (total == null || total===Number(tamanho)), "A quantidade da origem mudou durante a leitura.");
    total=Number(tamanho);
    const pagina=await res.json();
    exigir(Array.isArray(pagina) && (pagina.length || total===0), "A origem retornou uma página incompleta.");
    linhas.push(...pagina);
  } while (linhas.length < total);
  exigir(linhas.length===total, "A quantidade lida diverge da origem.");
  return linhas;
}
export async function capturar() {
  return montarSnapshot(...await Promise.all([
    consultar("colaboradores","id,nome,setor,cargo,profile_id,ativo,carga_horaria_min,dias_semana"),
    consultar("profiles","id,nome,sector,cargo,ativo"),
    consultar("time_entries","id,colaborador_id,user_id,tipo,registrado_em,origem,observacoes,created_at"),
  ]));
}
export function cifrar(dados, senha, formato = versao) {
  const prefixo = Buffer.from(formato);
  exigir(senha?.length >= 16, "A chave da cópia está incompleta.");
  const sal=randomBytes(16), iv=randomBytes(12);
  const c=createCipheriv("aes-256-gcm",scryptSync(senha,sal,32),iv);
  const corpo=Buffer.concat([c.update(JSON.stringify(dados),"utf8"),c.final()]);
  return Buffer.concat([prefixo,sal,iv,c.getAuthTag(),corpo]);
}
export function abrir(blob,senha,formato = versao) {
  const prefixo = Buffer.from(formato);
  exigir(blob.subarray(0,prefixo.length).equals(prefixo) && senha?.length>=16, "Formato ou chave inválidos.");
  const i=prefixo.length;
  const d=createDecipheriv("aes-256-gcm",scryptSync(senha,blob.subarray(i,i+16),32),blob.subarray(i+16,i+28));
  d.setAuthTag(blob.subarray(i+28,i+44));
  const dados=JSON.parse(Buffer.concat([d.update(blob.subarray(i+44)),d.final()]).toString("utf8"));
  exigir(dados.versao===formato && (formato!==versao || (Array.isArray(dados.pessoas) && Array.isArray(dados.marcacoes))),"Cópia incompatível.");
  return dados;
}
export async function gravar(db,dados,instalar=false) {
  await db.query("begin");
  try {
    await db.query("select pg_advisory_xact_lock(hashtextextended('arini-ponto-historico',0))");
    if(instalar) {
      const existe=await db.query("select name from public._migrations where name=$1",[NOME]);
      if(!existe.rowCount) {
        await db.query(readFileSync(new URL("../supabase/migrations/"+NOME,import.meta.url),"utf8"));
        await db.query("insert into public._migrations(name) values ($1)",[NOME]);
      }
    }
    const resultados={};
    for (const [nome,linhas,chave] of [
      ["ponto_antigo_pessoas",dados.pessoas,["tipo","id_antigo"]],
      ["ponto_antigo_marcacoes",dados.marcacoes,["id_antigo"]],
    ]) {
      const registro="public."+nome;
      const origem="jsonb_populate_recordset(null::"+registro+",$1::jsonb)";
      const args=[JSON.stringify(linhas)];
      const inseridos=await db.query("insert into "+registro+" select * from "+origem+" on conflict do nothing",args);
      const confere=await db.query("select count(*) as n from "+origem+" s join "+registro+" d using ("+chave.join(",")+") where to_jsonb(s)=to_jsonb(d)",args);
      exigir(Number(confere.rows[0].n)===linhas.length,"Registro histórico divergente. Nenhuma substituição foi feita.");
      resultados[nome]={origem:linhas.length,inseridos:inseridos.rowCount,conferidos:Number(confere.rows[0].n)};
    }
    await db.query("commit");
    return resultados;
  } catch (e) { await db.query("rollback"); throw e; }
}

async function main() {
  const [op,arquivo,opcao,...extras]=process.argv.slice(2);
  exigir(["exportar","conferir","aplicar"].includes(op) && !!arquivo && !extras.length && (!opcao || (op==="aplicar" && opcao==="--instalar-0199")), "Uso: exportar|conferir|aplicar arquivo [--instalar-0199]");
  const senha=process.env.BACKUP_CHAVE;
  if(op==="exportar") {
    const dados=await capturar();
    const segunda=await capturar();
    exigir(JSON.stringify(dados)===JSON.stringify(segunda),"A origem mudou entre leituras. Repita a captura.");
    const blob=cifrar(dados,senha);
    writeFileSync(arquivo,blob,{mode:0o600,flag:"wx"});
  }
  const dados=abrir(readFileSync(arquivo),senha);
  if(op!=="aplicar") {
    console.log(JSON.stringify({colaboradores:dados.pessoas.filter(p=>p.tipo==="colaborador").length,perfis_web:dados.pessoas.filter(p=>p.tipo==="perfil").length,marcacoes:dados.marcacoes.length}));
    return;
  }
  const host=process.env.BACKUP_PGHOST, ca=process.env.BACKUP_PGSSLROOTCERT;
  exigir(host && process.env.BACKUP_PGUSER && process.env.SUPABASE_DB_PASSWORD, "Destino PostgreSQL incompleto.");
  const db=new pg.Client({host,port:Number(process.env.BACKUP_PGPORT||5432),user:process.env.BACKUP_PGUSER,database:"postgres",password:process.env.SUPABASE_DB_PASSWORD,
    ssl:{rejectUnauthorized:true,...(ca ? {ca:readFileSync(ca,"utf8")} : {})}, connectionTimeoutMillis:15000});
  await db.connect();
  try { console.log(JSON.stringify(await gravar(db,dados,opcao==="--instalar-0199"))); } finally { await db.end(); }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(e=>{
  // Erros PostgreSQL de restrição podem conter dados da linha; só o código sai do processo.
  console.error("Importação do ponto interrompida.", /^[0-9A-Z]{5}$/.test(e?.code||"") ? e.code : "Verifique a origem, a chave, as contagens e o destino.");
  process.exitCode=1;
});
