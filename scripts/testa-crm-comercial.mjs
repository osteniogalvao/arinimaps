// CRM comercial (migration 0147): rodízio com carteira, fila vazia, regras por
// corretor, lead cadastrado na Central e prazo só no expediente. Roda contra um
// Postgres local descartável (o mesmo ARINI_TESTE_CARTEIRA_DB dos outros testes).
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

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
