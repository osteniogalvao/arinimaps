import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { atorAtendimento, falta0156, papelAtendimento, SETORES_ATENDIMENTO } from "@/lib/atendimento";
import type { SetorId } from "@/lib/setores";
import { validarHorario, type HorarioSetor } from "@/lib/atendimento-horario";
import { evolutionAjustes, evolutionConfigurada, EvolutionErro, evolutionSalvarAjustes } from "@/lib/whatsapp/evolution";

/**
 * Configuração do Atendimento (Diretoria):
 *   { acao: "menu", ativo, saudacao, confirmacao, nao_entendi, fora_expediente, max_tentativas, setor_escape, expira_minutos, reenviar_apos_horas, ari_ativo?, ari_limite_dia? }
 *   { acao: "opcao", id?, chave, rotulo, setor, responsavel?, etiqueta?, confirmacao?, ordem, ativo, acao_opcao? ("setor" | "ari", 0170) }
 *   { acao: "remover_opcao", id }
 *   { acao: "resposta", id?, atalho, titulo, texto, setor? } · { acao: "remover_resposta", id }
 *   { acao: "recepcao", user_id, ativo }
 *   { acao: "prazo", minutos }
 *   { acao: "horario", setor, dias, inicio, fim, prazo_minutos, mensagem_fora }   (0171)
 *   { acao: "remover_horario", setor } · { acao: "chat_site", ativo }             (0171)
 *   { acao: "crm_automatico", ativo }                                              (0183)
 *   0185: { acao: "auto_resolver", dias (0 = desligado) }
 *         { acao: "etiqueta", nome, cor, descricao? } · { acao: "remover_etiqueta", nome }
 *         { acao: "ligacoes", rejectCall, msgCall, groupsIgnore, alwaysOnline, readMessages }   (Evolution)
 */
class Erro extends Error { constructor(public msg: string, public status = 400) { super(msg); } }
const UUID = /^[0-9a-f-]{36}$/i;
// "setor" e "ari" (0170); localizacao, cotacao e safra (0183)
const ACOES_OPCAO = ["setor", "ari", "localizacao", "cotacao", "safra"];
const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const setorOuNulo = (v: unknown) => {
  const s = String(v ?? "");
  if (!s) return null;
  if (!SETORES_ATENDIMENTO.includes(s as SetorId)) throw new Erro("Setor inválido.");
  return s;
};
const int = (v: unknown, min: number, max: number, padrao: number) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};

