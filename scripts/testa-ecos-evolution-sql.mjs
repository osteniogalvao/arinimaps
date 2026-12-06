import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
const url = process.env.ARINI_TESTE_CARTEIRA_DB;
test(
  "Eco e recibo se cruzam com a confirmação, conservando mídia, autoria da Central e apenas uma linha no histórico",
  { skip: !url },
  async () => {
    const u = new URL(url);
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(u.hostname));
    const server = new pg.Client({ connectionString: u.href });
    await server.connect();
    const n = "arini_test_" + randomUUID().replaceAll("-", "");
    await server.query("create database " + n);
    u.pathname = "/" + n;
    const db = new pg.Pool({ connectionString: u.href });
    const q = (s, a) => db.query(s, a),
      uma = async (s, a) => (await q(s, a)).rows[0];
    try {
      for (const r of ["anon", "authenticated", "service_role"])
        if (!(await q("select from pg_roles where rolname=$1", [r])).rowCount) await q("create role " + r);
      await q(`create table atendimento_filas(id uuid primary key,tipo text,ativo boolean,canal text);
   create table atendimento_linhas_whatsapp(id uuid primary key,provedor text,identificador text,ativa boolean,setor text,caixa_id uuid);
   create table atendimento_conversas(id uuid primary key default gen_random_uuid(),telefone text unique,canal text,setor text,fila_caixa_id uuid,status text,nao_lidas int,ultima_saida_em timestamptz,ultima_mensagem_em timestamptz,ultimo_texto text);
   create table whatsapp_mensagens(id uuid primary key default gen_random_uuid(),wa_id text unique,telefone text,direcao text,tipo text,texto text,status text,erro text,enviado_por uuid,created_at timestamptz default now(),editada_em timestamptz,conversa_id uuid,canal text);
   create table atendimento_bloqueados(telefone text primary key);create view atendimento_fila_operacional as select * from atendimento_conversas;create table atendimento_conversas_origem(conversa_id uuid,primeira_resposta_em timestamptz)`);
      const sql = readFileSync(
        new URL("../supabase/migrations/0220_ecos_evolution_dispositivo.sql", import.meta.url),
        "utf8",
      );
      await q(sql);
      await q(sql);
      const tel = "5511987654321",
        autor = randomUUID(),
        fila = randomUUID(),
        linha = randomUUID();
      const eco = async (evt, id = null) =>
        (
          await uma("select fn_guardar_eco_evolution($1,$2,$3,$4,'audio','Mensagem do aparelho',now()) id", [
            id,
            id ? "extra" : "principal",
            tel,
            evt,
          ])
        ).id;
      const recibo = async (evt, status) => q("select fn_recibo_eco_evolution($1,$2)", [evt, status]);
      const confirmar = (evento, id = tel) =>
        uma(
          "insert into whatsapp_mensagens(wa_id,telefone,direcao,tipo,texto,status,enviado_por) values($1,$2,'saida','audio','Áudio via Central','sent',$3) returning id",
          [evento, id, autor],
        );
      const historico = async (id) =>
        (
          await q(
            "select id,tipo,texto,origem_dispositivo,status,enviado_por,copia_dispositivo_id from atendimento_historico_mensagens where wa_id=$1",
            [id],
          )
        ).rows;
      const vencer = async () => {
        await q(
          "update atendimento_ecos_whatsapp set disponivel_em=now()-interval '1 second' where conferido_em is null",
        );
        await q("select fn_reconciliar_ecos_evolution()");
      };
      await q("insert into atendimento_filas values($1,'caixa',true,'whatsapp')", [fila]);
      await q("insert into atendimento_linhas_whatsapp values($1,'evolution','extra',true,'locacao',$2)", [
        linha,
        fila,
      ]);
      const enviado = await confirmar("confirmada");
      assert.equal(await eco("confirmada"), null);
      await recibo("confirmada", "delivered");
      assert.deepEqual(
        (await historico("confirmada")).map((x) => [x.id, x.origem_dispositivo, x.status, x.enviado_por]),
        [[enviado.id, false, "delivered", autor]],
      );
      await recibo("tardia", "read");
      const reserva = await eco("tardia");
      assert.ok(reserva);
      assert.equal(await eco("tardia"), null);
      await q("select fn_reconciliar_ecos_evolution()");
      assert.equal((await historico("tardia")).length, 0);
      await vencer();
      const manual = await historico("tardia");
      assert.equal(manual.length, 1);
      assert.deepEqual(
        [manual[0].id, manual[0].status, manual[0].enviado_por, manual[0].origem_dispositivo],
        [reserva, "read", null, true],
      );
      const preparada = await confirmar(null);
      await q("update whatsapp_mensagens set wa_id='tardia',status='sent' where id=$1", [preparada.id]);
      await recibo("tardia", "delivered");
      const final = await historico("tardia");
      assert.deepEqual(
        final.map((x) => [x.id, x.status, x.enviado_por, x.origem_dispositivo, x.copia_dispositivo_id]),
        [[preparada.id, "read", autor, false, reserva]],
      );
      const antes = await eco("antes");
      await confirmar("antes");
      await vencer();
      assert.equal((await historico("antes")).length, 1);
      assert.equal((await historico("antes"))[0].copia_dispositivo_id, antes);
      const duas = await Promise.all([eco("audio-fisico", linha), eco("audio-fisico", linha)]);
      assert.equal(duas.filter(Boolean).length, 1);
      await vencer();
      const extra = await uma(
        "select e.wa_id,c.id,c.fila_caixa_id,c.setor,h.tipo,h.origem_dispositivo,h.enviado_por from atendimento_ecos_whatsapp e join atendimento_conversas c on c.id=e.conversa_id join atendimento_historico_mensagens h on h.id=e.id where e.linha_id=$1",
        [linha],
      );
      assert.match(extra.wa_id, /^waL:/);
      assert.equal(extra.fila_caixa_id, fila);
      assert.equal(extra.setor, "locacao");
      assert.deepEqual([extra.tipo, extra.origem_dispositivo, extra.enviado_por], ["audio", true, null]);
      const semResposta = async () => (await q("select from atendimento_fila_sem_resposta where id=$1",[extra.id])).rowCount;
      assert.equal(await semResposta(), 0);
      await recibo(extra.wa_id, "failed");
      assert.equal(await semResposta(), 1);
      await recibo(extra.wa_id, "delivered");
      assert.equal(await semResposta(), 0);
      await q("insert into atendimento_bloqueados values($1)", [tel]);
      assert.equal(await eco("bloqueado"), null);
      assert.equal(
        (
          await uma(
            "select has_table_privilege('authenticated','atendimento_historico_mensagens','select') ok",
          )
        ).ok,
        false,
      );
    } finally {
      await db.end();
      try {
        await server.query("drop database " + n + " with(force)");
      } finally {
        await server.end();
      }
    }
  },
);
