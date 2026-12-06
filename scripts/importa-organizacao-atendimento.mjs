// Executa somente sob demanda: node --env-file=.env.local scripts/importa-organizacao-atendimento.mjs <pasta-das-12-partes> [--aplicar]
// CRM_ANTIGO_SUPABASE_URL e CRM_ANTIGO_SERVICE_ROLE dão leitura na origem. A conexão pg é a da Central.
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

const exigir=(condicao,erro)=>{if(!condicao)throw Error(erro);};
async function ler(tabela,campos,ordem="id",filtro={}) {
  const url=new URL("/rest/v1/"+tabela,process.env.CRM_ANTIGO_SUPABASE_URL);
  exigir(url.protocol==="https:","A origem precisa usar HTTPS.");
  const token=process.env.CRM_ANTIGO_SERVICE_ROLE;exigir(!!token,"Credencial da origem ausente.");
  const itens=[];let total;
  do {
    url.search=new URLSearchParams({select:campos,order:ordem,limit:"500",offset:String(itens.length),...filtro});
    const r=await fetch(url,{headers:{apikey:token,Authorization:"Bearer "+token,Prefer:"count=exact"},signal:AbortSignal.timeout(30000)});
    exigir(r.ok,"Falha ao consultar "+tabela+".");
    const n=r.headers.get("content-range")?.split("/").at(-1);
    exigir(/^\d+$/.test(n??"")&&(total===undefined||total===Number(n)),"Contagem inconsistente na origem.");
    total=Number(n);const dados=await r.json();
    exigir(Array.isArray(dados)&&(dados.length||itens.length===total),"Resposta incompleta.");
    itens.push(...dados);
  }while(itens.length<total);
  exigir(itens.length===total,"Total divergente.");
  return itens;
}
export async function capturarOrganizacao(pasta) {
  const [equipes,caixas,memEquipes,memCaixas,politicas,horarios,atributos,conversas,leads,campanhas]=await Promise.all([
    ler("atendimento_teams","id,nome,descricao"),
    ler("atendimento_inboxes","id,nome,canal,ativo,sla_policy_id,fuso,csat_ativo,pre_chat_ativo,pre_chat_campos,horario_comercial_ativo,saudacao_ativa,saudacao_texto,mensagem_ausencia,auto_atribuicao,auto_atribuicao_limite,permite_responder_apos_resolver,bloquear_conversa_encerrada,widget_cor"),
    ler("atendimento_team_members","team_id,profile_id","team_id,profile_id"),ler("atendimento_inbox_members","inbox_id,profile_id","inbox_id,profile_id"),
    ler("atendimento_sla_policies","id,nome,descricao,primeira_resposta_min,proxima_resposta_min,resolucao_min,apenas_horario_comercial"),
    ler("atendimento_business_hours","id,inbox_id,dia_semana,aberto,abre,fecha"),
    ler("atendimento_custom_attributes","id,chave,nome,descricao,tipo,opcoes,aplica_a"),
    ler("conversations","id,team_id,inbox_id,lead_id,custom_attributes"),ler("leads","id,custom_attributes"),
    ler("atendimento_campaigns","id,nome,tipo,status,inbox_id,mensagem,publico,created_at,agendado_para,enviados,falhas","id",{status:"eq.rascunho",tipo:"eq.disparo"}),
  ]);
  const membros=[...memEquipes.map(m=>({fila_id:m.team_id,perfil_antigo:m.profile_id})),...memCaixas.map(m=>({fila_id:m.inbox_id,perfil_antigo:m.profile_id}))];
  const ids=[...new Set(membros.map(m=>m.perfil_antigo))];
  const perfis=ids.length?await ler("profiles","id,email,ativo","id",{id:"in.("+ids.join(",")+")"}):[];
  const contatos=new Map(leads.map(l=>[l.id,l.custom_attributes||{}]));
  const fones=new Map();
  for(const f of readdirSync(pasta).filter(n=>/^IMPORTAR-CRM-ANTIGO-parte-\d+-de-\d+\.sql$/i.test(n))){
    const sql=readFileSync(join(pasta,f),"utf8");
    const insert=/insert into public\.atendimento_conversas\s*\([^\n]+?\) values \('([a-f0-9-]{36})', '((?:[^']|'')*)',/gi;
    for(const m of sql.matchAll(insert))fones.set(m[1],m[2].replaceAll("''","'"));
  }
  exigir(fones.size>0,"O pacote precisa conter o mapa de telefones da importação.");
  const filas=[
    ...equipes.map(e=>({...e,tipo:"equipe",canal:null,ativo:true,politica_id:null,fuso:"America/Sao_Paulo",horarios:[],configuracao_origem:{}})),
    ...caixas.map(({id,nome,canal,ativo,sla_policy_id,fuso,...opcoes})=>({id,nome,tipo:"caixa",descricao:null,canal,ativo,politica_id:sla_policy_id,fuso,
      horarios:horarios.filter(h=>h.inbox_id===id).map(({dia_semana,aberto,abre,fecha})=>({dia_semana,aberto,abre,fecha})),configuracao_origem:opcoes})),
  ];
  return {politicas,filas,atributos,membros,perfis,campanhas,conversas:conversas.map(c=>({id_antigo:c.id,lead_antigo_id:c.lead_id,telefone:fones.get(c.id)??null,
    equipe_id:c.team_id,caixa_id:c.inbox_id,atributos_conversa:c.custom_attributes||{},atributos_contato:contatos.get(c.lead_id)||{}}))};
}

