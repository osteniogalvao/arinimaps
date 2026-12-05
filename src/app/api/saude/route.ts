import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { iaConfigurada } from "@/lib/ia/config";

/**
 * GET /api/saude — o sistema está de pé? (roadmap 1.10)
 *
 * Para o monitor externo (Uptime Kuma na VPS, Better Stack, UptimeRobot…)
 * chamar a cada 1 minuto. Responde 200 quando o essencial funciona e 503
 * quando o banco ou o armazenamento caíram — o monitor só olha o código.
 *
 * Sem token: só `{ ok }` (não entrega a anatomia do sistema a quem passa).
 * Com `?token=` ou cabeçalho `x-saude-token` igual a SAUDE_TOKEN: o detalhe de
 * cada componente, com o tempo de resposta — é o que o worker usa para avisar.
 *
 * Componentes:
 *  - banco: consulta simples (crítico);
 *  - armazenamento: lista o bucket de mídia (crítico);
 *  - tiles: gera um tile do CAR na região piloto;
 *  - worker: fila parada há mais de 30 min = worker caído;
 *  - fontes: quantas fontes oficiais estão instáveis (3 falhas seguidas);
 *  - ia: chave configurada (aviso, não falha).
 */
export const dynamic = "force-dynamic";

type Item = { ok: boolean; ms?: number; detalhe?: string };

async function medir(fn: () => Promise<string | void>): Promise<Item> {
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const detalhe = await Promise.race([
      fn(),
      new Promise<never>((_, falha) => { timer = setTimeout(() => falha(new Error("sem resposta em 8 s")), 8000); }),
    ]);
    return { ok: true, ms: Date.now() - t0, ...(detalhe ? { detalhe } : {}) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, detalhe: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

async function verificarComponentes() {
  const admin = supabaseAdmin();
  const [banco, armazenamento, tiles, worker, fontes] = await Promise.all([
    medir(async () => {
      const { error } = await admin.from("settings").select("chave").limit(1);
      if (error) throw new Error(error.message);
    }),
    medir(async () => {
      const { error } = await admin.storage.from("media").list("", { limit: 1 });
      if (error) throw new Error(error.message);
    }),
    medir(async () => {
      const { error } = await admin.rpc("fn_tile_car", { z: 12, x: 1476, y: 2277 });
      if (error) throw new Error(error.message);
    }),
    medir(async () => {
      const corte = new Date(Date.now() - 30 * 60_000).toISOString();
      const [pendentes, processando] = await Promise.all([
        admin.from("jobs").select("id", { count: "exact", head: true }).eq("status", "pendente").lt("created_at", corte),
        admin.from("jobs").select("id", { count: "exact", head: true }).eq("status", "processando").lt("updated_at", corte),
      ]);
      if (pendentes.error) throw new Error(pendentes.error.message);
      if (processando.error) throw new Error(processando.error.message);
      if (processando.count) throw new Error(`${processando.count} tarefa(s) em processamento sem atualização há mais de 30 min.`);
      if (!pendentes.count) return;
      const progresso = await admin.from("jobs").select("id").in("status", ["processando", "concluido", "erro"])
        .gte("updated_at", corte).limit(1);
      if (progresso.error) throw new Error(progresso.error.message);
      const espera = `${pendentes.count} tarefa(s) aguardam há mais de 30 min.`;
      if (!progresso.data?.length) throw new Error(`${espera} Nenhuma atividade recente do worker.`);
      return `${espera} Worker com atividade recente.`;
    }),
    medir(async () => {
      // situação mantida pelo job verificar_fontes (3 falhas seguidas = instável)
      const { data, error } = await admin.from("fontes_externas").select("nome, situacao, sonda_url").eq("ativa", true);
      if (error) throw new Error("Falha ao consultar a saúde das fontes.");
      const fontesAtivas = data ?? [];
      const instaveis = fontesAtivas.filter((f) => f.situacao === "instavel");
      const semVerificacao = fontesAtivas.filter((f) => f.situacao === "sem_verificacao");
      const detalhes = [];
      if (instaveis.length) detalhes.push(`Instáveis (${instaveis.length}): ${instaveis.map((f) => f.nome).join(", ")}`);
      if (semVerificacao.length) {
        const nomes = semVerificacao.map((f) => f.sonda_url ? f.nome : f.nome + " (sem sonda)");
        detalhes.push(`Sem verificação (${nomes.length}): ${nomes.join(", ")}`);
      }
      const detalhe = detalhes.join(". ");
      if (instaveis.length) throw new Error(detalhe);
      return detalhe;
    }),
  ]);
  const ia: Item = { ok: true, detalhe: iaConfigurada() ? "chave configurada" : "sem ANTHROPIC_API_KEY (assistente desligado)" };

  return { ok: banco.ok && armazenamento.ok, em: new Date().toISOString(), componentes: { banco, armazenamento, tiles, worker, fontes, ia } };
}

// Monitores e visitantes compartilham a mesma sondagem, inclusive durante a consulta.
// Só a resposta ao token da operação contém o diagnóstico detalhado.
let sondagem: { ate: number; resposta: ReturnType<typeof verificarComponentes> } | undefined;
export async function GET(request: Request) {
  if (!sondagem || sondagem.ate <= Date.now()) {
    sondagem = { ate: Date.now() + 15_000, resposta: verificarComponentes() };
  }
  const relatorio = await sondagem.resposta;
  const url = new URL(request.url);
  const token = request.headers.get("x-saude-token") ?? url.searchParams.get("token");
  const detalhado = !!process.env.SAUDE_TOKEN && token === process.env.SAUDE_TOKEN;
  return NextResponse.json(
    detalhado ? relatorio : { ok: relatorio.ok },
    { status: relatorio.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
