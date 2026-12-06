import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { importarProducaoMarketing } from "./importa-producao-marketing.mjs";

const url = process.env.ARINI_TESTE_CARTEIRA_DB;
test(
  "pautas, peças e materiais ficam privados, preservam imóvel e SHA-256 e não duplicam",
  { skip: !url },
  async () => {
    const serverUrl = new URL(url);
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(serverUrl.hostname));
    const dono = new pg.Client({ connectionString: url });
    await dono.connect();
    const nomes = ["origem", "destino"].map((p) => "crm_teste_" + p + "_" + randomUUID().replaceAll("-", ""));
    const conexoes = [];
    try {
      for (const nome of nomes) {
        await dono.query("create database " + nome);
        const local = new URL(serverUrl);
        local.pathname = "/" + nome;
        const c = new pg.Client({ connectionString: local.href });
        await c.connect();
        conexoes.push(c);
      }
      const [o, d] = conexoes;
      for (const role of ["anon", "authenticated", "service_role"])
        if (!(await d.query("select from pg_roles where rolname=$1", [role])).rowCount)
          await d.query("create role " + role);
      await o.query(`create table properties(id uuid,codigo text);
      create table marketing_campaigns(id uuid,property_id uuid,plataformas jsonb,tipos_conteudo jsonb);
      create table marketing_contents(id uuid,property_id uuid,tipo text,titulo text,publicado boolean,created_at timestamptz default now());
      create table marketing_media(id uuid,property_id uuid,campaign_id uuid,fase text,tipo text,ordem int,created_by uuid,created_at timestamptz default now());`);
      await d.query(
        "create table properties(id uuid primary key,marketing_status text,marketing_enviado_em timestamptz);create table imovel_fluxo_eventos(property_id uuid);create table audit_log(acao text,entidade text,entidade_id uuid,property_id uuid);create table crm_negocios_imoveis(origem_id uuid primary key,property_id uuid)",
      );
      await d.query(readFileSync("supabase/migrations/0201_producao_marketing_imobiliario.sql", "utf8"));
      const [orig, atual, mid] = [randomUUID(), randomUUID(), randomUUID()];
      await o.query("insert into properties values($1,'QA')", [orig]);
      await d.query("insert into properties values ($1)", [atual]);
      await d.query("insert into crm_negocios_imoveis values ($1,$2)", [orig, atual]);
      await o.query("insert into marketing_campaigns values(gen_random_uuid(),$1,$2,$3)", [
        orig,
        { site: true, instagram: false },
        { video: true },
      ]);
      await o.query(
        "insert into marketing_contents(id,property_id,tipo,titulo,publicado) values(gen_random_uuid(),$1,'video','QA',false)",
        [orig],
      );
      await o.query(
        "insert into marketing_media(id,property_id,fase,tipo) values($1,$2,'editada','imagem')",
        [mid, orig],
      );
      const mf = {
        [mid]: {
          tamanho: 20,
          sha256: "a".repeat(64),
          caminho: "marketing-imobiliario/" + mid + "/arquivo",
          mime: "image/png",
        },
      };
      await assert.rejects(importarProducaoMarketing(o, d, {}));
      assert.equal((await importarProducaoMarketing(o, d, mf)).arquivos, 1);
      assert.equal((await importarProducaoMarketing(o, d, mf)).pecas, 0);
      assert.deepEqual((await d.query("select property_id,plataformas from crm_mkt_pautas")).rows, [
        { property_id: atual, plataformas: ["site"] },
      ]);
      assert.equal(
        (await d.query("select has_table_privilege('authenticated','crm_mkt_arquivos','SELECT') as pode"))
          .rows[0].pode,
        false,
      );
    } finally {
      for (const c of conexoes) await c.end();
      for (const nome of nomes) await dono.query("drop database if exists " + nome);
      await dono.end();
    }
  },
);