export async function gravarOrganizacao(db,dados,aplicar=false) {
  await db.query("begin");
  try {
    await db.query("select pg_advisory_xact_lock(hashtext('importar_organizacao_atendimento'))");
    const result={};
    async function inserir(tabela,linhas) {
      const colunas={
        atendimento_politicas_sla:"id,nome,descricao,primeira_resposta_min,proxima_resposta_min,resolucao_min,apenas_horario_comercial",
        atendimento_filas:"id,tipo,nome,descricao,canal,ativo,politica_id,fuso,horarios,configuracao_origem",
        atendimento_atributos:"id,chave,nome,descricao,tipo,aplica_a,opcoes",
        atendimento_filas_membros_origem:"fila_id,perfil_antigo",atendimento_filas_membros:"fila_id,user_id",
        atendimento_conversas_origem:"id_antigo,conversa_id,equipe_id,caixa_id,atributos_conversa,atributos_contato",
        atendimento_campanhas:"id,nome,tipo,mensagem,publico,status,created_at",
      }[tabela];
      exigir(colunas,"Tabela fora da importação.");
      const t="public."+tabela;
      const r=await db.query(`insert into ${t} (${colunas}) select ${colunas} from jsonb_populate_recordset(null::${t},$1) on conflict do nothing`,[JSON.stringify(linhas)]);
      result[tabela]=r.rowCount;
    }
    await inserir("atendimento_politicas_sla",dados.politicas);await inserir("atendimento_filas",dados.filas);await inserir("atendimento_atributos",dados.atributos);
    await inserir("atendimento_filas_membros_origem",dados.membros);
    const pessoas=await db.query(`select distinct p.user_id,src.id from jsonb_to_recordset($1) as src(id uuid,email text,ativo boolean)
      join auth.users u on lower(trim(u.email))=lower(trim(src.email)) join public.profiles p on p.user_id=u.id
      where src.ativo and p.ativo and p.role in ('analista_arini','admin_central')`,[JSON.stringify(dados.perfis)]);
    const ids=new Map(pessoas.rows.map(p=>[p.id,p.user_id]));
    exigir(ids.size===pessoas.rowCount,"Correspondência de membros ambígua.");
    // Uma repetição da importação não reativa membros removidos num ajuste local.
    const jaFeito=await db.query("select id_antigo from public.atendimento_conversas_origem");
    const anteriores=new Set(jaFeito.rows.map(r=>r.id_antigo));
    const membros=dados.membros.filter(m=>ids.has(m.perfil_antigo)).map(m=>({fila_id:m.fila_id,user_id:ids.get(m.perfil_antigo)}));
    if(anteriores.size===0)await inserir("atendimento_filas_membros",membros);
    result.vinculos_sem_identidade=dados.membros.filter(m=>!ids.has(m.perfil_antigo)).length;
    const mapeados=await db.query(`select s.id_antigo,c.id conversa_id,s.equipe_id,s.caixa_id,s.atributos_conversa,s.atributos_contato
      from jsonb_to_recordset($1) as s(id_antigo uuid,telefone text,equipe_id uuid,caixa_id uuid,atributos_conversa jsonb,atributos_contato jsonb)
      join public.atendimento_conversas c on c.id=s.id_antigo or c.telefone=s.telefone`,[JSON.stringify(dados.conversas)]);
    exigir(mapeados.rowCount===dados.conversas.length&&new Set(mapeados.rows.map(x=>x.id_antigo)).size===dados.conversas.length,"Há uma conversa sem destino inequívoco.");
    await inserir("atendimento_conversas_origem",mapeados.rows);
    const novas=mapeados.rows.filter(r=>!anteriores.has(r.id_antigo)).map(r=>r.conversa_id);
    const atualizadas=await db.query(`with candidatas as (
      select distinct conversa_id,equipe_id,caixa_id,atributos_conversa,atributos_contato from atendimento_conversas_origem where conversa_id=any($1::uuid[])
    ), unicas as (select conversa_id from candidatas group by conversa_id having count(*)=1)
    update public.atendimento_conversas c set fila_equipe_id=o.equipe_id,fila_caixa_id=o.caixa_id,
      atributos_conversa=o.atributos_conversa,atributos_contato=o.atributos_contato
    from candidatas o join unicas using(conversa_id) where c.id=o.conversa_id and c.status='resolvida' and c.responsavel is null
      and c.setor is null and 'crm-antigo'=any(c.etiquetas) and c.fila_equipe_id is null and c.fila_caixa_id is null
      and c.atributos_conversa='{}' and c.atributos_contato='{}'`,[novas]);
    result.conversas_historicas_associadas=atualizadas.rowCount;
    if(dados.campanhas && (await db.query("select to_regclass('public.atendimento_segmentos') pronta")).rows[0].pronta){
      const vinculos=await db.query(`update atendimento_conversas_origem h set lead_antigo_id=s.lead_antigo_id
        from jsonb_to_recordset($1) s(id_antigo uuid,lead_antigo_id uuid),crm_antigo_registros r
        where h.id_antigo=s.id_antigo and h.lead_antigo_id is null and r.tabela='leads' and r.id_antigo=s.lead_antigo_id`,[JSON.stringify(dados.conversas)]);
      result.vinculos_lead=vinculos.rowCount;
      const rascunhos=dados.campanhas.map(c=>{
        exigir(c.tipo==="disparo" && c.status==="rascunho" && !c.agendado_para && !c.enviados && !c.falhas && c.publico?.modo==="disparo",
          "O lote de campanha precisa conter somente rascunhos sem atividade.");
        return {id:c.id,nome:c.nome,tipo:"disparo",status:"rascunho",mensagem:c.mensagem,created_at:c.created_at,
          publico:{dias:0,setores:[],perfis:[],etiquetas:[],sem_etiquetas:[],caixa_id:c.inbox_id,etapas:c.publico.etapas||[],origens:c.publico.origens||[],somente_abertas:c.publico.somenteConversaAberta===true}};
      });
      await inserir("atendimento_campanhas",rascunhos);
    }
    await db.query(aplicar?"commit":"rollback");
    return result;
  } catch(e) {await db.query("rollback");throw e;}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [pasta,modo,...extras]=process.argv.slice(2);
  exigir(pasta&&(!modo||modo==="--aplicar")&&!extras.length,"Informe a pasta do pacote e opcionalmente --aplicar.");
  const cfg=process.env;
  const origem=new URL(cfg.CRM_ANTIGO_SUPABASE_URL),ref=cfg.SUPABASE_PROJECT_REF;
  exigir(ref&&origem.hostname!==ref+".supabase.co","Defina uma origem e um destino distintos.");
  const dados=await capturarOrganizacao(pasta);
  let db;
  for(const host of [`db.${ref}.supabase.co`,"aws-0-sa-east-1.pooler.supabase.com","aws-1-sa-east-1.pooler.supabase.com"]){
    const c=new pg.Client({host,port:5432,user:host.startsWith("db.")?"postgres":"postgres."+ref,password:cfg.SUPABASE_DB_PASSWORD,
      database:"postgres",ssl:{rejectUnauthorized:false},connectionTimeoutMillis:5000});
    try{await c.connect();db=c;break;}catch{await c.end().catch(()=>{});}
  }
  exigir(db,"Banco de destino indisponível.");
  try{console.log(JSON.stringify({aplicado:modo==="--aplicar",...await gravarOrganizacao(db,dados,modo==="--aplicar")}));}
  catch(e){console.error("Falha na importação da organização.",e.code||"conferência");process.exitCode=1;}
  finally{await db.end();}
}
