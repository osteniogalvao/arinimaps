import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { sendEmail, emailDoProfile } from "@/lib/notify";
import { buscarEVincularPois } from "@/lib/overpass";
import { casarDemandas } from "@/lib/demandas";
import { setoresDe } from "@/lib/setores";
import { somenteLeituraEquipe } from "@/lib/seguranca/equipe";
import { mfaPendente } from "@/lib/authz";
import { CAMPOS_REVISAO, CAMPOS_REVISAO_CARACTERISTICAS, CAMPO_REVISAO_LABEL, valorRevisao } from "@/lib/imovel/revisao";
import { urlDoSite } from "@/lib/compartilhar";

async function emailDoAnunciante(propertyId: string): Promise<string | null> {
  const admin = supabaseAdmin();
  const { data: p } = await admin.from("properties").select("owner_id, partner_id").eq("id", propertyId).single();
  if (!p) return null;
  if (p.owner_id) {
    const { data: o } = await admin.from("owners").select("profile_id").eq("id", p.owner_id).single();
    if (o) return emailDoProfile(o.profile_id);
  }
  if (p.partner_id) {
    const { data: pa } = await admin.from("partners").select("profile_id").eq("id", p.partner_id).single();
    if (pa) return emailDoProfile(pa.profile_id);
  }
  return null;
}

/** Troca o erro técnico do banco por uma frase que a equipe entende. */
function mensagemSimples(msg: string): string {
  const t = /Transição de status inválida: (\w+) → (\w+)/.exec(msg);
  if (t) return "Este passo não vale para a situação atual do imóvel. Atualize a página e escolha uma das opções mostradas.";
  return msg;
}

/** Aprova o vínculo de propriedade do anúncio (proprietário), criando-o se faltar. Devolve erro em texto simples. */
async function aprovarVinculo(propertyId: string, ator: string): Promise<string | null> {
  const admin = supabaseAdmin();
  const { data: im } = await admin.from("properties").select("owner_id").eq("id", propertyId).single();
  if (!im?.owner_id) return null; // parceiro/corretor: a autorização do proprietário já é conferida acima
  let { data: c } = await admin.from("propriedade_claims").select("id, estado, revisao").eq("anuncio_id", propertyId).maybeSingle();
  if (c?.estado === "APROVADA") return null;
  if (c?.estado === "REPROVADA")
    return "A verificação de propriedade deste imóvel foi recusada antes (outra pessoa pediu o mesmo imóvel). Confira em Cadastros > Verificações.";
  if (!c) {
    const { data: o } = await admin.from("owners").select("profile_id").eq("id", im.owner_id).single();
    const { data: chaves } = await admin.rpc("claim_chaves_anuncio", { p_id: propertyId });
    const ins = await admin.from("propriedade_claims")
      .insert({ titular_id: o?.profile_id, anuncio_id: propertyId, chaves: chaves ?? [], estado: "EM_ANALISE" })
      .select("id, estado, revisao").single();
    if (ins.error || !ins.data) return "Não foi possível registrar a verificação de propriedade. Tente de novo.";
    c = ins.data;
  }
  const { error } = await admin.rpc("claim_decidir", {
    p_id: c.id, p_revisao: c.revisao, p_estado: "APROVADA", p_motivo: "Aprovada junto com o anúncio (matrícula conferida).", p_ator: ator,
  });
  if (error) {
    if (/comprovante/i.test(error.message)) return "Falta o documento do imóvel (matrícula ou escritura). Peça ao anunciante em \"Pedir complemento\".";
    return "Não foi possível confirmar o dono deste imóvel. Atualize a página e tente de novo; se continuar, veja Cadastros > Verificações.";
  }
  return null;
}

// "complementar" (Fluxograma §7) é o mesmo status `correcao`, com pendência
// de dados em vez de erro: o anunciante vê "Aguardando complemento".
const ACOES_IMOVEL = ["em_analise", "aprovado", "correcao", "complementar", "reprovado", "publicado", "suspenso"];

