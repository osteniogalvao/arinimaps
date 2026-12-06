import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { temSetor, type Ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { notificar } from "@/lib/notificacoes";
import { apagarWhatsapp, MetaErro, provedorWhatsapp, whatsappConfigurado } from "@/lib/meta";
import { canalDoContato, contatoSocial, enviarPeloCanal, mensagensSociaisConfiguradas } from "@/lib/meta-mensagens";
import { limitar, respostaLimite } from "@/lib/seguranca/limite";
import { setoresDe, type SetorId } from "@/lib/setores";
import { atorAtendimento,
  canalDoContatoRotulo, contatoRotulo, crmAutomatico, eventoAtendimento, falta0156, nomeSetor, papelAtendimento, podeTriar, podeVer, PRIORIDADES, SETORES_ATENDIMENTO,
  type Conversa,
} from "@/lib/atendimento";
import { textoSemEnderecoDoAnexo } from "@/lib/atendimento-anexos-legado";
import { iaConfigurada } from "@/lib/ia/config";
import { copiloto, type LinhaConversa } from "@/lib/ia/copiloto";

/**
 * Uma conversa do Atendimento (migration 0156).
 *   GET  → conversa, mensagens, histórico, equipe, respostas prontas
 *   POST { acao: "responder", texto }
 *        { acao: "transferir", setor (""=caixa central), responsavel?, motivo? }   (triagem também)
 *        { acao: "assumir" } · { acao: "devolver", motivo? } · { acao: "resolver" } · { acao: "reabrir" } · { acao: "pendente" }
 *        { acao: "nota", texto } · { acao: "etiquetas", etiquetas: string[] }
 *        { acao: "criar_lead", codigo_imovel, rodizio?: boolean }      (Comercial)
 *        { acao: "abrir_crm", pipeline_id, titulo? }                     (funil do setor)
 *        { acao: "apagar", mensagem_id }        (apaga para todos uma mensagem nossa, até 48 h)
 *        { acao: "adiar", ate: ISO | "" }        (some das filas até a data ou até o cliente escrever; "" tira)
 *   0185 (o que o atendimento da Arini Negócios tinha):
 *        { acao: "prioridade", valor } · { acao: "participantes", ids: uuid[] } · { acao: "silenciar", sim }
 *        { acao: "nao_lida" } · { acao: "nota_contato", texto } · { acao: "remover_nota_contato", nota_id }
 *        { acao: "bloquear", motivo? } · { acao: "desbloquear" } · { acao: "copiloto", modo: "sugerir" | "resumir" } → { texto }
 *   Nota interna com @Nome avisa a pessoa citada; resposta leva a assinatura do atendente quando ele ligou.
 */
class Erro extends Error { constructor(public msg: string, public status = 400) { super(msg); } }
const UUID = /^[0-9a-f-]{36}$/i;

async function carregar(id: string, a: Ator | null) {
  if (!a?.ehArini) throw new Erro("Restrito à equipe.", 403);
  if (!UUID.test(id)) throw new Erro("Conversa inválida.", 404);
  const { data, error } = await supabaseAdmin().from("atendimento_conversas").select("*").eq("id", id).maybeSingle();
  if (error) throw new Erro(falta0156(error.message) ? "Falta rodar a migration 0156 (Atendimento)." : "Falha ao carregar a conversa.", 503);
  if (!data) throw new Erro("Conversa não encontrada.", 404);
  const papel = await papelAtendimento(a);
  const c = data as Conversa;
  if (!podeVer(a, papel, c)) throw new Erro("Esta conversa é de outra fila.", 403);
  return { c: { ...c, ultimo_texto: textoSemEnderecoDoAnexo(c.ultimo_texto) }, papel };
}

function resposta(e: unknown) {
  if (e instanceof Erro) return NextResponse.json({ error: e.msg }, { status: e.status });
  if (e instanceof MetaErro) return NextResponse.json({ error: e.mensagem }, { status: 400 });
  console.error("atendimento:", e);
  return NextResponse.json({ error: "Falha inesperada." }, { status: 500 });
}

const PAGINA = 300;
const CABECALHOS_PRIVADOS = { headers: { "Cache-Control": "private, no-store" } };
const DATA_CURSOR = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;
const UUID_CURSOR = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function mensagensDaConversa(conversa: string, cursor: string | null) {
  let consulta = supabaseAdmin().from("atendimento_historico_mensagens").select("id, wa_id, direcao, tipo, texto, status, erro, enviado_por, created_at, editada_em, origem_dispositivo, copia_dispositivo_id")
    .eq("conversa_id", conversa).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGINA + 1);
  if (cursor !== null) {
    const [fila, data, id, ...extras] = cursor.split("|");
    if (fila !== conversa || extras.length || !UUID_CURSOR.test(id ?? "") || !DATA_CURSOR.test(data ?? "") ||
        !Number.isFinite(Date.parse(data)) || !new Date(data.slice(0, 10)).toISOString().startsWith(data.slice(0, 10))) {
      throw new Erro("Cursor de mensagens inválido.", 400);
    }
    consulta = consulta.or(`created_at.lt.${data},and(created_at.eq.${data},id.lt.${id})`);
  }
  const { data, error } = await consulta;
  if (error) throw new Erro("Não foi possível carregar as mensagens.", 503);
  const linhas = data ?? [];
  const pagina = linhas.slice(0, PAGINA);
  const ultima = pagina.at(-1);
  return {
    mensagens: pagina.reverse().map(({wa_id,...m}) => ({ ...m, tem_id_provedor: !!wa_id, texto: textoSemEnderecoDoAnexo(m.texto) })),
    cursor_anterior: linhas.length > PAGINA && ultima ? [conversa, ultima.created_at, ultima.id].join("|") : null,
  };
}

