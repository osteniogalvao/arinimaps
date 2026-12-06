import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
const teste = process.env.ARINI_TESTE_CARTEIRA_DB;
test(
  "Duas linhas isolam o mesmo número e ID de mídia, preservam a caixa atual e rejeitam duplicação",
  { skip: !teste },
  async () => {
    const u = new URL(teste);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
    const servidor = new pg.Client({ connectionString: u.href });
    await servidor.connect();
    const nome = "arini_test_" + randomUUID().replaceAll("-", "");
    await servidor.query("create database " + nome);
    u.pathname = "/" + nome;
    const db = new pg.Pool({ connectionString: u.href }),
      q = (s, a) => db.query(s, a),
      valor = async (s, a) => (await q(s, a)).rows[0];
    try {
      for (const r of ["anon", "authenticated", "service_role"])
        if (!(await q("select from pg_roles where rolname=$1", [r])).rowCount) await q("create role " + r);
      await q(`create function setores_da_matriz() returns text[] language sql immutable as $$select array['suporte','locacao','diretoria'];$$;
   create table atendimento_filas(id uuid primary key,tipo text,ativo boolean);
   create table atendimento_conversas(id uuid primary key default gen_random_uuid(),telefone text unique,canal text,nome text,setor text,fila_caixa_id uuid,status text,nao_lidas int,ultima_entrada_em timestamptz,ultima_mensagem_em timestamptz,ultimo_texto text,resolvida_em timestamptz);
   create table whatsapp_mensagens(id uuid primary key default gen_random_uuid(),wa_id text unique,telefone text,direcao text,tipo text,texto text,canal text,recebida_em timestamptz,conversa_id uuid);
   create table atendimento_bloqueados(telefone text primary key)`);
      const sql = readFileSync(
        new URL("../supabase/migrations/0217_linhas_whatsapp_atendimento.sql", import.meta.url),
        "utf8",
      );
      await q(sql);
      await q(sql);
      assert.equal((await q("select from atendimento_linhas_whatsapp")).rowCount, 0);
      const c1 = randomUUID(),
        c2 = randomUUID(),
        l1 = randomUUID(),
        l2 = randomUUID();
      await q("insert into atendimento_filas values($1,'caixa',true),($2,'caixa',true)", [c1, c2]);
      await q(
        "insert into atendimento_linhas_whatsapp values($1,'Um','evolution','teste',$2,'suporte',true),($3,'Dois','cloud_api','123456789',$4,'locacao',true)",
        [l1, c1, l2, c2],
      );
      const chegada = async (l, evento = "mesmo", numero = "5511987654321") =>
        (
          await valor(
            "select fn_entrada_linha_whatsapp($1,$2,$3,'audio','[audio]','Exemplo',now(),'222','audio/ogg','nota.ogg') r",
            [l, numero, evento],
          )
        ).r;
      const dupla = await Promise.all([chegada(l1), chegada(l1)]);
      assert.deepEqual(dupla.map((r) => r.duplicate).sort(), [false, true]);
      assert.equal(dupla[0].mensagem_id, dupla[1].mensagem_id);
      const outra = await chegada(l2);
      assert.notEqual(outra.conversation_id, dupla[0].conversation_id);
      assert.notEqual(outra.mensagem_id, dupla[0].mensagem_id);
      assert.deepEqual(
        (await q("select fila_caixa_id from atendimento_conversas order by setor")).rows.map(
          (r) => r.fila_caixa_id,
        ),
        [c2, c1],
      );
      assert.equal((await q("select distinct wa_id from whatsapp_mensagens")).rowCount, 2);
      assert.equal((await q("select distinct linha_id from atendimento_referencias_whatsapp")).rowCount, 2);
      await assert.rejects(chegada(l1, "mesmo", "5511999992222"), (e) => e.code === "22023");
      await q(
        "update atendimento_conversas set setor='locacao',fila_caixa_id=$1,status='resolvida' where id=$2",
        [c2, dupla[0].conversation_id],
      );
      await chegada(l1, "segunda");
      const alvo = await valor(
        "select status,setor,fila_caixa_id,telefone from atendimento_conversas where id=$1",
        [dupla[0].conversation_id],
      );
      assert.equal(alvo.status, "aberta");
      assert.equal(alvo.fila_caixa_id, c2);
      assert.equal(alvo.setor, "locacao");
      await q("insert into atendimento_bloqueados values($1)", [alvo.telefone]);
      assert.deepEqual(await chegada(l1, "terceira"), { bloqueado: true });
      await q("update atendimento_linhas_whatsapp set ativa=false where id=$1", [l2]);
      await assert.rejects(chegada(l2, "off"), (e) => e.code === "42501");
      assert.equal((await q("select from whatsapp_mensagens")).rowCount, 3);
      assert.equal(
        (
          await valor(
            "select has_function_privilege('authenticated','fn_entrada_linha_whatsapp(uuid,text,text,text,text,text,timestamptz,text,text,text)','execute') ok",
          )
        ).ok,
        false,
      );
    } finally {
      await db.end();
      try {
        await servidor.query("drop database " + nome + " with(force)");
      } finally {
        await servidor.end();
      }
    }
  },
);