// Decisões da Arini sobre imóveis e cadastros (parceiro/proprietário).
export async function POST(request: Request) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });

  const admin = supabaseAdmin();
  const { data: profile } = await admin.from("profiles").select("role, setores, ativo, equipe_acesso").eq("user_id", user.id).single();
  const daEquipe = !!profile && profile.ativo === true && ["admin_central", "analista_arini"].includes(profile.role);
  if (!daEquipe || somenteLeituraEquipe(profile) || await mfaPendente(supabase, daEquipe)) {
    return NextResponse.json({ error: "A decisão exige acesso operacional da equipe." }, { status: 403 });
  }
  const { alvo, id, acao, motivo } = await request.json().catch(() => ({}));
  const setores = setoresDe(profile.role, profile.setores as string[] | null);
  const aprovaCaptacao = alvo === "imovel" && setores.includes("administrativo")
    && ["em_analise", "aprovado", "correcao", "complementar", "reprovado"].includes(acao);
  if (!setores.includes("operacoes") && !aprovaCaptacao) {
    return NextResponse.json({ error: "Seu setor não pode executar esta decisão." }, { status: 403 });
  }

  // ---------- imóveis ----------
  if (alvo === "imovel") {
    if (!ACOES_IMOVEL.includes(acao)) {
      return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }
    const { data: antes } = await admin.from("properties").select("id, codigo, status, partner_id, modalidade, parent_property_id").eq("id", id).single();
    if (!antes) return NextResponse.json({ error: "Imóvel não encontrado." }, { status: 404 });
    if (!setores.includes("operacoes") && !["pendente", "em_analise"].includes(antes.status)) {
      return NextResponse.json({ error: "A Gerência decide na etapa de captação." }, { status: 409 });
    }

    // Comprovação de propriedade: nada é aprovado nem publicado sem a Arini
    // ter conferido a matrícula (e, em imóvel de parceiro, a autorização do
    // proprietário). Regra do Carlos: o site não publica imóvel sem prova.
    // Fluxo captação → marketing → aprovação (0157): quando a Diretoria liga
    // "publicação exige marketing", só publica com o material aprovado.
    if (acao === "publicado") {
      const { data: regra } = await admin.from("settings").select("valor").eq("chave", "publicacao_exige_marketing").maybeSingle();
      if (regra && (regra.valor === true || regra.valor === "true")) {
        const { data: mk, error: errMk } = await admin.from("properties").select("marketing_status").eq("id", id).maybeSingle();
        if (!errMk && mk && mk.marketing_status !== "aprovado") {
          return NextResponse.json({
            error: "A Diretoria ainda não aprovou o material de divulgação deste imóvel (Marketing > Imóveis para divulgar).",
          }, { status: 409 });
        }
      }
    }

    if (["aprovado", "publicado"].includes(acao)) {
      const { data: conferidos } = await admin.from("property_documents")
        .select("tipo").in("property_id", antes.modalidade==="leilao" && antes.parent_property_id ? [id,antes.parent_property_id] : [id]).eq("verificado", true).is("substituido_por", null); // só a versão vigente (5.8)
      const tipos = new Set((conferidos ?? []).map((d) => d.tipo));
      // leilão se sustenta no edital; venda comum, na matrícula (e na
      // autorização do proprietário quando quem anuncia é parceiro)
      const faltam = (antes.modalidade === "leilao"
        ? [!tipos.has("edital") && !tipos.has("autorizacao") && "a autorização deste leilão conferida (edital, ordem judicial ou contrato com o comitente)"]
        : [
            !tipos.has("matricula") && "a matrícula (ou escritura) conferida",
            antes.partner_id && !tipos.has("autorizacao") && "a autorização do proprietário conferida",
          ]
      ).filter(Boolean);
      if (faltam.length) {
        return NextResponse.json({
          error: `Não dá para ${acao === "aprovado" ? "aprovar" : "publicar"} ainda: falta ${faltam.join(" e ")}. ` +
            "Abra o documento em Documentos, confira e clique em \"marcar como conferido\".",
        }, { status: 400 });
      }
    }

    // Verificação de propriedade (0091): o banco não deixa aprovar/publicar imóvel de proprietário
    // sem o vínculo aprovado, que ficava numa segunda fila escondida (Cadastros > Verificações).
    // Carlos, 02/12/2026: "aparece sempre essa mensagem". Aqui a matrícula já foi conferida
    // (checagem acima), então a própria aprovação da Matriz aprova também o vínculo.
    if (["aprovado", "publicado"].includes(acao)) {
      const erroVinculo = await aprovarVinculo(id, user.id);
      if (erroVinculo) return NextResponse.json({ error: erroVinculo }, { status: 409 });
    }

    const statusNovo = acao === "complementar" ? "correcao" : acao;
    const { error } = await admin
      .from("properties")
      .update({
        status: statusNovo,
        motivo_correcao: ["correcao", "complementar", "reprovado"].includes(acao) ? motivo || null : null,
        pendencia_tipo: acao === "correcao" ? "correcao" : acao === "complementar" ? "complemento" : null,
      })
      .eq("id", id);
    if (error) return NextResponse.json({ error: mensagemSimples(error.message) }, { status: 400 });

    // §3: aprovar é o ato da Matriz que valida a divisa — se a versão atual
    // ainda está "informada pelo usuário", passa a validada. Nunca derruba a decisão.
    if (acao === "aprovado") {
      const { data: versaoAtual } = await admin.from("property_geometry_versions").select("id, situacao")
        .eq("property_id", id).neq("situacao", "substituida").order("versao", { ascending: false }).limit(1).maybeSingle();
      if (versaoAtual && versaoAtual.situacao !== "validada") {
        const { data: vid, error: vErro } = await admin.rpc("fn_validar_geometria", {
          p_property_id: id, p_user_id: user.id, p_motivo: "Validada na aprovação do anúncio",
        });
        if (vErro) console.error("fn_validar_geometria na aprovação falhou:", vErro.message);
        else await logAudit({
          user_id: user.id, acao: "geometria_validada", entidade: "property_geometry_versions",
          entidade_id: (vid as string | null) ?? null, property_id: id, dados_depois: { motivo: "aprovação do anúncio" },
        });
      }
    }

    if (acao === "publicado") {
      // apresentação 3D fica disponível na hora; vídeo/OG vão para a fila do worker.
      // Idempotente: republicar não duplica apresentação nem job (a migration 0063
      // cria o unique (property_id, tipo); a checagem abaixo vale antes dela também).
      const { data: existentes } = await admin.from("presentations").select("tipo, status").eq("property_id", id);
      const temTour = (existentes ?? []).some((p) => p.tipo === "tour3d");
      const video = (existentes ?? []).find((p) => p.tipo === "video");
      const novas = [
        ...(temTour ? [] : [{ property_id: id, tipo: "tour3d", status: "pronto", output_path: `/imovel/${antes.codigo}/tour` }]),
        ...(video ? [] : [{ property_id: id, tipo: "video", status: "pendente" }]),
      ];
      if (novas.length) await admin.from("presentations").insert(novas);
      // vídeo que falhou volta para a fila; o que já está pronto ou em andamento fica como está
      if (video?.status === "erro") {
        await admin.from("presentations").update({ status: "pendente", erro: null }).eq("property_id", id).eq("tipo", "video");
      }
      const { data: jobsAbertos } = await admin.from("jobs").select("tipo")
        .in("tipo", ["render_video", "screenshot_og"]).in("status", ["pendente", "processando"])
        .eq("payload->>property_id", id);
      const abertos = new Set((jobsAbertos ?? []).map((j) => j.tipo));
      const novosJobs = [
        ...(!abertos.has("render_video") && video?.status !== "pronto"
          ? [{ tipo: "render_video", payload: { property_id: id, codigo: antes.codigo } }] : []),
        ...(!abertos.has("screenshot_og") ? [{ tipo: "screenshot_og", payload: { property_id: id, codigo: antes.codigo } }] : []),
      ];
      if (novosJobs.length) await admin.from("jobs").insert(novosJobs);
      // POIs: tenta agora (Overpass com cache); se falhar vira job
      buscarEVincularPois(id).catch(() => undefined);
      // 5.16: demandas abertas que casam com o imóvel viram tarefa do Comercial
      void casarDemandas(id);
    }

    // avisa o anunciante nas decisões que mudam a vida dele
    const mensagens: Record<string, string> = {
      aprovado: "Seu imóvel foi APROVADO pela Arini e será publicado em breve.",
      publicado: `Seu imóvel está PUBLICADO no mapa: ${urlDoSite()}/imovel/${antes.codigo}`,
      correcao: `A Arini pediu correções no seu imóvel: ${motivo ?? "veja o painel"}. Acesse ${urlDoSite()}/painel`,
      complementar: `A Arini pediu informações complementares: ${motivo ?? "veja o painel"}. Acesse ${urlDoSite()}/painel`,
      reprovado: `Seu imóvel não foi aprovado. Motivo: ${motivo ?? "entre em contato com a Arini"}.`,
    };
    if (mensagens[acao]) {
      emailDoAnunciante(id).then((to) =>
        sendEmail(to, `ARINI — imóvel ${antes.codigo}`, mensagens[acao])
      ).catch(() => undefined);
    }

    await logAudit({
      user_id: user.id,
      acao: `imovel_${acao}`,
      entidade: "properties",
      entidade_id: id,
      property_id: id,
      dados_antes: { status: antes.status },
      dados_depois: { status: statusNovo, pendencia_tipo: acao === "complementar" ? "complemento" : acao === "correcao" ? "correcao" : null, motivo },
    });
    return NextResponse.json({ ok: true });
  }

  // ---------- alteração de anúncio publicado (Fluxograma §9) ----------
  // O imóvel fica publicado o tempo todo; aprovar aplica os campos propostos.
  if (alvo === "revisao") {
    if (!["aprovar", "rejeitar"].includes(acao)) {
      return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }
    const { data: rev } = await admin.from("property_revisions")
      .select("id, property_id, versao, status, dados, dados_anteriores, created_by")
      .eq("id", id).maybeSingle();
    if (!rev) return NextResponse.json({ error: "Alteração não encontrada." }, { status: 404 });
    if (rev.status !== "pendente") return NextResponse.json({ error: "Esta alteração já foi decidida." }, { status: 409 });
    const { data: prop } = await admin.from("properties").select("id, codigo, titulo").eq("id", rev.property_id).single();
    if (!prop) return NextResponse.json({ error: "Imóvel não encontrado." }, { status: 404 });

    const agora = new Date().toISOString();
    const dados = (rev.dados ?? {}) as Record<string, unknown>;
    if (acao === "aprovar") {
      // só os campos permitidos entram em properties
      const patch: Record<string, unknown> = {};
      for (const c of CAMPOS_REVISAO) if (c in dados) patch[c] = dados[c];
      // tour virtual (item 9) mora em `caracteristicas`: mescla sem apagar o resto
      const extras = CAMPOS_REVISAO_CARACTERISTICAS.filter((c) => c in dados);
      if (extras.length) {
        const { data: atualC } = await admin.from("properties").select("caracteristicas").eq("id", prop.id).single();
        const carac = { ...((atualC?.caracteristicas ?? {}) as Record<string, unknown>) };
        for (const c of extras) {
          if (dados[c] == null || dados[c] === "") delete carac[c];
          else carac[c] = dados[c];
        }
        patch.caracteristicas = carac;
      }
      if (!Object.keys(patch).length) return NextResponse.json({ error: "A proposta não tem campos aplicáveis." }, { status: 400 });
      const { data: antesProp } = await admin.from("properties").select(CAMPOS_REVISAO.join(", ")).eq("id", prop.id).single();
      const { error: upErro } = await admin.from("properties").update(patch).eq("id", prop.id);
      if (upErro) return NextResponse.json({ error: upErro.message }, { status: 400 });
      const { data: decidida, error: erroDecisao } = await admin.from("property_revisions")
        .update({ status: "aprovada", revisada_por: user.id, revisada_em: agora })
        .eq("id", rev.id).eq("status","pendente").select("id").maybeSingle();
      if (erroDecisao || !decidida) return NextResponse.json({error:"Não foi possível confirmar a revisão."},{status:409});
      await logAudit({
        user_id: user.id, acao: "revisao_aprovada", entidade: "property_revisions", entidade_id: rev.id,
        property_id: prop.id, dados_antes: antesProp ?? rev.dados_anteriores, dados_depois: { versao: rev.versao, ...patch },
      });
    } else {
      const { data: decidida, error: erroDecisao } = await admin.from("property_revisions")
        .update({ status: "rejeitada", motivo: motivo || null, revisada_por: user.id, revisada_em: agora })
        .eq("id", rev.id).eq("status","pendente").select("id").maybeSingle();
      if (erroDecisao || !decidida) return NextResponse.json({error:"Não foi possível confirmar a revisão."},{status:409});
      await logAudit({
        user_id: user.id, acao: "revisao_rejeitada", entidade: "property_revisions", entidade_id: rev.id,
        property_id: prop.id, dados_antes: { versao: rev.versao, dados }, dados_depois: { motivo },
      });
    }

    const resumo = Object.keys(dados)
      .map((c) => `${CAMPO_REVISAO_LABEL[c as keyof typeof CAMPO_REVISAO_LABEL] ?? c}: ${valorRevisao(c, dados[c])}`)
      .join("\n");
    const texto = acao === "aprovar"
      ? `Sua alteração foi aplicada ao anúncio ${prop.codigo} (${prop.titulo}).\n\n${resumo}\n\nVeja: ${urlDoSite()}/imovel/${prop.codigo}`
      : `A Arini não aplicou a alteração proposta no anúncio ${prop.codigo}. Motivo: ${motivo || "entre em contato com a Arini"}.\n\nO anúncio continua publicado como estava.`;
    emailDoAnunciante(prop.id).then((to) =>
      sendEmail(to, `ARINI — alteração do anúncio ${prop.codigo}`, texto)
    ).catch(() => undefined);

    return NextResponse.json({ ok: true });
  }

  // ---------- cadastros (parceiro / proprietário) ----------
  if (alvo === "partner" || alvo === "owner") {
    const tabela = alvo === "partner" ? "partners" : "owners";
    if (!["aprovado", "ativo", "pendente", "reprovado", "suspenso", "em_analise"].includes(acao)) {
      return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }
    const { data: antes } = await admin.from(tabela).select("id, status").eq("id", id).single();
    if (!antes) return NextResponse.json({ error: "Cadastro não encontrado." }, { status: 404 });

    const { error } = await admin
      .from(tabela)
      .update({ status: acao, motivo_pendencia: acao === "pendente" ? motivo || null : null })
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    await logAudit({
      user_id: user.id,
      acao: `${alvo}_${acao}`,
      entidade: tabela,
      entidade_id: id,
      dados_antes: { status: antes.status },
      dados_depois: { status: acao, motivo },
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Alvo inválido." }, { status: 400 });
}
