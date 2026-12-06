import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { ator, temSetor, type Ator } from "@/lib/authz";
import { SETOR_IDS, setorPorId, type SetorId } from "@/lib/setores";
import { validarSenha } from "@/lib/seguranca/senha";
import { falta0161, limparCargo } from "@/lib/equipe";
import { sendEmail } from "@/lib/notify";
import { randomBytes } from "node:crypto";
import { validarDocumento } from "@/lib/br/documentos";
import { colunasCpf } from "@/lib/seguranca/cripto";
import { urlDoSite } from "@/lib/compartilhar";

/**
 * Funções e acessos por setor (migration 0161; áudios do Carlos, 23/11/2026
 * 17h58). A Diretoria mexe em tudo; o gestor de um setor libera e retira o
 * acesso DAQUELE setor, define a função de quem está nele e cria login de
 * equipe nos setores que gere. Somente a própria Diretoria pode convidar um novo diretor.
 */
class Erro extends Error { constructor(public msg: string, public status = 400) { super(msg); } }
const UUID = /^[0-9a-f-]{36}$/i;
const SETORES_EQUIPE: SetorId[] = SETOR_IDS.filter((s) => s !== "diretoria");

type Perfil = { user_id: string; nome: string | null; role: string; ativo: boolean; setores: string[] | null; setores_gestor: string[] | null; cargo: string | null; equipe_acesso?: string };

function checar(r: { error: { code?: string; message: string } | null }) {
  if (!r.error) return;
  if (falta0161(r.error.message) || r.error.code === "42703") throw new Erro("Falta rodar a migration 0161 (funções e gestores) no Supabase.", 503);
  if (r.error.code === "23514") throw new Erro("A função pode ter até 40 caracteres.");
  throw new Erro("Falha ao gravar no banco.", 503);
}

async function perfil(userId: unknown): Promise<Perfil> {
  if (typeof userId !== "string" || !UUID.test(userId)) throw new Erro("Pessoa inválida.");
  let r = await supabaseAdmin().from("profiles")
    .select("user_id, nome, role, ativo, setores, setores_gestor, cargo, equipe_acesso").eq("user_id", userId).maybeSingle();
  // sem a 0161 ainda dá para liberar/retirar setor
  if (r.error && falta0161(r.error.message)) {
    r = await supabaseAdmin().from("profiles").select("user_id, nome, role, ativo, setores").eq("user_id", userId).maybeSingle() as typeof r;
  }
  checar(r);
  if (!r.data) throw new Erro("Pessoa não encontrada.", 404);
  if (!["admin_central", "analista_arini"].includes(String(r.data.role))) throw new Erro("Essa conta não é da equipe.");
  return r.data as Perfil;
}

/** Setores que o ator gere: Diretoria, todos; gestor, os marcados. */
async function setoresQueGere(a: Ator): Promise<SetorId[]> {
  if (temSetor(a, "diretoria")) return SETORES_EQUIPE;
  const r = await supabaseAdmin().from("profiles").select("setores_gestor").eq("user_id", a.userId).maybeSingle();
  if (r.error) return []; // sem a 0161 ninguém é gestor
  const meus = (r.data?.setores_gestor ?? []) as string[];
  return SETORES_EQUIPE.filter((s) => meus.includes(s) && a.setores.includes(s));
}

const setorValido = (v: unknown): SetorId => {
  const s = String(v ?? "") as SetorId;
  if (!SETORES_EQUIPE.includes(s)) throw new Erro("Setor inválido.");
  return s;
};

/**
 * Link de primeiro acesso (pedido do Carlos, 26/11/2026 22h02: "adicionar a
 * pessoa por link, pelo e-mail, e ela tira uma senha para acessar"). É o
 * mesmo link de uso único da recuperação de senha: a pessoa abre, cria a
 * própria senha e entra só nos setores que recebeu. Vale por 1 hora; o gestor
 * gera outro quando precisar.
 */
