// Integração das migrations reais de caixa/aluguéis num banco descartável local.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
const url = process.env.ARINI_TESTE_CARTEIRA_DB;
const ler = p => readFileSync(new URL("../supabase/migrations/" + p,import.meta.url),"utf8");
test("Aluguéis: contrato, parcelas idempotentes, atraso, caixa, repasse e estornos", { skip:!url }, async () => {
  assert.ok(["127.0.0.1","localhost","[::1]"].includes(new URL(url).hostname));
  const servidor = new pg.Client({ connectionString:url }); await servidor.connect();
  const nome = "arini_test_" + randomUUID().replaceAll("-","");
  await servidor.query("create database " + nome);
  const dst = new URL(url); dst.pathname="/"+nome;
  const db = new pg.Pool({ connectionString:dst.href });
  // o "drop database ... with (force)" do fim derruba conexão ociosa que o pool ainda não fechou; sem este ouvinte o erro vira exceção solta e reprova o teste (CI do PR #99, 26/11)
  db.on("error", () => {});
  const q=(sql,args)=>db.query(sql,args), uma=async(sql,args)=>(await q(sql,args)).rows[0];
  try {
    for (const role of ["anon","authenticated","service_role"]) if (!(await q("select from pg_roles where rolname=$1",[role])).rowCount) await q("create role "+role);
    await q(`create table profiles(user_id uuid primary key);
      create table properties(id uuid primary key);
      create table settings(chave text primary key,valor jsonb);
      create table tarefas_teste(chave text primary key, titulo text);
      create function fn_touch_updated_at() returns trigger language plpgsql as $$begin new.updated_at=clock_timestamp();return new;end$$;
      create function fn_tarefa_automatica(text,text,text,text,text,uuid,date,text) returns uuid language plpgsql as $$
      begin insert into tarefas_teste values ($1,$4) on conflict do nothing; if found then return gen_random_uuid();end if; return null;end$$;`);
    // Blocos do produto, sem reconstruir o cálculo financeiro na fixture.
    await q(ler("0066_central_financeiro.sql").split("create or replace function trg_despesa_lancamento()")[0]);
    const aluguel = ler("0157_crm_arini_alugueis_caixa_fluxo.sql").split("-- 3. Fluxo do imóvel:")[0];
    await q(aluguel); await q(aluguel);
    const {id:contrato}=await uma(`insert into contratos_locacao(proprietario_nome,inquilino_nome,valor_aluguel,taxa_administracao,inicio,fim)
      values('Proprietário sintético','Inquilino sintético',1000,10,'2026-01-01','2027-12-31') returning id`);
    const criar=()=>uma("select fn_aluguel_gerar_parcela($1,'2026-11-01') id",[contrato]);
    const concorrentes=await Promise.all([criar(),criar()]);
    assert.equal(concorrentes.filter(r=>r.id).length,1);
    const id=concorrentes.find(r=>r.id).id;
    assert.equal((await uma("select fn_aluguel_gerar_parcela($1,'2025-12-01') id",[contrato])).id,null);
    await q("update contas_bancarias set saldo_inicial_em='2026-01-01'");
    const saldo=async()=>Number((await uma("select * from fn_caixa_saldos() limit 1")).saldo);
    await q("update alugueis_parcelas set status='pago',pago_em='2026-11-20',valor_pago=1000 where id=$1",[id]);
    assert.equal(await saldo(),1000);
    await q("update alugueis_parcelas set status='pago' where id=$1",[id]);
    assert.equal(Number((await uma("select count(*) n from lancamentos_contabeis where not estornado")).n),1);
    await q("update alugueis_parcelas set repasse_status='repassado',repasse_em='2026-11-25' where id=$1",[id]);
    assert.equal(await saldo(),100);
    await q("update alugueis_parcelas set repasse_status='pendente',repasse_em=null where id=$1",[id]);
    assert.equal(await saldo(),1000);
    await q("update alugueis_parcelas set status='pendente',pago_em=null,valor_pago=null where id=$1",[id]);
    assert.equal(await saldo(),0);
    await q("update alugueis_parcelas set status='pago',pago_em='2026-11-20',valor_pago=1000 where id=$1",[id]);
    assert.equal(await saldo(),1000);
    await q("select fn_alugueis_rotina()");
    const antes=Number((await uma("select count(*) n from tarefas_teste")).n);
    await q("select fn_alugueis_rotina()");
    assert.equal(Number((await uma("select count(*) n from tarefas_teste")).n),antes);
    assert.ok(antes>0,"rotina gerou lembrete de repasse");
    // Encerramento e geração inicial pelo banco, com uma falha simulada antes do commit.
    await q("alter table profiles add column role text, add column ativo boolean default true, add column equipe_acesso text default 'operador', add column setores text[]");
    const migracaoCiclo=ler("0212_contrato_locacao_parcelas_atomicas.sql");
    const antesDoLote=await uma("select count(*)::int n from alugueis_parcelas");
    await q(migracaoCiclo); await q(migracaoCiclo);
    assert.deepEqual(await uma("select count(*)::int n from alugueis_parcelas"),antesDoLote);
    const criarAtor=async(setor,acesso="operador")=>(await uma("insert into profiles(user_id,role,setores,equipe_acesso) values(gen_random_uuid(),'analista_arini',array[$1::text],$2) returning user_id",[setor,acesso])).user_id;
    const locacao=await criarAtor("locacao"), jur=await criarAtor("juridico"), admin=await criarAtor("administrativo"), leitura=await criarAtor("financeiro","leitura");
    const novo=(await uma(`insert into contratos_locacao(proprietario_nome,inquilino_nome,valor_aluguel,inicio)
      values('Exemplo','Exemplo',1000,(now() at time zone 'America/Sao_Paulo')::date-60) returning id`)).id;
    const competencias=()=>q("select id,status from alugueis_parcelas where contrato_id=$1 order by competencia",[novo]).then(r=>r.rows);
    const parcelas=await competencias(); assert.equal(parcelas.length,2);
    const acao=(operador,acao,motivo)=>q("select fn_contrato_locacao_acao($1,$2,$3,$4)",[novo,operador,acao,motivo]);
    for(const perfil of [jur,leitura])await assert.rejects(acao(perfil,"encerrar","Exemplo"),e=>e.code==="42501");
    await assert.rejects(acao(locacao,"suspender",""),e=>e.code==="22023");
    await acao(locacao,"suspender","Recesso de teste");
    await q("delete from alugueis_parcelas where id=$1",[parcelas[1].id]);
    await acao(admin,"reativar",null);
    assert.equal((await competencias()).length,2);
    await q(`create function falhar_cancelamento_teste() returns trigger language plpgsql as $$begin
      if new.status='cancelado' then raise exception 'falha sintética';end if;return new;end$$;
      create trigger falhar_cancelamento_teste before update on alugueis_parcelas for each row execute function falhar_cancelamento_teste();`);
    await assert.rejects(acao(admin,"encerrar","Encerramento de teste"),e=>e.code==="P0001");
    assert.equal((await uma("select status from contratos_locacao where id=$1",[novo])).status,"ativo");
    assert.deepEqual((await competencias()).map(p=>p.status),["pendente","pendente"]);
    await q("drop trigger falhar_cancelamento_teste on alugueis_parcelas");
    await acao(admin,"encerrar","Encerramento de teste");
    assert.deepEqual((await competencias()).map(p=>p.status),["pendente","cancelado"]);
    assert.equal((await uma("select status from contratos_locacao where id=$1",[novo])).status,"encerrado");
    assert.equal((await uma("select fn_aluguel_gerar_parcela($1,current_date+90) id",[novo])).id,null);
    await assert.rejects(acao(admin,"reativar",null),e=>e.code==="22023");
    assert.equal(await saldo(),1000);
  } finally {
    await db.end(); await servidor.query("drop database "+nome+" with (force)"); await servidor.end();
  }
});
