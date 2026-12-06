// CRM comercial (migration 0147): rodízio com carteira, fila vazia, regras por
// corretor, lead cadastrado na Central e prazo só no expediente. Roda contra um
// Postgres local descartável (o mesmo ARINI_TESTE_CARTEIRA_DB dos outros testes).
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import ts from "typescript";
import { compileFunction } from "node:vm";
import * as jsx from "react/jsx-runtime";

const endereco = process.env.ARINI_TESTE_CARTEIRA_DB;
const local = endereco && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(endereco).hostname);

test("rodízio, carteira e lead manual do CRM comercial", { skip: !local }, async () => {
  const admin = new pg.Client({ connectionString: endereco });
  await admin.connect();
  const nome = "arini_test_" + randomUUID().replaceAll("-", "");
  await admin.query("create database " + nome);
  const dst = new URL(endereco);
  dst.pathname = "/" + nome;
  const pool = new pg.Pool({ connectionString: dst.href });
  const q = (sql, args = []) => pool.query(sql, args);
  const uma = async (sql, args = []) => (await q(sql, args)).rows[0];
  const [ana, bia, dir] = [randomUUID(), randomUUID(), randomUUID()];
  const lead = async (nomeCliente, fone, { resp = null, rodizio = true, codigo = "AIB-1" } = {}) =>
    (await uma("select fn_crm_lead_manual($1,$2,$3,$4,null,null,'telefone',null,null,$5,$6) r",
      [dir, codigo, nomeCliente, fone, resp, rodizio])).r;
  try {
    for (const role of ["anon", "authenticated", "service_role"]) {
      if (!(await q("select from pg_roles where rolname=$1", [role])).rowCount) await q("create role " + role);
    }
    await q(`
      create type property_status as enum ('rascunho','pendente','em_analise','correcao','aprovado','publicado','em_negociacao','vendido','historico','suspenso','inativo','reprovado');
      create type property_type as enum ('urbano','rural');
      create type lead_status as enum ('novo','em_oportunidade','descartado');
      create type responsible_type as enum ('arini','parceiro','proprietario');
      create table profiles(user_id uuid primary key, role text, nome text default '', setores text[] default '{}', ativo boolean default true,
        rodizio_leads boolean not null default false, rodizio_ultimo_em timestamptz);
      create table municipalities(id uuid primary key default gen_random_uuid(), nome text, uf text);
      create table properties(id uuid primary key default gen_random_uuid(), codigo text unique, tipo property_type, status property_status,
        municipality_id uuid references municipalities(id), regime_comercial text);
      create table leads(id uuid primary key default gen_random_uuid(), property_id uuid not null references properties(id), nome text not null,
        telefone text, email text, mensagem text, origem text not null default 'pagina', canal text, utm jsonb not null default '{}',
        status lead_status not null default 'novo', consentimento_lgpd boolean not null default false, created_at timestamptz not null default now());
      create sequence opp_seq;
      create table opportunities(id uuid primary key default gen_random_uuid(), codigo text default 'OP-'||nextval('opp_seq'),
        lead_id uuid references leads(id), property_id uuid not null references properties(id), etapa text default 'novo_lead',
        responsavel_tipo responsible_type default 'arini', regime_na_origem text, protecao_ate timestamptz, responsavel_user_id uuid,
        atribuida_em timestamptz, prazo_atendimento timestamptz, primeiro_atendimento_em timestamptz,
        rodizio_tentativas int not null default 0, created_at timestamptz default now());
      create table opportunity_events(id uuid primary key default gen_random_uuid(), opportunity_id uuid, tipo text, descricao text default '',
        autor uuid, created_at timestamptz default now());
      create table opportunity_atribuicoes(id uuid primary key default gen_random_uuid(), opportunity_id uuid, user_id uuid,
        motivo text not null check (motivo in ('rodizio','sem_atendimento','manual','assumiu')), autor uuid, created_at timestamptz not null default now());
      create table audit_log(user_id uuid, acao text, entidade text, entidade_id uuid, property_id uuid, opportunity_id uuid, dados_antes jsonb, dados_depois jsonb);
      create table settings(chave text primary key, valor jsonb not null, updated_at timestamptz default now());
      create function fn_touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;`);
    const sql = await readFile(new URL("../supabase/migrations/0147_crm_comercial_completo.sql", import.meta.url), "utf8");
    await q(sql);
    await q(sql); // idempotente

    const mun = (await uma("insert into municipalities(nome,uf) values ('Iturama','MG') returning id")).id;
    await q("insert into properties(codigo,tipo,status,municipality_id,regime_comercial) values ('AIB-1','rural','publicado',$1,'EXCLUSIVO_ARINI'),('AIB-2','urbano','vendido',null,'EXCLUSIVO_ARINI')", [mun]);
    await q(`insert into profiles(user_id,role,nome,setores) values ($1,'analista_arini','Ana','{comercial}'),($2,'analista_arini','Bia','{comercial}'),($3,'admin_central','Dir','{}')`, [ana, bia, dir]);

    // fila vazia: vai para o Comercial, um de cada vez
    const r1 = await lead("Cliente X", "(34) 99999-0000");
    assert.ok([ana, bia].includes(r1.responsavel));
    // carteira: mesmo telefone em outro formato volta para quem atende
    const r2 = await lead("Cliente X", "34999990000");
    assert.equal(r2.responsavel, r1.responsavel);
    // outro cliente: a outra pessoa da equipe
    const r3 = await lead("Cliente Y", "11888887777");
    assert.notEqual(r3.responsavel, r1.responsavel);

    // com fila: Bia só urbano, imóvel rural → ninguém (a fila existe, não cai no Comercial)
    await q("update profiles set rodizio_leads=true, rodizio_tipos='{urbano}' where user_id=$1", [bia]);
    assert.equal((await lead("Cliente Z", "11777776666")).responsavel, null);
    await q("update profiles set rodizio_tipos='{}', rodizio_pausa_ate=now()+interval '2 days' where user_id=$1", [bia]);
    assert.equal((await lead("Cliente P", "11777775555")).responsavel, null, "pausado não recebe");
    // limite: o que ela já recebeu hoje + 1
    await q(`update profiles set rodizio_pausa_ate=null, rodizio_limite_dia=1+(select count(*) from opportunity_atribuicoes where user_id=$1) where user_id=$1`, [bia]);
    assert.equal((await lead("Cliente W", "11666665555")).responsavel, bia);
    assert.equal((await lead("Cliente V", "11666664444")).responsavel, null, "limite diário");

    // responsável escolhido: fica com ela, já atendido
    const r6 = await lead("Cliente K", "11555554444", { resp: ana, rodizio: false });
    assert.equal(r6.responsavel, ana);
    const o6 = await uma("select primeiro_atendimento_em from opportunities where id=$1", [r6.id]);
    assert.ok(o6.primeiro_atendimento_em);

    // imóvel vendido não recebe interessado
    await assert.rejects(lead("A", "1199", { codigo: "AIB-2" }), /não aceita/);

    const motivos = (await q("select motivo, count(*)::int n from opportunity_atribuicoes group by 1")).rows;
    assert.ok(motivos.some((m) => m.motivo === "carteira"));
    assert.ok(motivos.some((m) => m.motivo === "equipe"));

    // prazo do primeiro contato só no expediente (08:00 às 18:00, sábado sim, domingo não)
    const prazo = async (ini, min) => (await uma(
      "select to_char(fn_crm_prazo_expediente($1::timestamptz,$2) at time zone 'America/Sao_Paulo','YYYY-MM-DD HH24:MI') p", [ini, min])).p;
    assert.equal(await prazo("2026-11-17 10:00-03", 30), "2026-11-17 10:30");
    assert.equal(await prazo("2026-11-17 22:00-03", 30), "2026-11-18 08:30");
    assert.equal(await prazo("2026-11-17 17:50-03", 30), "2026-11-18 08:20");
    assert.equal(await prazo("2026-11-21 19:00-03", 30), "2026-11-23 08:30");

    // catálogos semeados
    assert.ok((await uma("select count(*)::int n from crm_motivos_perda")).n >= 5);
    assert.ok((await uma("select count(*)::int n from crm_modelos_mensagem")).n >= 5);

    for (const arquivo of ["0069_central_crm_setores", "0180_crm_antigo_registros", "0195_leads_importados_comercial"]) {
      const migracao = await readFile(new URL("../supabase/migrations/" + arquivo + ".sql", import.meta.url), "utf8");
      await q(migracao);
      if (arquivo.startsWith("0195")) await q(migracao);
    }
    const ficha = randomUUID();
    const dados = { nome: "Interessado sintético", stage: "visitou", whatsapp: "+55 (11) 90000-0011", origem: "indicacao" };
    const arquivar = (id, dados) => q("insert into crm_antigo_registros(tabela,id_antigo,dados) values ('leads',$1,$2)", [id, dados]);
    const trabalhar = async (id, codigo = null, confirmar = false) =>
      (await uma("select fn_trabalhar_lead_importado($1,$2,$3,$4) r", [id, dir, codigo, confirmar])).r;
    await arquivar(ficha, dados);
    await q("insert into crm_antigo_registros(tabela,id_antigo,dados,criado_em_antigo) values ('lead_interactions',$1,$2,'2025-02-03Z')",
      [randomUUID(), { lead_id: ficha, tipo: "nota", conteudo: "Nota sintética" }]);
    const [qualificado, repetido] = await Promise.all([trabalhar(ficha), trabalhar(ficha)]);
    assert.deepEqual(qualificado, repetido);
    const item = await uma("select i.id,i.responsavel,e.nome from crm_itens i join crm_etapas e on e.id=i.etapa_id where i.id=$1", [qualificado.item]);
    assert.equal(item.nome, "Visitou");
    assert.equal(item.responsavel, null);
    assert.equal((await uma("select count(*)::int n from crm_item_eventos where item_id=$1 and tipo='historico_importado'", [item.id])).n, 1);
    await assert.rejects(trabalhar(ficha, "INEXISTENTE"), /não encontrado/);
    await assert.rejects(trabalhar(ficha, "AIB-2"), /não aceita/);
    const atribuicoes = (await uma("select count(*)::int n from opportunity_atribuicoes")).n;
    const [convertido, outraTentativa] = await Promise.all([trabalhar(ficha, "AIB-1"), trabalhar(ficha, "AIB-1")]);
    assert.deepEqual(convertido, outraTentativa);
    assert.equal((await uma("select opportunity_id from crm_itens where id=$1", [item.id])).opportunity_id, convertido.oportunidade);
    assert.equal((await uma("select count(*)::int n from opportunity_events where opportunity_id=$1 and tipo='historico_importado'", [convertido.oportunidade])).n, 1);
    assert.deepEqual((await uma("select dados from crm_antigo_registros where id_antigo=$1", [ficha])).dados, dados);
    const outraFicha = randomUUID();
    await arquivar(outraFicha, { ...dados, whatsapp: "11 90000-0011" });
    await assert.rejects(trabalhar(outraFicha, "AIB-1"), /Confirme o vínculo/);
    assert.deepEqual(await trabalhar(outraFicha, "AIB-1", true), convertido);
    await lead("Homônimo sintético", "11 90000-0011", { rodizio: false });
    const ambiguo = randomUUID();
    await arquivar(ambiguo, dados);
    await assert.rejects(trabalhar(ambiguo, "AIB-1", true), /mais de uma/);
    assert.equal((await uma("select count(*)::int n from opportunity_atribuicoes")).n, atribuicoes);
    assert.equal((await uma("select has_function_privilege('authenticated','fn_trabalhar_lead_importado(uuid,uuid,text,boolean)','execute') pode")).pode, false);
    const arquivosAntes = (await uma("select count(*)::int n from crm_antigo_registros")).n;
    const nativo = randomUUID();
    const criar = async (id, campos) => (await uma("select fn_qualificar_interessado($1,$2,'Nome sintético',null,$3) id", [id, dir, campos])).id;
    assert.deepEqual(await Promise.all([criar(nativo, {}), criar(nativo, {})]), [nativo,nativo]);
    const converter = async () => (await uma("select fn_converter_qualificacao($1,$2,'AIB-1') r", [nativo, dir])).r;
    await assert.rejects(converter(), /telefone ou e-mail/);
    await assert.rejects(criar(randomUUID(), { faixa_valor_min: 300, faixa_valor_max: 200 }), /faixa de investimento/);
    const perfil = { email: "sintetico@example.invalid", urgencia: "imediata", compra: true, urbano: true, faixa_valor_min: 200 };
    await q("update crm_itens set dados=$1 where id=$2", [perfil, nativo]);
    const [novaOp, novaTentativa] = await Promise.all([converter(), converter()]);
    assert.deepEqual(novaOp, novaTentativa);
    assert.ok(novaOp.oportunidade);
    assert.deepEqual((await uma("select dados from crm_itens where id=$1", [nativo])).dados, perfil);
    assert.equal((await uma("select count(*)::int n from crm_antigo_registros")).n, arquivosAntes);
    await q(`alter table profiles add column equipe_acesso text default 'operador';
      alter table opportunities add column updated_at timestamptz default now();
      create view oportunidades_oficiais as select * from opportunities`);
    await q(await readFile(new URL("../supabase/migrations/0221_quadro_carteira_imobiliaria.sql",import.meta.url),"utf8"));
    const quadro = async (tipo,id) => (await q("select * from crm_quadro_leads where tipo=$1 and id=$2",[tipo,id])).rows;
    const mover = async (id,de,para,ator=dir,tipo="importado") => q("select fn_quadro_mover_qualificacao($1,$2,$3,$4,$5)",[tipo,id,ator,de,para]);
    assert.equal((await quadro("importado",ficha)).length,0);
    assert.equal((await quadro("importado",outraFicha)).length,0);
    assert.equal((await quadro("oportunidade",convertido.oportunidade)).length,1, "Uma negociação aparece uma vez mesmo com dois registros convertidos para ela");
    const [arquivado,encerrado,operacional]=Array.from({length:3},randomUUID);
    await arquivar(arquivado,{...dados,descartado:true});
    await arquivar(encerrado,{...dados,stage:"fechado"});
    await arquivar(operacional,dados);
    assert.equal((await quadro("importado",arquivado))[0].arquivado,true);
    assert.equal((await quadro("importado",encerrado))[0].encerrado,true);
    await assert.rejects(mover(arquivado,"visitou","novo"),/arquivada/);
    await assert.rejects(mover(encerrado,"fechado","novo"),/encerrado/);
    await assert.rejects(mover(operacional,"visitou","novo",randomUUID()),{code:"42501"});
    await q("update profiles set equipe_acesso='leitura' where user_id=$1",[bia]);
    await assert.rejects(mover(operacional,"visitou","proposta",bia),{code:"42501"});
    await q("update profiles set equipe_acesso='operador',setores='{juridico}' where user_id=$1",[bia]);
    await assert.rejects(mover(operacional,"visitou","proposta",bia),{code:"42501"});
    const antesItens=await uma("select (select count(*) from crm_itens) fichas,(select count(*) from opportunities) negocios,(select count(*) from opportunity_atribuicoes) rodizio");
    await q(`insert into crm_antigo_registros(tabela,id_antigo,dados,criado_em_antigo)
      select 'leads',gen_random_uuid(),'{"nome":"Sintético","stage":"novo","origem":"evento-qa"}','2025-01-01Z' from generate_series(1,695)`);
    assert.equal(Number((await uma("select quantidade from fn_quadro_leads_contagens(false) where coluna='novo' and origem='evento-qa'")).quantidade),695);
    const ids=new Set();for(let off=0;off<695;off+=15){for(const row of (await q("select id from crm_quadro_leads where origem='evento-qa' order by em desc nulls last,tipo,id limit 15 offset $1",[off])).rows)ids.add(row.id);}
    assert.equal(ids.size,695);
    const corridas=await Promise.allSettled([mover(operacional,"visitou","agendado",ana),mover(operacional,"visitou","proposta",ana)]);
    assert.equal(corridas.filter(c=>c.status==="fulfilled").length,1);
    const [cartao]=await quadro("importado",operacional);assert.ok(["agendado","proposta"].includes(cartao.coluna));
    const depois=await uma("select (select count(*) from crm_itens) fichas,(select count(*) from opportunities) negocios,(select count(*) from opportunity_atribuicoes) rodizio");
    assert.equal(Number(depois.fichas),Number(antesItens.fichas)+1);
    assert.equal(depois.negocios,antesItens.negocios);assert.equal(depois.rodizio,antesItens.rodizio);
    const asumido=await trabalhar(operacional);assert.equal((await quadro("qualificacao",asumido.item)).length,0);
    assert.equal((await uma("select dados->>'stage' etapa from crm_antigo_registros where id_antigo=$1",[operacional])).etapa,"visitou");
    assert.equal((await q("select from crm_item_eventos where item_id=$1 and autor=$2 and tipo='etapa'",[asumido.item,ana])).rowCount,1);
    await q("update crm_campos set exigido_desde=(select id from crm_etapas where coluna_imobiliaria='negociacao') where pipeline_id='8da1f2c6-89d3-4fa7-842d-52659b77eb48' and chave='rural'");
    await assert.rejects(mover(operacional,cartao.coluna,"negociacao"),/obrigatórios/);
    assert.equal((await quadro("importado",operacional))[0].coluna,cartao.coluna);
    const outroFunil=await uma("select id from crm_pipelines where setor='juridico' limit 1");
    await q("update crm_itens set pipeline_id=$2 where id=$1",[asumido.item,outroFunil.id]);
    await assert.rejects(mover(operacional,"visitou","proposta"),{code:"P0002"});
    assert.equal((await q("select from crm_item_eventos where item_id=$1 and tipo='etapa'",[asumido.item])).rowCount,1);
    assert.equal((await uma("select has_table_privilege('authenticated','crm_quadro_leads','SELECT') or has_function_privilege('authenticated','fn_quadro_mover_qualificacao(text,uuid,uuid,text,text)','EXECUTE') liberado")).liberado,false);
    const permissoesCaixa = await readFile(new URL("../supabase/migrations/0198_administradores_atendimento.sql", import.meta.url), "utf8");
    await q(permissoesCaixa);
    await q(permissoesCaixa);
    assert.equal((await uma("select count(*)::int n from atendimento_permissoes")).n, 0);
    assert.equal((await uma("select has_table_privilege('authenticated','atendimento_permissoes','INSERT') liberado")).liberado, false);
    await assert.rejects(q("insert into atendimento_permissoes(user_id,papel) values ($1,'diretoria')", [ana]), /check constraint/);
  } finally {
    await pool.end();
    await admin.query("drop database " + nome + " with (force)");
    await admin.end();
  }
});