export async function GET(request: Request, ctx: RouteContext<"/api/admin/atendimento/[id]">) {
  try {
    const a = await atorAtendimento();
    const { id } = await ctx.params;
    const { c, papel } = await carregar(id, a);
    const cursor = new URL(request.url).searchParams.get("antes");
    if (cursor !== null) return NextResponse.json(await mensagensDaConversa(c.id, cursor), CABECALHOS_PRIVADOS);
    const admin = supabaseAdmin();
    const [msgs, evs, equipe, respostas, opp, item, perfil] = await Promise.all([
      mensagensDaConversa(c.id, null),
      admin.from("atendimento_eventos").select("id, acao, de_setor, para_setor, de_user, para_user, texto, autor, created_at, editada_em")
        .eq("conversa_id", c.id).order("created_at", { ascending: false }).limit(200),
      admin.from("profiles").select("user_id, nome, role, setores").in("role", ["admin_central", "analista_arini"]).eq("ativo", true).order("nome"),
      admin.from("atendimento_respostas").select("id, atalho, titulo, texto, setor").order("atalho"),
      c.opportunity_id ? admin.from("opportunities").select("id, codigo, etapa").eq("id", c.opportunity_id).maybeSingle() : Promise.resolve({ data: null }),
      c.crm_item_id ? admin.from("crm_itens").select("id, codigo, titulo, status").eq("id", c.crm_item_id).maybeSingle() : Promise.resolve({ data: null }),
      c.perfil_user_id ? admin.from("profiles").select("user_id, nome, role").eq("user_id", c.perfil_user_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    // 0185: notas do contato, bloqueio e assinatura de quem está atendendo (antes da migration voltam vazios)
    const [apps, notasContato, bloqueio, meuAtendente, catalogo] = await Promise.all([
      admin.from("atendimento_apps_painel").select("id,nome").eq("ativo",true).order("nome"),
      admin.from("atendimento_contato_notas").select("id, texto, autor, created_at").eq("telefone", c.telefone).order("created_at", { ascending: false }).limit(30),
      admin.from("atendimento_bloqueados").select("motivo, created_at").eq("telefone", c.telefone).maybeSingle(),
      admin.from("atendimento_atendentes").select("disponibilidade, assinatura, assinar").eq("user_id", a!.userId).maybeSingle(),
      admin.from("atendimento_etiquetas").select("nome, cor").order("nome"),
    ]);
    const pipelines = c.setor
      ? (await admin.from("crm_pipelines").select("id, nome").eq("setor", c.setor).order("nome")).data ?? []
      : [];
    if (c.nao_lidas && !a?.somenteLeitura) await admin.from("atendimento_conversas").update({ nao_lidas: 0 }).eq("id", c.id);
    const contato = perfil.data ? { ...perfil.data,
      email: (await admin.auth.admin.getUserById(perfil.data.user_id)).data.user?.email ?? null,
    } : null;
    const pessoas = (equipe.data ?? []).map((p) => ({ user_id: p.user_id as string, nome: (p.nome as string) || "Sem nome", setores: setoresDe(p.role as string, p.setores as string[] | null) }));
    return NextResponse.json({
      conversa: c, papel, eu: a!.userId, configurado: c.telefone.startsWith("wa:") ? !!await (await import("@/lib/whatsapp/linhas")).obterLinha(c.telefone.split(":")[1]) : /^(email|sms|api):/.test(c.telefone)
        ? await (await import("@/lib/atendimento-canais-externos")).canalExternoDisponivel(c.telefone)
        : contatoSocial(c.telefone) ? mensagensSociaisConfiguradas() : whatsappConfigurado(),
      apps:apps.data??[], ...msgs, eventos: (evs.data ?? []).reverse(),
      equipe: pessoas,
      respostas: (respostas.data ?? []).filter((r) => !r.setor || r.setor === c.setor),
      oportunidade: opp.data, crm_item: item.data, perfil: contato, pipelines,
      setores: SETORES_ATENDIMENTO.map((s) => ({ id: s, nome: nomeSetor(s) })),
      pode: { modelos_meta: !a?.somenteLeitura && !c.telefone.startsWith("wa:") && !contatoSocial(c.telefone) && provedorWhatsapp()==="meta" && /^\d{1,32}$/.test(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID??""), editar: !a?.somenteLeitura, editar_whatsapp: !a?.somenteLeitura && !c.telefone.startsWith("wa:") && !contatoSocial(c.telefone) && provedorWhatsapp()==="evolution", triar: podeTriar(papel), lead: temSetor(a, "comercial", "recepcao", "administrativo") },
      contato: { notas: notasContato.data ?? [], bloqueado: bloqueio.data ?? null, recursos0185: !notasContato.error },
      atendente: meuAtendente.data ?? null, ia: iaConfigurada(), etiquetas_catalogo: catalogo.data ?? [],
    }, CABECALHOS_PRIVADOS);
  } catch (e) {
    return resposta(e);
  }
}

export async function POST(request: Request, ctx: RouteContext<"/api/admin/atendimento/[id]">) {
  try {
    const a = await atorAtendimento();
    if (a?.somenteLeitura) throw new Erro("Acesso somente de leitura.", 403);
    const { id } = await ctx.params;
    const { c, papel } = await carregar(id, a);
    const eu = a!.userId;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const admin = supabaseAdmin();
    const atualizar = async (mud: Record<string, unknown>) => {
      const { error } = await admin.from("atendimento_conversas").update(mud).eq("id", c.id);
      if (error) throw new Erro("Não foi possível salvar.", 503);
    };

    switch (String(b.acao ?? "")) {
      case "responder": {
        const texto = String(b.texto ?? "").trim();
        if (!texto || texto.length > 4000) throw new Erro("Escreva uma mensagem de até 4.000 caracteres.");
        if (!c.setor && !c.fila_equipe_id && !c.fila_caixa_id && !c.responsavel && !podeTriar(papel)) throw new Erro("Conversa ainda na caixa central.", 403);
        const limite = await limitar("atendimento:" + eu, 60, 600);
        if (!limite.permitido) return respostaLimite(limite, "mensagens");
        // assinatura do atendente (0185), como no atendimento antigo: "*Isadora:* Bom dia…"
        const [perfil, operacao] = await Promise.all([
          admin.from("atendimento_atendentes").select("assinatura, assinar").eq("user_id", eu).maybeSingle(),
          admin.from("atendimento_menu").select("ocultar_assinatura").eq("id",1).maybeSingle(),
        ]);
        if (operacao.error) throw new Erro("Não foi possível conferir a assinatura da operação.", 503);
        const at = perfil.data;
        let assinatura = "";
        if (at?.assinar && !operacao.data?.ocultar_assinatura) {
          const { data: eup } = at.assinatura ? { data: null } : await admin.from("profiles").select("nome").eq("user_id", eu).maybeSingle();
          const nomeAss = String(at.assinatura || (eup?.nome as string | undefined)?.split(" ")[0] || "").trim();
          if (nomeAss) assinatura = `*${nomeAss}:* `;
        }
        const waId = await enviarPeloCanal(c.telefone, assinatura + texto);
        const agora = new Date().toISOString();
        const social = contatoSocial(c.telefone);
        const linha: Record<string, unknown> = {
          wa_id: waId || null, telefone: c.telefone, direcao: "saida", texto: assinatura + texto, conversa_id: c.id,
          opportunity_id: c.opportunity_id, enviado_por: eu, status: "sent",
        };
        const { data: saida, error } = await admin.from("whatsapp_mensagens")
          .insert(social ? { ...linha, canal: canalDoContato(c.telefone) } : linha).select("id").single();
        if (error || !saida) throw new Erro(`O ${canalDoContatoRotulo(c.telefone)} aceitou a mensagem, mas o registro local falhou. Confira antes de reenviar.`, 503);
        const mud: Record<string, unknown> = { ultima_saida_em: agora, ultima_mensagem_em: agora, ultimo_texto: texto.slice(0, 300), nao_lidas: 0 };
        if (!c.responsavel) mud.responsavel = eu;
        if (c.status === "resolvida") { mud.status = "aberta"; mud.resolvida_em = null; }
        await atualizar(mud);
        if (!c.responsavel) await eventoAtendimento({ conversa_id: c.id, acao: "assumir", autor: eu, para_user: eu, de_setor: c.setor, para_setor: c.setor, texto: "Assumiu ao responder." });
        if (c.opportunity_id) {
          await admin.from("opportunity_events").insert({ opportunity_id: c.opportunity_id, tipo: "contato", descricao: `${canalDoContatoRotulo(c.telefone)} enviado: ` + texto.slice(0, 500), autor: eu });
        }
        await logAudit({ user_id: eu, acao: "atendimento_resposta", entidade: "atendimento_conversas", entidade_id: c.id });
        break;
      }
      case "transferir": {
        const setor = String(b.setor ?? "");
        if (setor && !SETORES_ATENDIMENTO.includes(setor as SetorId)) throw new Erro("Setor inválido.");
        if (!setor && !podeTriar(papel) && c.responsavel !== eu) throw new Erro("Só a recepção ou a diretoria devolvem para a caixa central.", 403);
        if (!c.setor && !c.fila_equipe_id && !c.fila_caixa_id && !podeTriar(papel)) throw new Erro("Só a recepção ou a diretoria fazem a triagem.", 403);
        let responsavel: string | null = null;
        if (b.responsavel) {
          if (typeof b.responsavel !== "string" || !UUID.test(b.responsavel)) throw new Erro("Responsável inválido.");
          const { data: p } = await admin.from("profiles").select("user_id, role, setores, ativo").eq("user_id", b.responsavel).maybeSingle();
          if (!p || p.ativo === false || !["admin_central", "analista_arini"].includes(p.role)) throw new Erro("O responsável precisa ser da equipe.");
          if (setor && !setoresDe(p.role, p.setores).includes(setor as SetorId)) throw new Erro(`Essa pessoa não atua em ${nomeSetor(setor)}.`);
          responsavel = p.user_id;
        }
        const motivo = String(b.motivo ?? "").trim().slice(0, 500);
        if (c.setor && setor !== c.setor && !motivo) throw new Erro("Diga o motivo da transferência (fica no histórico).");
        const acao = !c.setor && setor ? "triagem" : !setor ? "devolver" : "transferencia";
        await atualizar({ setor: setor || null, responsavel, triada_em: setor ? new Date().toISOString() : null,
          ...(c.status === "resolvida" ? { status: "aberta", resolvida_em: null } : {}) });
        await eventoAtendimento({ conversa_id: c.id, acao, autor: eu, de_setor: c.setor, para_setor: setor || null, de_user: c.responsavel, para_user: responsavel, texto: motivo || null });
        if (responsavel && responsavel !== eu) {
          await notificar(responsavel, "atencao", `Atendimento ${c.codigo} encaminhado para você`, `${c.nome || contatoRotulo(c.telefone)}${motivo ? " · " + motivo : ""}`.slice(0, 200), `/admin/atendimento?conversa=${c.id}`);
        }
        // chegou a um setor: item no CRM do setor (0183)
        if (setor) await crmAutomatico(c.id);
        await logAudit({ user_id: eu, acao: "atendimento_" + acao, entidade: "atendimento_conversas", entidade_id: c.id, dados_depois: { de: c.setor, para: setor || null, responsavel } });
        break;
      }
      case "assumir": {
        if (!c.setor && !c.fila_equipe_id && !c.fila_caixa_id && !podeTriar(papel)) throw new Erro("Conversa ainda na caixa central.", 403);
        if (c.responsavel === eu) break;
        await atualizar({ responsavel: eu });
        await eventoAtendimento({ conversa_id: c.id, acao: "assumir", autor: eu, de_user: c.responsavel, para_user: eu, de_setor: c.setor, para_setor: c.setor });
        if (c.responsavel) await notificar(c.responsavel, "info", `Atendimento ${c.codigo} foi assumido por outra pessoa`, null, `/admin/atendimento?conversa=${c.id}`);
        // o item do CRM do setor acompanha quem assumiu (0183)
        if (c.setor) await crmAutomatico(c.id);
        break;
      }
      case "devolver": {
        // volta para a fila do setor, sem responsável
        await atualizar({ responsavel: null });
        await eventoAtendimento({ conversa_id: c.id, acao: "devolver", autor: eu, de_user: c.responsavel, de_setor: c.setor, para_setor: c.setor,
          texto: String(b.motivo ?? "").trim().slice(0, 500) || "Devolvido para a fila do setor." });
        break;
      }
      case "resolver": case "reabrir": case "pendente": {
        const status = b.acao === "resolver" ? "resolvida" : b.acao === "pendente" ? "pendente" : "aberta";
        await atualizar({ status, resolvida_em: status === "resolvida" ? new Date().toISOString() : null, nao_lidas: 0 });
        await eventoAtendimento({ conversa_id: c.id, acao: b.acao === "reabrir" ? "reabrir" : "resolver", autor: eu,
          texto: status === "pendente" ? "Marcada como aguardando o cliente." : status === "resolvida" ? "Marcada como resolvida." : "Reaberta." });
        if(status==="resolvida" && c.status!=="resolvida" && c.fila_caixa_id){
          const {convidarParaPesquisa}=await import("@/lib/atendimento-satisfacao");
          await convidarParaPesquisa(c,eu).catch(()=>console.error("Falha ao enviar a pesquisa de satisfação."));
        }
        break;
      }
      case "nota": {
        const texto = String(b.texto ?? "").trim();
        if (!texto || texto.length > 2000) throw new Erro("Escreva a nota (até 2.000 caracteres).");
        let mencionados: string[] = [];
        if (texto.includes("@")) {
          const equipe = await admin.from("profiles").select("user_id, nome").in("role", ["admin_central", "analista_arini"]).eq("ativo", true);
          if (equipe.error) throw new Erro("Não foi possível conferir as menções.",503);
          const baixo = texto.toLocaleLowerCase("pt-BR");
          const citados = (equipe.data ?? []).filter(p => p.user_id !== eu && p.nome && baixo.includes("@"+p.nome.toLocaleLowerCase("pt-BR")));
          mencionados = citados.slice(0,10).map(p=>p.user_id);
        }
        await eventoAtendimento({ conversa_id:c.id, acao:"nota", autor:eu, texto, mencionados });
        await Promise.all(mencionados.map(id => notificar(id,"atencao",`Você foi citado no atendimento ${c.codigo}`,
          texto.slice(0,200),`/admin/atendimento?conversa=${c.id}`)));
        break;
      }
      case "etiquetas": {
        const etiquetas = Array.isArray(b.etiquetas)
          ? [...new Set(b.etiquetas.map((e) => String(e).trim().toLowerCase().replace(/\s+/g, "-").slice(0, 30)).filter(Boolean))].slice(0, 12)
          : [];
        await atualizar({ etiquetas });
        await eventoAtendimento({ conversa_id: c.id, acao: "etiquetas", autor: eu, texto: etiquetas.join(", ") || "sem etiquetas" });
        break;
      }
      case "criar_lead": {
        if (!temSetor(a, "comercial", "recepcao", "administrativo")) throw new Erro("Acesso à operação de leads necessário.", 403);
        if (c.opportunity_id) throw new Erro("Esta conversa já está ligada a uma negociação.");
        if (contatoSocial(c.telefone)) throw new Erro(`Contato do ${canalDoContatoRotulo(c.telefone)} não tem telefone: peça o WhatsApp do cliente e crie o lead por lá, ou abra no funil.`);
        const codigo = String(b.codigo_imovel ?? "").trim().toUpperCase();
        if (!codigo) throw new Erro("Informe o código do imóvel de interesse.");
        const rodizio = b.rodizio !== false;
        const { data, error } = await admin.rpc("fn_crm_lead_manual", {
          p_autor: eu, p_codigo_imovel: codigo, p_nome: c.nome || "Cliente do WhatsApp", p_telefone: "+" + (c.telefone.startsWith("wa:") ? c.telefone.split(":")[2] : c.telefone), p_email: null,
          p_mensagem: c.ultimo_texto, p_origem: "whatsapp", p_temperatura: null, p_etiquetas: c.etiquetas,
          p_responsavel: rodizio ? null : eu, p_rodizio: rodizio,
        });
        if (error) throw new Erro(error.code === "P0001" ? error.message : "Não foi possível criar o lead.", error.code === "P0001" ? 400 : 503);
        const r = data as { id: string; codigo: string; responsavel: string | null };
        await atualizar({ opportunity_id: r.id, setor: "comercial", responsavel: r.responsavel ?? c.responsavel, triada_em: c.triada_em ?? new Date().toISOString() });
        await admin.from("whatsapp_mensagens").update({ opportunity_id: r.id }).eq("conversa_id", c.id);
        await eventoAtendimento({ conversa_id: c.id, acao: "lead", autor: eu, para_setor: "comercial", para_user: r.responsavel,
          texto: `Lead criado na negociação ${r.codigo}${rodizio ? " (rodízio)" : ""}.` });
        return NextResponse.json({ ok: true, oportunidade: r });
      }
      case "abrir_crm": {
        if (c.crm_item_id) throw new Erro("Esta conversa já está ligada a um item do CRM.", 409);
        const pid = String(b.pipeline_id ?? "");
        if (!UUID.test(pid)) throw new Erro("Escolha o funil.");
        const { data: item, error } = await admin.rpc("fn_atendimento_abrir_crm", {
          p_conversa: c.id, p_autor: eu, p_pipeline: pid, p_titulo: String(b.titulo ?? "").trim().slice(0, 200) || null,
        });
        if (error) {
          const status = error.code === "23505" ? 409 : error.code === "42501" ? 403 : error.code === "P0002" ? 404 : error.code === "P0001" ? 400 : 503;
          throw new Erro(status === 503 ? "Não foi possível criar o item no funil." : error.message, status);
        }
        if (!item) throw new Erro("Não foi possível criar o item no funil.", 503);
        return NextResponse.json({ ok: true, item });
      }
      case "adiar": {
        const ate = String(b.ate ?? "");
        if (!ate) {
          await atualizar({ adiada_ate: null, adiada_em: null });
          await eventoAtendimento({ conversa_id: c.id, acao: "adiar", autor: eu, texto: "Adiamento retirado." });
          break;
        }
        const quando = new Date(ate);
        if (Number.isNaN(+quando) || quando.getTime() < Date.now() + 5 * 60_000 || quando.getTime() > Date.now() + 90 * 86400_000) {
          throw new Erro("Escolha uma data entre agora e os próximos 90 dias.");
        }
        await atualizar({ adiada_ate: quando.toISOString(), adiada_em: new Date().toISOString() });
        await eventoAtendimento({ conversa_id: c.id, acao: "adiar", autor: eu,
          texto: `Adiada até ${quando.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.` });
        break;
      }
      case "apagar": {
        if (c.telefone.startsWith("wa:")) throw new Erro("A exclusão no provedor não está habilitada nesta linha.", 409);
        // "Apagar mensagem" do atendimento do CRM da Arini Negócios (auditoria 01/12/2026)
        const mid = String(b.mensagem_id ?? "");
        if (!UUID.test(mid)) throw new Erro("Mensagem inválida.");
        const { data: m } = await admin.from("whatsapp_mensagens").select("id, wa_id, direcao, status, canal, enviado_por, created_at")
          .eq("id", mid).eq("conversa_id", c.id).maybeSingle();
        if (!m || m.direcao !== "saida") throw new Erro("Só dá para apagar mensagem enviada pela equipe.", 404);
        if (m.status === "apagada") return NextResponse.json({ ok: true });
        if ((m.canal && m.canal !== "whatsapp") || !m.wa_id) throw new Erro("Esta mensagem não pode ser apagada no canal dela.");
        if (m.enviado_por !== eu && !podeTriar(papel)) throw new Erro("Só quem enviou (ou a recepção e a diretoria) apaga a mensagem.", 403);
        if (Date.now() - new Date(m.created_at as string).getTime() > 48 * 3600_000) throw new Erro("O WhatsApp só deixa apagar mensagens de até 2 dias.");
        await apagarWhatsapp(c.telefone, m.wa_id as string);
        await admin.from("whatsapp_mensagens").update({ status: "apagada", texto: "Mensagem apagada" }).eq("id", m.id);
        await logAudit({ user_id: eu, acao: "atendimento_apagar_mensagem", entidade: "atendimento_conversas", entidade_id: c.id });
        break;
      }
      case "prioridade": {
        const valor = String(b.valor ?? "");
        if (!(PRIORIDADES as readonly string[]).includes(valor)) throw new Erro("Prioridade inválida.");
        if (valor === (c.prioridade ?? "normal")) break;
        await atualizar({ prioridade: valor });
        await eventoAtendimento({ conversa_id: c.id, acao: "prioridade", autor: eu, texto: `Prioridade: ${valor}.` });
        break;
      }
      case "participantes": {
        const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String).filter((x) => UUID.test(x)))].slice(0, 15) : [];
        if (ids.length) {
          const { data: ok } = await admin.from("profiles").select("user_id").in("user_id", ids).in("role", ["admin_central", "analista_arini"]).eq("ativo", true);
          if ((ok ?? []).length !== ids.length) throw new Erro("Só gente da equipe pode seguir a conversa.");
        }
        await atualizar({ participantes: ids });
        const novos = ids.filter((x) => !(c.participantes ?? []).includes(x) && x !== eu);
        await Promise.all(novos.map((u) => notificar(u, "info", `Você passou a seguir o atendimento ${c.codigo}`, c.nome || contatoRotulo(c.telefone), `/admin/atendimento?conversa=${c.id}`)));
        await eventoAtendimento({ conversa_id: c.id, acao: "participantes", autor: eu, texto: `${ids.length} pessoa(s) seguindo a conversa.` });
        break;
      }
      case "silenciar": {
        const lista = new Set(c.silenciada_por ?? []);
        if (b.sim === false) lista.delete(eu); else lista.add(eu);
        await atualizar({ silenciada_por: [...lista] });
        break;
      }
      case "nao_lida": {
        await atualizar({ nao_lidas: Math.max(1, c.nao_lidas ?? 0) });
        break;
      }
      case "nota_contato": {
        const texto = String(b.texto ?? "").trim();
        if (!texto || texto.length > 2000) throw new Erro("Escreva a nota do contato (até 2.000 caracteres).");
        const { error } = await admin.from("atendimento_contato_notas").insert({ telefone: c.telefone, texto, autor: eu });
        if (error) throw new Erro(/atendimento_contato_notas|42P01/.test(error.message) ? "Falta rodar a migration 0185." : "Não foi possível salvar a nota.", 503);
        break;
      }
      case "remover_nota_contato": {
        const nid = String(b.nota_id ?? "");
        if (!UUID.test(nid)) throw new Erro("Nota inválida.");
        let q = admin.from("atendimento_contato_notas").delete().eq("id", nid).eq("telefone", c.telefone);
        if (!podeTriar(papel)) q = q.eq("autor", eu);
        await q;
        break;
      }
      case "bloquear": case "desbloquear": {
        if (!podeTriar(papel)) throw new Erro("Só a recepção ou a diretoria bloqueiam contatos.", 403);
        if (b.acao === "bloquear") {
          const { error } = await admin.from("atendimento_bloqueados").upsert({ telefone: c.telefone, nome: c.nome, motivo: String(b.motivo ?? "").trim().slice(0, 300) || null, bloqueado_por: eu });
          if (error) throw new Erro(/atendimento_bloqueados|42P01/.test(error.message) ? "Falta rodar a migration 0185." : "Não foi possível bloquear.", 503);
          await atualizar({ status: "resolvida", resolvida_em: new Date().toISOString(), nao_lidas: 0 });
        } else {
          await admin.from("atendimento_bloqueados").delete().eq("telefone", c.telefone);
        }
        await eventoAtendimento({ conversa_id: c.id, acao: "bloqueio", autor: eu, texto: b.acao === "bloquear" ? "Contato bloqueado: mensagens novas não abrem conversa." : "Contato desbloqueado." });
        await logAudit({ user_id: eu, acao: "atendimento_" + b.acao, entidade: "atendimento_conversas", entidade_id: c.id });
        break;
      }
      case "copiloto": {
        const modo = b.modo === "resumir" ? "resumir" : "sugerir";
        if (!iaConfigurada()) throw new Erro("A IA está desligada (falta ANTHROPIC_API_KEY no servidor).", 503);
        const limite = await limitar("copiloto:" + eu, 20, 600);
        if (!limite.permitido) return respostaLimite(limite, "pedidos ao copiloto");
        const [msgs, notas] = await Promise.all([
          admin.from("atendimento_historico_mensagens").select("direcao, texto, created_at").eq("conversa_id", c.id).neq("status", "apagada").neq("status", "deleted").order("created_at", { ascending: false }).limit(60),
          admin.from("atendimento_eventos").select("texto, created_at").eq("conversa_id", c.id).eq("acao", "nota").order("created_at", { ascending: false }).limit(20),
        ]);
        const linhas: LinhaConversa[] = [
          ...(msgs.data ?? []).map((m) => ({ de: m.direcao === "entrada" ? "cliente" as const : "equipe" as const, texto: textoSemEnderecoDoAnexo(m.texto) ?? "", quando: m.created_at as string })),
          ...(notas.data ?? []).map((n) => ({ de: "nota" as const, texto: String(n.texto ?? ""), quando: n.created_at as string })),
        ].filter((l) => l.texto).sort((x, y) => x.quando.localeCompare(y.quando));
        if (!linhas.length) throw new Erro("A conversa ainda não tem mensagens para o copiloto ler.");
        const texto = await copiloto(modo, linhas).catch((e) => { console.error("copiloto:", e); return null; });
        if (texto === null) throw new Erro("O copiloto não respondeu agora. Tente de novo em instantes.", 503);
        if (!texto) throw new Erro("O copiloto não quis sugerir nada para esta conversa.");
        return NextResponse.json({ ok: true, texto });
      }
      default:
        throw new Erro("Ação desconhecida.");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return resposta(e);
  }
}