async function linkDeAcesso(request: Request, email: string) {
  const { data, error } = await supabaseAdmin().auth.admin.generateLink({ type: "recovery", email });
  const token = data?.properties?.hashed_token;
  if (error || !token) throw new Erro("Não foi possível gerar o link de acesso. Tente de novo.", 503);
  const site = urlDoSite();
  return `${site}/redefinir-senha?token_hash=${token}`;
}

async function enviarConvite(email: string, nome: string, setores: SetorId[], link: string, integral: boolean) {
  const nomes = setores.map((s) => setorPorId(s)?.nome).filter(Boolean).join(", ");
  return sendEmail(email, "Seu acesso à Central ARINI",
    `Olá, ${nome}.\n\nVocê foi adicionado à equipe da ARINI (${integral ? "Diretoria, com acesso integral a todos os setores e à gestão de acessos" : nomes}).\n\n` +
    "Abra o link abaixo para criar a sua senha. Ele vale por 1 hora e só funciona uma vez; " +
    "se vencer, peça um novo ao gestor do setor:\n\n" + link + "\n\n" +
    "Depois, entre sempre pelo site com o seu e-mail e a senha que você criou.").catch(() => false);
}

export async function POST(request: Request) {
  try {
    const a = await ator();
    if (!a?.ehArini || a.somenteLeitura) throw new Erro("Restrito à equipe.", 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const admin = supabaseAdmin();
    const diretoria = temSetor(a, "diretoria");
    const gere = await setoresQueGere(a);
    if (!gere.length) throw new Erro("Só a Diretoria e os gestores de setor organizam acessos.", 403);

    switch (String(b.acao ?? "")) {
      case "acesso": {
        if (!diretoria) throw new Erro("Só a Diretoria define o perfil de leitura.", 403);
        const p = await perfil(b.user_id);
        if (!["operador", "leitura"].includes(String(b.acesso))) throw new Erro("Perfil de acesso inválido.");
        if (b.acesso === "leitura" && (p.role === "admin_central" || p.setores_gestor?.length)) throw new Erro("Diretoria e gestores precisam de acesso de operação. Retire a gestão antes de conceder leitura.");
        checar(await admin.from("profiles").update({ equipe_acesso: b.acesso }).eq("user_id", p.user_id));
        await logAudit({ user_id: a.userId, acao: "equipe_acesso_alterado", entidade: "profiles", entidade_id: p.user_id,
          dados_antes: { equipe_acesso: p.equipe_acesso }, dados_depois: { equipe_acesso: b.acesso } });
        break;
      }
      // libera ou retira o acesso de UM setor (não mexe nos outros)
      case "setor": {
        const setor = setorValido(b.setor);
        if (!gere.includes(setor)) throw new Erro(`Você não gere o setor ${setorPorId(setor)?.nome}.`, 403);
        const p = await perfil(b.user_id);
        if (p.role === "admin_central") throw new Erro("A Diretoria já entra em todos os setores.");
        if (p.user_id === a.userId && !diretoria) throw new Erro("Peça à Diretoria para mudar o seu próprio acesso.", 403);
        const atuais = (p.setores ?? []).filter((s) => s !== "diretoria");
        const ligado = b.ligado === true;
        const setores = ligado ? [...new Set([...atuais, setor])] : atuais.filter((s) => s !== setor);
        const patch: Record<string, unknown> = { setores };
        if (!ligado && p.setores_gestor !== undefined) patch.setores_gestor = (p.setores_gestor ?? []).filter((s) => s !== setor);
        checar(await admin.from("profiles").update(patch).eq("user_id", p.user_id));
        await logAudit({ user_id: a.userId, acao: ligado ? "equipe_setor_liberado" : "equipe_setor_retirado", entidade: "profiles",
          entidade_id: p.user_id, dados_antes: { setores: p.setores }, dados_depois: patch });
        break;
      }
      // nomeia ou tira o gestor de um setor (só Diretoria)
      case "gestor": {
        if (!diretoria) throw new Erro("Só a Diretoria nomeia gestores.", 403);
        const setor = setorValido(b.setor);
        const p = await perfil(b.user_id);
        if (p.role === "admin_central") throw new Erro("A Diretoria já gere todos os setores.");
        const ligado = b.ligado === true;
        if (ligado && p.equipe_acesso === "leitura") throw new Erro("Mude o acesso de leitura para operador antes de nomear gestor.");
        const atuais = (p.setores_gestor ?? []).filter((s) => s !== setor);
        const patch: Record<string, unknown> = { setores_gestor: ligado ? [...atuais, setor] : atuais };
        // gestor precisa atuar no setor
        if (ligado && !(p.setores ?? []).includes(setor)) patch.setores = [...(p.setores ?? []), setor];
        checar(await admin.from("profiles").update(patch).eq("user_id", p.user_id));
        await logAudit({ user_id: a.userId, acao: ligado ? "equipe_gestor_nomeado" : "equipe_gestor_retirado", entidade: "profiles",
          entidade_id: p.user_id, dados_antes: { setores_gestor: p.setores_gestor }, dados_depois: { ...patch, setor } });
        break;
      }
      // função (cargo) da pessoa
      case "cargo": {
        const p = await perfil(b.user_id);
        const alcanca = diretoria || (p.role === "analista_arini" && (p.setores ?? []).some((s) => gere.includes(s as SetorId)));
        if (!alcanca) throw new Erro("Você só define a função de quem trabalha num setor que você gere.", 403);
        const cargo = limparCargo(b.cargo);
        checar(await admin.from("profiles").update({ cargo }).eq("user_id", p.user_id));
        await logAudit({ user_id: a.userId, acao: "equipe_cargo_alterado", entidade: "profiles", entidade_id: p.user_id,
          dados_antes: { cargo: p.cargo }, dados_depois: { cargo } });
        break;
      }
      // login novo da equipe, só nos setores que o ator gere
      case "criar":
      case "convidar": {
        const porLink = b.acao === "convidar";
        const role = b.role ?? "analista_arini";
        if (role !== "analista_arini" && role !== "admin_central") throw new Erro("Papel inválido.");
        const integral = role === "admin_central";
        if (integral && (!porLink || a.role !== "admin_central" || !diretoria)) throw new Erro("Só a Diretoria pode enviar convite de acesso integral.", 403);
        if (integral && b.confirmar_diretoria !== true) throw new Erro("Confirme o acesso integral da Diretoria.");
        const nome = String(b.nome ?? "").trim().slice(0, 120);
        const email = String(b.email ?? "").trim().toLowerCase();
        // no convite a pessoa cria a própria senha pelo link; até lá a conta
        // fica com uma senha aleatória que ninguém conhece
        const senha = porLink ? `${randomBytes(18).toString("base64url")}a1` : String(b.senha ?? "");
        if (!nome || !email || !senha) throw new Erro(porLink ? "Preencha nome e e-mail." : "Preencha nome, e-mail e senha.");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Erro("E-mail inválido.");
        const erroSenha = validarSenha(senha);
        if (erroSenha) throw new Erro(erroSenha);
        const pedidos = Array.isArray(b.setores) ? b.setores.map(String) : [];
        const setores = integral ? [] : SETORES_EQUIPE.filter((s) => pedidos.includes(s));
        if (!integral && !setores.length) throw new Erro("Marque ao menos um setor.");
        const fora = setores.filter((s) => !gere.includes(s));
        if (fora.length) throw new Erro(`Você não gere: ${fora.map((s) => setorPorId(s)?.nome).join(", ")}.`, 403);
        const cargo = limparCargo(b.cargo);
        // 28/11/2026 (Carlos): o gestor já cadastra CPF e WhatsApp da pessoa junto com o acesso
        const cpfBruto = String(b.cpf ?? "").trim();
        const doc = cpfBruto ? validarDocumento(cpfBruto) : null;
        if (doc && !doc.ok) throw new Erro(doc.erro);
        const telefone = String(b.telefone ?? "").replace(/\D/g, "").slice(0, 15);
        if (telefone && telefone.length < 10) throw new Erro("WhatsApp inválido: use DDD e número.");

        const { data, error } = await admin.auth.admin.createUser({
          email, password: senha, email_confirm: true, user_metadata: { nome, role },
          ...(porLink ? { app_metadata: { primeiro_acesso: true } } : {}),
        });
        if (error) {
          const colisao = ["email_exists", "user_already_exists"].includes(error.code ?? "") || /already (?:been )?(?:registered|exists)/i.test(error.message);
          throw new Erro(colisao ? "Já existe conta com este e-mail. Confira a conta em Usuários e acessos." : error.message, colisao ? 409 : 400);
        }
        const r = await admin.from("profiles").update({ role, nome, setores, cargo })
          .eq("user_id", data.user.id).select("user_id").single();
        if (r.error) {
          // sem a 0161 (cargo) ainda dá para criar o acesso
          const semCargo = falta0161(r.error.message)
            ? await admin.from("profiles").update({ role, nome, setores }).eq("user_id", data.user.id).select("user_id").single()
            : r;
          if (semCargo.error) {
            await admin.auth.admin.deleteUser(data.user.id).catch(() => undefined);
            throw new Erro("Não foi possível salvar o perfil. Tente de novo.", 500);
          }
        }
        let aviso: string | undefined;
        if ((doc && doc.ok) || telefone) {
          const extra: Record<string, string | null> = { ...(doc && doc.ok ? colunasCpf(doc.valor) : {}), ...(telefone ? { telefone } : {}) };
          const { error: eExtra } = await admin.from("profiles").update(extra).eq("user_id", data.user.id);
          if (eExtra) aviso = /duplicate|unique/i.test(eExtra.message) ? "Acesso criado, mas esse CPF já está em outra conta: confira." : "Acesso criado, mas CPF/WhatsApp não foram salvos.";
        }
        await logAudit({ user_id: a.userId, acao: "usuario_equipe_criado", entidade: "profiles", entidade_id: data.user.id,
          dados_depois: { email, role, setores, cargo, por: diretoria ? "diretoria" : "gestor", convite: porLink } });
        if (!porLink) {
          const site = urlDoSite();
          return NextResponse.json({ ok: true, user_id: data.user.id, aviso, entrar: `${site}/entrar?email=${encodeURIComponent(email)}` });
        }
        const link = await linkDeAcesso(request, email);
        const emailAceito = await enviarConvite(email, nome, setores, link, integral);
        if (!emailAceito) aviso = [aviso, "O acesso foi criado. O provedor de e-mail não confirmou o envio. Use o link gerado para entregar o convite diretamente à pessoa."].filter(Boolean).join(" ");
        return NextResponse.json({ ok: true, user_id: data.user.id, link, aviso, email_aceito: emailAceito });
      }
      // link novo de acesso para quem já está num setor que o ator gere
      case "link": {
        const p = await perfil(b.user_id);
        if (p.role === "admin_central" && !diretoria) throw new Erro("Só a Diretoria gera link para a Diretoria.", 403);
        if (!diretoria && !(p.setores ?? []).some((s) => gere.includes(s as SetorId))) {
          throw new Erro("Você só gera link para quem trabalha num setor que você gere.", 403);
        }
        const { data: u } = await admin.auth.admin.getUserById(p.user_id);
        const email = u.user?.email;
        if (!email) throw new Erro("Essa pessoa não tem e-mail cadastrado.");
        // o link troca a senha: depois que a pessoa criou a senha, só a Diretoria
        // gera (senão um gestor poderia assumir a conta de quem atua em outro setor)
        if (u.user?.app_metadata?.primeiro_acesso !== true && !diretoria) {
          throw new Erro("Essa pessoa já criou a senha. Se esqueceu, ela usa \"Esqueci minha senha\" na tela de entrar.", 403);
        }
        const link = await linkDeAcesso(request, email);
        await logAudit({ user_id: a.userId, acao: "equipe_link_acesso", entidade: "profiles", entidade_id: p.user_id, dados_depois: { email } });
        return NextResponse.json({ ok: true, link });
      }
      default:
        throw new Erro("Ação desconhecida.");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof Erro) return NextResponse.json({ error: e.msg }, { status: e.status });
    console.error("[api/admin/equipe]", e);
    return NextResponse.json({ error: "Falha inesperada." }, { status: 500 });
  }
}