test("quadro autorizado pagina cada coluna e usa o ator da sessão na mudança de etapa", async () => {
  const carregar = async (arquivo, deps) => {
    const fonte = await readFile(new URL("../src/" + arquivo, import.meta.url), "utf8");
    const js = ts.transpileModule(fonte, {compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX}}).outputText;
    const exports = {};
    compileFunction(js, ["require","exports"])(id => { assert.ok(Object.hasOwn(deps,id),id); return deps[id]; }, exports);
    return exports;
  };
  const tipos = await carregar("lib/crm2/tipos.ts",{});
  const consultas = [];
  const db = {
    rpc:async (nome, args) => {
      assert.equal(nome,"fn_quadro_leads_contagens");
      assert.equal(args.p_arquivado,false);
      return {data:[{coluna:"novo",origem:"site",quantidade:667},{coluna:"atendimento",origem:"site",quantidade:27}]};
    },
    from(t) {
      assert.equal(t,"crm_quadro_leads");
      const filtros={},ordens=[];
      const c={select:()=>c,eq:(k,v)=>{filtros[k]=v;return c;},order:k=>{ordens.push(k);return c;},
        range:(de,ate)=>{consultas.push({filtros,ordens,de,ate});return {data:[]};}};
      return c;
    },
  };
  const deps = {"@/lib/qualificacao-encaminhada":{importadosEncaminhados:async()=>new Set()},"react/jsx-runtime":jsx, "next/link":{default:"a"}, "lucide-react":{Plus:"i",List:"i"},
    "@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/crm2/sessao":{exigirCrm2:async s=>{assert.deepEqual(s,["comercial","administrativo","recepcao"]);return {somenteLeitura:true};}},
    "@/components/crm2/ui/button":{Button:"button"},"@/components/crm2/ui/card":{Card:"section",CardContent:"div",CardHeader:"header",CardTitle:"h2"},
    "@/lib/crm2/tipos":tipos,"@/components/crm2/LeadsKanban":{LeadsKanban:"quadro"}};
  const pagina=await carregar("app/admin/leads/quadro/page.tsx",deps);
  const arvore=await pagina.default({searchParams:Promise.resolve({origem:"site",p_novo:"99999",p_atendimento:"2"})});
  function buscar(no) {
    if (!no || typeof no!=="object") return;
    if (no.type==="quadro") return no.props;
    for(const filho of [no.props?.children].flat(Infinity)) {const alvo=buscar(filho);if(alvo)return alvo;}
  }
  const quadro=buscar(arvore);
  assert.equal(quadro.podeMover,false);
  const novo=quadro.colunas.find(c=>c.key==="novo");
  assert.equal(novo.total,667);assert.equal(novo.proxima,undefined);assert.match(novo.anterior,/p_novo=44/);assert.match(novo.anterior,/p_atendimento=2/);
  assert.ok(consultas.some(c=>c.de===660&&c.ate===674));assert.ok(consultas.some(c=>c.de===15&&c.ate===29));
  assert.ok(consultas.every(c=>c.filtros.origem==="site"&&c.filtros.arquivado===false&&c.ordens.join(",")==="em,tipo,id"));
  const ator={userId:randomUUID(),somenteLeitura:true};
  let setor=false,chamadas=0,retorno=null;
  const handler=await carregar("app/api/admin/crm-comercial/quadro/route.ts",{
    "next/server":{NextResponse:Response},"@/lib/crm2/tipos":tipos,"@/lib/authz":{ator:async()=>ator,temSetor:()=>setor},
    "@/lib/supabase/admin":{supabaseAdmin:()=>({rpc:async(nome,args)=>{chamadas++;assert.equal(nome,"fn_quadro_mover_qualificacao");assert.equal(args.p_autor,ator.userId);return {error:retorno};}})},
  });
  const req=d=>new Request("https://quadro.example.invalid",{method:"PATCH",body:JSON.stringify(d)});
  const operacao={id:randomUUID(),tipo:"importado",de:"novo",para:"atendimento",p_autor:randomUUID()};
  assert.equal((await handler.PATCH(req(operacao))).status,403);ator.somenteLeitura=false;
  assert.equal((await handler.PATCH(req(operacao))).status,403);setor=true;
  assert.equal((await handler.PATCH(req({...operacao,tipo:"oportunidade"}))).status,400);assert.equal(chamadas,0);
  assert.equal((await handler.PATCH(req(operacao))).status,200);
  retorno={code:"P0001",message:"A etapa mudou."};assert.equal((await handler.PATCH(req(operacao))).status,409);
});