export async function POST(request: Request) {
  try {
    const a = await atorAtendimento();
    if (!a?.ehArini || a.somenteLeitura || (await papelAtendimento(a)) !== "administrador") {
      throw new Erro("A configuração requer acesso de administrador do atendimento.", 403);
    }
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const admin = supabaseAdmin();
    const conferir = (r: { error: { code?: string; message: string } | null }) => {
      if (r.error?.code === "23505") throw new Erro("Já existe um registro com essa chave/atalho.", 409);
      if (r.error?.code === "23514") throw new Erro("Valor fora do permitido.");
      if (r.error && /auto_resolver_dias|atendimento_etiquetas/.test(r.error.message)) throw new Erro("Falta rodar a migration 0185 no Supabase.", 503);
      if (r.error) throw new Erro(falta0156(r.error.message) ? "Falta rodar a migration 0156 (Atendimento)." : "Falha ao gravar.", 503);
    };
    switch (String(b.acao ?? "")) {
      case "menu": {
        const saudacao = txt(b.saudacao, 1000);
        if (!saudacao) throw new Erro("Escreva a saudação do menu.");
        // Ari no WhatsApp (0170): só grava quando a tela manda (antes da migration ela não manda)
        const ari = typeof b.ari_ativo === "boolean" ? { ari_ativo: b.ari_ativo, ari_limite_dia: int(b.ari_limite_dia, 1, 500, 40) } : {};
        conferir(await admin.from("atendimento_menu").update({
          ...ari,
          ativo: b.ativo !== false, saudacao, confirmacao: txt(b.confirmacao, 1000) || "Seu atendimento foi encaminhado para {{setor}}.",
          nao_entendi: txt(b.nao_entendi, 500) || "Não entendi. Responda só com o número:", fora_expediente: txt(b.fora_expediente, 1000),
          max_tentativas: int(b.max_tentativas, 1, 5, 2), setor_escape: setorOuNulo(b.setor_escape),
          expira_minutos: int(b.expira_minutos, 5, 10080, 720), reenviar_apos_horas: int(b.reenviar_apos_horas, 1, 720, 12),
          updated_at: new Date().toISOString(),
        }).eq("id", 1));
        break;
      }
      case "opcao": {
        let chave = txt(b.chave, 3).toLowerCase();
        const rotulo = txt(b.rotulo, 120);
        // opção nova sem tecla: a próxima livre (1 a 9), como o Carlos esperava ao "adicionar ramal"
        if (!chave && !b.id && rotulo) {
          const { data: usadas } = await admin.from("atendimento_menu_opcoes").select("chave");
          const ocupadas = new Set((usadas ?? []).map((o) => String(o.chave)));
          chave = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].find((k) => !ocupadas.has(k)) ?? "";
          if (!chave) throw new Erro("As teclas de 1 a 9 já estão em uso. Digite outra tecla (ex.: 10).");
        }
        if (!/^\w{1,3}$/.test(chave) || !rotulo) throw new Erro("Informe a tecla (1 a 3 caracteres) e o texto da opção.");
        const responsavel = b.responsavel && UUID.test(String(b.responsavel)) ? String(b.responsavel) : null;
        const linha = {
          chave, rotulo, setor: setorOuNulo(b.setor), responsavel, etiqueta: txt(b.etiqueta, 30).toLowerCase() || null,
          confirmacao: txt(b.confirmacao, 1000) || null, ordem: int(b.ordem, 0, 99, 0), ativo: b.ativo !== false,
          ...(ACOES_OPCAO.includes(String(b.acao_opcao)) ? { acao: String(b.acao_opcao) } : {}),
        };
        // Ari e autoatendimento respondem sozinhos: não encaminham a setor nem a pessoa
        if (linha.acao && linha.acao !== "setor") { linha.setor = null; linha.responsavel = null; }
        // duas opções ativas com o mesmo texto confundem o cliente (0 e 9 iguais no menu, 27/11)
        if (linha.ativo) {
          const { data: outras } = await admin.from("atendimento_menu_opcoes").select("id, chave, rotulo").eq("ativo", true);
          const igual = (outras ?? []).find((o) => o.id !== b.id && String(o.rotulo).trim().toLowerCase() === rotulo.toLowerCase());
          if (igual) throw new Erro(`A opção ${igual.chave} já tem esse texto. Mude o texto ou desative uma das duas.`, 409);
        }
        // tecla de outra opção: as duas trocam de tecla (ramais não salvavam ao renumerar, Carlos 03/12)
        const { data: dona } = await admin.from("atendimento_menu_opcoes").select("id, chave").eq("chave", chave).maybeSingle();
        const id = b.id && UUID.test(String(b.id)) ? String(b.id) : null;
        if (dona && dona.id !== id) {
          if (!id) throw new Erro(`A tecla ${chave} já é de outra opção. Escolha outra tecla ou deixe em branco para usar a próxima livre.`, 409);
          const { data: atual } = await admin.from("atendimento_menu_opcoes").select("chave").eq("id", id).maybeSingle();
          if (!atual) throw new Erro("Opção não encontrada.", 404);
          // a coluna chave é única: a outra passa por uma tecla provisória antes de receber a antiga desta
          conferir(await admin.from("atendimento_menu_opcoes").update({ chave: `~${dona.id.slice(0, 8)}` }).eq("id", dona.id));
          const r = await admin.from("atendimento_menu_opcoes").update(linha).eq("id", id);
          // devolve a tecla da outra: a troca só completa se esta gravou
          conferir(await admin.from("atendimento_menu_opcoes").update({ chave: r.error ? chave : atual.chave }).eq("id", dona.id));
          conferir(r);
          break;
        }
        conferir(id
          ? await admin.from("atendimento_menu_opcoes").update(linha).eq("id", id)
          : await admin.from("atendimento_menu_opcoes").insert(linha));
        break;
      }
      case "remover_opcao":
        if (!UUID.test(String(b.id))) throw new Erro("Opção inválida.");
        conferir(await admin.from("atendimento_menu_opcoes").delete().eq("id", String(b.id)));
        break;
      case "resposta": {
        const atalho = txt(b.atalho, 30).toLowerCase();
        const titulo = txt(b.titulo, 80), texto = txt(b.texto, 4000);
        if (!/^[a-z0-9_-]{2,30}$/.test(atalho)) throw new Erro("Atalho: 2 a 30 letras minúsculas, números, - ou _.");
        if (!titulo || !texto) throw new Erro("Preencha título e texto.");
        const linha = { atalho, titulo, texto, setor: setorOuNulo(b.setor) };
        conferir(b.id && UUID.test(String(b.id))
          ? await admin.from("atendimento_respostas").update(linha).eq("id", String(b.id))
          : await admin.from("atendimento_respostas").insert({ ...linha, criado_por: a!.userId }));
        break;
      }
      case "remover_resposta":
        if (!UUID.test(String(b.id))) throw new Erro("Resposta inválida.");
        conferir(await admin.from("atendimento_respostas").delete().eq("id", String(b.id)));
        break;
      case "permissao_caixa": {
        if (!temSetor(a, "diretoria")) throw new Erro("Só a Diretoria altera o acesso à Caixa.", 403);
        const id = String(b.user_id ?? "");
        const papel = String(b.papel);
        if (!UUID.test(id) || !["bloqueado","atendente","administrador"].includes(papel)) throw new Erro("Informe uma pessoa e uma permissão válida.");
        const { data: perfil, error } = await admin.from("profiles").select("role,ativo").eq("user_id", id).maybeSingle();
        if (error) throw new Erro("Falha ao consultar a equipe.", 503);
        if (perfil?.role !== "analista_arini" || perfil.ativo !== true) throw new Erro("Escolha alguém da equipe ativa.");
        conferir(papel === "atendente" ? await admin.from("atendimento_permissoes").delete().eq("user_id", id)
          : await admin.from("atendimento_permissoes").upsert({ user_id: id, atribuido_por: a.userId, atribuido_em: new Date().toISOString(), papel }));
        await logAudit({ user_id: a.userId, acao: "permissao_caixa", entidade: "atendimento_permissoes", entidade_id: id, dados_depois: { papel } });
        return NextResponse.json({ ok: true });
      }
      case "recepcao": {
        if (!UUID.test(String(b.user_id))) throw new Erro("Pessoa inválida.");
        conferir(await admin.from("profiles").update({ atendimento_recepcao: b.ativo === true }).eq("user_id", String(b.user_id))
          .in("role", ["admin_central", "analista_arini"]));
        break;
      }
      case "prazo":
        conferir(await admin.from("settings").upsert({ chave: "atendimento_prazo_minutos", valor: int(b.minutos, 5, 1440, 30), updated_at: new Date().toISOString() }));
        break;
      case "horario": {
        const setor = setorOuNulo(b.setor);
        if (!setor) throw new Erro("Escolha o setor.");
        const h: Partial<HorarioSetor> = {
          dias: Array.isArray(b.dias) ? [...new Set(b.dias.map(Number))].sort() : [],
          inicio: String(b.inicio ?? ""), fim: String(b.fim ?? ""),
          prazo_minutos: Math.trunc(Number(b.prazo_minutos)), mensagem_fora: txt(b.mensagem_fora, 1000),
        };
        const problema = validarHorario(h);
        if (problema) throw new Erro(problema);
        const r = await admin.from("atendimento_setores_horario").upsert({ setor, ...h, updated_by: a!.userId, updated_at: new Date().toISOString() });
        if (r.error && /atendimento_setores_horario/.test(r.error.message)) throw new Erro("Falta rodar a migration 0171 (horários do atendimento).", 503);
        conferir(r);
        break;
      }
      case "remover_horario": {
        const setor = setorOuNulo(b.setor);
        if (!setor) throw new Erro("Escolha o setor.");
        conferir(await admin.from("atendimento_setores_horario").delete().eq("setor", setor));
        break;
      }
      case "crm_automatico":
        conferir(await admin.from("settings").upsert({ chave: "atendimento_crm_automatico", valor: b.ativo === true, updated_at: new Date().toISOString() }));
        break;
      case "chat_site":
        conferir(await admin.from("settings").upsert({ chave: "atendimento_chat_site", valor: b.ativo === true, updated_at: new Date().toISOString() }));
        break;
      case "auto_resolver": {
        const dias = int(b.dias, 0, 90, 0);
        conferir(await admin.from("atendimento_menu").update({ auto_resolver_dias: dias || null, updated_at: new Date().toISOString() }).eq("id", 1));
        break;
      }
      case "etiqueta": {
        const nome = txt(b.nome, 30).toLowerCase().replace(/\s+/g, "-");
        if (!/^[a-z0-9à-ú_-]{1,30}$/.test(nome)) throw new Erro("Nome da etiqueta: letras, números, - ou _ (até 30).");
        const cor = /^#[0-9a-fA-F]{6}$/.test(String(b.cor ?? "")) ? String(b.cor) : "#2f7d5b";
        conferir(await admin.from("atendimento_etiquetas").upsert({ nome, cor, descricao: txt(b.descricao, 200) || null }));
        break;
      }
      case "remover_etiqueta":
        conferir(await admin.from("atendimento_etiquetas").delete().eq("nome", txt(b.nome, 30)));
        break;
      case "ligacoes": {
        if (!evolutionConfigurada()) throw new Erro("O WhatsApp não está na Evolution; esses ajustes só existem lá.", 409);
        try {
          await evolutionSalvarAjustes({
            ...(await evolutionAjustes()),
            rejectCall: b.rejectCall === true, msgCall: txt(b.msgCall, 300), groupsIgnore: b.groupsIgnore === true,
            alwaysOnline: b.alwaysOnline === true, readMessages: b.readMessages === true,
          });
        } catch (e) {
          throw new Erro(e instanceof EvolutionErro ? e.mensagem : "A Evolution não respondeu.", 502);
        }
        break;
      }
      default:
        throw new Erro("Ação desconhecida.");
    }
    await logAudit({ user_id: a!.userId, acao: "atendimento_config", entidade: "atendimento", dados_depois: { acao: b.acao } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof Erro) return NextResponse.json({ error: e.msg }, { status: e.status });
    console.error("atendimento config:", e);
    return NextResponse.json({ error: "Falha inesperada." }, { status: 500 });
  }
}
