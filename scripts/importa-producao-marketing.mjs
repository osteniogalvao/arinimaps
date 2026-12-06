// Os clientes PostgreSQL são fornecidos pelo executor de migrações. Não imprime
// contatos, links de nuvem nem títulos das pautas no relatório de execução.
export async function importarProducaoMarketing(origem, destino, arquivos) {
  const campos = (obj) => Object.keys(obj ?? {}).filter((k) => obj[k] === true);
  const snapshot = {};
  await origem.query("begin isolation level repeatable read read only");
  try {
    snapshot.campanhas = (await origem.query("select * from public.marketing_campaigns order by id")).rows;
    snapshot.pecas = (await origem.query("select * from public.marketing_contents order by id")).rows;
    snapshot.materiais = (
      await origem.query(
        "select id,property_id,campaign_id,fase,tipo,ordem,created_by,created_at from public.marketing_media order by id",
      )
    ).rows;
    snapshot.imoveis = (await origem.query("select id,codigo from public.properties")).rows;
    await origem.query("commit");
  } catch (e) {
    await origem.query("rollback");
    throw e;
  }
  const ids = new Set(
    [...snapshot.campanhas, ...snapshot.pecas, ...snapshot.materiais].map((r) => r.property_id),
  );
  const porImovel = new Map(snapshot.campanhas.map((c) => [c.property_id, c]));
  if (porImovel.size !== snapshot.campanhas.length)
    throw new Error("Há mais de uma campanha de origem no mesmo imóvel. Revise a vinculação.");
  const pautas = snapshot.imoveis
    .filter((im) => ids.has(im.id))
    .map((im) => {
      const c = porImovel.get(im.id);
      return {
        id: im.id,
        codigo: im.codigo,
        campanha: c?.id,
        responsavel: c?.responsavel_id,
        plataformas: campos(c?.plataformas),
        formatos: campos(c?.tipos_conteudo),
        prevista: c?.data_publicacao_prevista,
        realizada: c?.data_publicacao_realizada,
        pasta: c?.link_pasta_nuvem,
        observacoes: c?.observacoes,
        situacao: c?.status,
        criada: c?.created_at,
        alterada: c?.updated_at,
      };
    });
  if (pautas.length !== ids.size) throw new Error("Há peças sem imóvel de origem.");
  const midias = snapshot.materiais.map((m) => ({ ...m, ...arquivos[m.id] }));
  if (
    midias.some(
      (m) => !m.sha256 || !m.tamanho || !m.caminho?.startsWith("marketing-imobiliario/" + m.id + "/"),
    )
  )
    throw new Error("A cópia privada dos arquivos precisa estar íntegra.");
  await destino.query("begin");
  try {
    const p = await destino.query(
      `insert into public.crm_mkt_pautas
      (id,property_id,origem_imovel,codigo_origem,origem_campanha,responsavel_origem,plataformas,formatos,
       prevista,realizada,pasta,observacoes,situacao_origem,criada_em,alterada_em)
      select x.id,m.property_id,x.id,x.codigo,x.campanha,x.responsavel,x.plataformas,x.formatos,x.prevista,
        x.realizada,x.pasta,x.observacoes,x.situacao,coalesce(x.criada,now()),coalesce(x.alterada,now())
      from jsonb_to_recordset($1::jsonb) as x(id uuid,codigo text,campanha uuid,responsavel uuid,plataformas text[],
        formatos text[],prevista date,realizada date,pasta text,observacoes text,situacao text,criada timestamptz,alterada timestamptz)
      left join public.crm_negocios_imoveis m on m.origem_id=x.id on conflict(id) do nothing`,
      [JSON.stringify(pautas)],
    );
    const c = await destino.query(
      `insert into public.crm_mkt_pecas
      (id,pauta_id,tipo,titulo,dia,publicada,observacoes,autor_origem,origem_campanha,criada_em)
      select id,property_id,tipo,titulo,data_publicacao,publicado,observacoes,created_by,campaign_id,created_at
      from jsonb_to_recordset($1::jsonb) as x(id uuid,property_id uuid,tipo text,titulo text,data_publicacao date,
        publicado boolean,observacoes text,created_by uuid,campaign_id uuid,created_at timestamptz) on conflict(id) do nothing`,
      [JSON.stringify(snapshot.pecas)],
    );
    const m = await destino.query(
      `insert into public.crm_mkt_arquivos
      (id,pauta_id,fase,tipo,ordem,caminho,sha256,tamanho,mime,autor_origem,origem_campanha,criado_em)
      select id,property_id,fase,tipo,coalesce(ordem,0),caminho,sha256,tamanho,mime,created_by,campaign_id,created_at
      from jsonb_to_recordset($1::jsonb) as x(id uuid,property_id uuid,fase text,tipo text,ordem integer,caminho text,
        sha256 text,tamanho bigint,mime text,created_by uuid,campaign_id uuid,created_at timestamptz) on conflict(id) do nothing`,
      [JSON.stringify(midias)],
    );
    const pares = await destino.query(
      `select count(*)::int n from public.crm_mkt_arquivos a
      join jsonb_to_recordset($1::jsonb) as x(id uuid,property_id uuid,sha256 text,tamanho bigint)
      on (a.id,a.pauta_id,a.sha256,a.tamanho)=(x.id,x.property_id,x.sha256,x.tamanho)`,
      [JSON.stringify(midias)],
    );
    if (pares.rows[0].n !== midias.length) throw new Error("Divergência entre mídia de origem e destino.");
    // Somente os pedidos que a origem ainda aguardava. O catálogo público e
    // as regras de comprovação de propriedade continuam sob a decisão da equipe.
    await destino.query(`with recuperadas as (
      update public.properties p set marketing_status='aguardando_aprovacao',marketing_enviado_em=m.alterada_em
      from public.crm_mkt_pautas m
      where m.property_id=p.id and m.situacao_origem='aguardando_aprovacao' and p.marketing_status is null
        and not exists(select 1 from public.imovel_fluxo_eventos e where e.property_id=p.id)
        and not exists(select 1 from public.audit_log l where l.property_id=p.id and l.acao='migracao_fila_marketing_imobiliaria')
      returning p.id
    ) insert into public.audit_log(acao,entidade,entidade_id,property_id)
      select 'migracao_fila_marketing_imobiliaria','properties',id,id from recuperadas`);
    await destino.query("commit");
    return {
      pautas: p.rowCount,
      pecas: c.rowCount,
      arquivos: m.rowCount,
      fontes: snapshot.campanhas.length,
      verificados: pares.rows[0].n,
    };
  } catch (e) {
    await destino.query("rollback");
    throw e;
  }
}
