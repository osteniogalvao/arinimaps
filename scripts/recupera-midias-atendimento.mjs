// Preflight: node scripts/recupera-midias-atendimento.mjs --desde=2026-12-03
// Para recuperar, use --aplicar e ARINI_COOKIE_ATENDIMENTO com uma sessão da equipe
// no site de produção. O cookie não é gravado nem exibido pelo script.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const sqlCli = fileURLToPath(new URL("./sql.mjs", import.meta.url));
const origem = "https://arinibrasil.com.br";

function consultar(sql) {
  const resultado = execFileSync(process.execPath, [sqlCli, sql], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(resultado);
}

const temObjeto = `exists (
  select 1 from storage.objects o
  where o.bucket_id = 'docs'
    and split_part(o.name, '/', 1) = 'whatsapp'
    and split_part(o.name, '/', 3) = m.id::text
    and ((split_part(o.name, '/', 2) = 'midia' and split_part(o.name, '/', 4) <> '')
      or o.name = 'whatsapp/midia-indices/' || m.id::text || '/v1.json')
    and (o.metadata->>'size')::bigint > 0
)`;

async function executar() {
  const { values } = parseArgs({ options: {
    desde: { type: "string" },
    limite: { type: "string", default: "10" },
    aplicar: { type: "boolean", default: false },
  } });
  const { desde, aplicar } = values;
  const limite = Number(values.limite);
  const dia = new Date(desde + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde ?? "") || !Number.isFinite(dia.getTime()) || dia.toISOString().slice(0, 10) !== desde) {
    throw new Error("Informe --desde=AAAA-MM-DD. O início do dia é no horário de São Paulo.");
  }
  if (!Number.isInteger(limite) || limite < 1 || limite > 100) throw new Error("--limite deve ser um inteiro entre 1 e 100.");
  if (aplicar && !process.env.ARINI_COOKIE_ATENDIMENTO) throw new Error("A recuperação exige uma sessão em ARINI_COOKIE_ATENDIMENTO.");

  const [bucket] = consultar("select public from storage.buckets where id = 'docs'");
  if (bucket?.public !== false) throw new Error("O bucket privado docs precisa estar disponível.");

  const pendentes = consultar(`
    select m.id, m.tipo, count(*) over()::int as total
    from public.whatsapp_mensagens m
    where m.direcao = 'entrada' and coalesce(m.canal, 'whatsapp') = 'whatsapp'
      and m.tipo in ('image', 'audio', 'video', 'document', 'sticker')
      and m.conversa_id is not null and m.wa_id is not null
      and m.created_at >= date '${desde}'::timestamp at time zone 'America/Sao_Paulo'
      and not ${temObjeto}
    order by m.created_at, m.id limit ${limite}`);
  const porTipo = {};
  for (const { tipo } of pendentes) porTipo[tipo] = (porTipo[tipo] ?? 0) + 1;
  console.log(JSON.stringify({ pendentes: pendentes[0]?.total ?? 0, nesteLote: pendentes.length, porTipo }));
  if (!aplicar || !pendentes.length) return;

  // Em HEAD, o Next executa o mesmo GET autenticado que já copia a mídia na
  // conversa. O corpo do arquivo permanece no servidor da aplicação.
  const respostas = {};
  for (const { id } of pendentes) {
    let situacao = "sem_resposta";
    try {
      const resposta = await fetch(`${origem}/api/admin/atendimento/midia/${id}`, {
        method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(125_000),
        headers: { Cookie: process.env.ARINI_COOKIE_ATENDIMENTO, "Cache-Control": "no-cache" },
      });
      situacao = String(resposta.status);
    } catch { /* A confirmação abaixo também cobre um timeout após a cópia. */ }
    respostas[situacao] = (respostas[situacao] ?? 0) + 1;
  }

  // O GET pode entregar o arquivo da Evolution mesmo quando o upload falha.
  // Conta somente os objetos não vazios do lote original após a tentativa.
  const ids = pendentes.map(({ id }) => `'${id}'::uuid`).join(",");
  const [fim] = consultar(`select count(*)::int as guardadas from public.whatsapp_mensagens m
    where m.id in (${ids}) and ${temObjeto}`);
  const faltantes = pendentes.length - fim.guardadas;
  console.log(JSON.stringify({ respostas, guardadas: fim.guardadas, faltantes }));
  if (faltantes) process.exitCode = 1;
}

executar().catch((erro) => {
  // Erros do processo SQL podem conter texto da consulta, inclusive IDs.
  console.error(erro.cmd ? "Falha ao consultar o banco configurado em scripts/sql.mjs." : erro.message);
  process.exitCode = 1;
});
