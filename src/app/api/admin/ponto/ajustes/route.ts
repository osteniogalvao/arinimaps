import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { notificar } from "@/lib/notificacoes";
import { conferirArquivo } from "@/lib/seguranca/arquivos";

/**
 * O funcionário envia o atestado à Diretoria. O gestor recebe o período da ausência.
 */
async function pedirAtestado(a: NonNullable<Awaited<ReturnType<typeof ator>>>, form: FormData) {
  const data = String(form.get("data") ?? "");
  const fim = String(form.get("data_fim") ?? "") || data;
  const motivo = String(form.get("motivo") ?? "").trim().slice(0, 1000) || "Atestado médico";
  const arquivo = form.get("arquivo");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) return NextResponse.json({ error: "Informe o período do atestado." }, { status: 400 });
  if (fim < data) return NextResponse.json({ error: "O último dia vem depois do primeiro." }, { status: 400 });
  if (!(arquivo instanceof File)) return NextResponse.json({ error: "Anexe o atestado (PDF ou foto)." }, { status: 400 });
  const conf = await conferirArquivo(arquivo, ["pdf", "jpg", "png", "webp", "heic"], 15 * 1024 * 1024);
  if (!conf.ok) return NextResponse.json({ error: conf.erro }, { status: 400 });
  const admin = supabaseAdmin();
  const path = `atestados/${a.userId}/${crypto.randomUUID()}.${conf.arquivo.ext}`;
  const up = await admin.storage.from("docs").upload(path, conf.arquivo.bytes, { contentType: conf.arquivo.contentType });
  if (up.error) return NextResponse.json({ error: "Não foi possível guardar o arquivo." }, { status: 500 });
  const linha = { user_id: a.userId, tipo: "atestado", data, data_fim: fim, motivo, anexo_path: path, anexo_nome: arquivo.name.slice(0, 200) };
  const { data: novo, error } = await admin.from("ponto_ajustes").insert(linha).select("id").single();
  if (error) return NextResponse.json({ error: "Não foi possível registrar o atestado. A migration 0188 já foi rodada?" }, { status: 400 });
  await logAudit({ user_id: a.userId, acao: "ponto_atestado_enviado", entidade: "ponto_ajustes", entidade_id: novo.id, dados_depois: { data, data_fim: fim } });
  // Diretoria e gestores de algum setor da pessoa
  const [{ data: eu }, { data: equipe }] = await Promise.all([
    admin.from("profiles").select("nome, setores").eq("user_id", a.userId).maybeSingle(),
    admin.from("profiles").select("user_id, role, setores, setores_gestor").in("role", ["admin_central", "analista_arini"]).eq("ativo", true),
  ]);
  const meus = (eu?.setores ?? []) as string[];
  const periodo = data === fim ? new Date(`${data}T12:00:00`).toLocaleDateString("pt-BR")
    : `${new Date(`${data}T12:00:00`).toLocaleDateString("pt-BR")} a ${new Date(`${fim}T12:00:00`).toLocaleDateString("pt-BR")}`;
  for (const p of equipe ?? []) {
    if (p.user_id === a.userId) continue;
    const gestor = ((p.setores_gestor ?? []) as string[]).some((s) => meus.includes(s));
    const diretoria = p.role === "admin_central" || ((p.setores ?? []) as string[]).includes("diretoria");
    if (gestor || diretoria)
      await notificar(p.user_id, "info", `${diretoria ? "Atestado" : "Ausência"} de ${eu?.nome ?? "alguém da equipe"}`, periodo, diretoria ? "/admin/ponto/equipe" : "/admin/ponto/ausencias", `ponto_ajuste:${novo.id}`);
  }
  return NextResponse.json({ ok: true });
}

/**
 * Ajustes de ponto: o colaborador pede (incluir marcação esquecida,
 * desconsiderar marcação errada ou abonar o dia) e a Diretoria decide.
 * Quem pede não decide o próprio ajuste.
 */
export async function POST(request: Request) {
  const a = await ator();
  if (!a?.ehArini) return NextResponse.json({ error: "Restrito à equipe." }, { status: 403 });
  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) return pedirAtestado(a, await request.formData());
  const b = await request.json().catch(() => ({}));
  const tipo = String(b.tipo ?? "");
  const motivo = String(b.motivo ?? "").trim().slice(0, 1000);
  const data = String(b.data ?? "");
  if (!["incluir", "desconsiderar", "abono"].includes(tipo)) return NextResponse.json({ error: "Tipo de ajuste inválido." }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return NextResponse.json({ error: "Informe o dia." }, { status: 400 });
  if (motivo.length < 5) return NextResponse.json({ error: "Explique o motivo." }, { status: 400 });
  const linha: Record<string, unknown> = { user_id: a.userId, tipo, data, motivo };
  if (tipo === "incluir") {
    const h = String(b.hora ?? "");
    if (!/^\d{2}:\d{2}$/.test(h)) return NextResponse.json({ error: "Informe a hora da marcação." }, { status: 400 });
    linha.horario = new Date(`${data}T${h}:00-03:00`).toISOString();
  }
  if (tipo === "desconsiderar") {
    if (typeof b.marcacao_id !== "string") return NextResponse.json({ error: "Escolha a marcação." }, { status: 400 });
    linha.marcacao_id = b.marcacao_id;
  }
  const admin = supabaseAdmin();
  const { data: novo, error } = await admin.from("ponto_ajustes").insert(linha).select("id").single();
  if (error) return NextResponse.json({ error: "Não foi possível pedir o ajuste." }, { status: 400 });
  await logAudit({ user_id: a.userId, acao: "ponto_ajuste_pedido", entidade: "ponto_ajustes", entidade_id: novo.id, dados_depois: linha });
  const { data: dir } = await admin.from("profiles").select("user_id").eq("role", "admin_central").eq("ativo", true);
  for (const d of dir ?? []) {
    if (d.user_id !== a.userId) await notificar(d.user_id, "info", "Ajuste de ponto para decidir", motivo, "/admin/ponto/equipe", `ponto_ajuste:${novo.id}`);
  }
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: Request) {
  const a = await ator();
  if (!temSetor(a, "diretoria")) return NextResponse.json({ error: "Só a Diretoria decide ajustes de ponto." }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const aprovar = b.decisao === "aprovar";
  const resposta = String(b.resposta ?? "").trim().slice(0, 1000);
  if (!aprovar && resposta.length < 5) return NextResponse.json({ error: "Explique por que o ajuste foi recusado." }, { status: 400 });
  const admin = supabaseAdmin();
  const { data: aj } = await admin.from("ponto_ajustes").select("*").eq("id", b.id).eq("status", "pendente").maybeSingle();
  if (!aj) return NextResponse.json({ error: "Ajuste não encontrado ou já decidido." }, { status: 404 });
  if (aj.user_id === a!.userId) return NextResponse.json({ error: "Ninguém decide o próprio ajuste." }, { status: 403 });
  const decisao = await admin.from("ponto_ajustes").update({
    status: aprovar ? "aprovado" : "reprovado", decidido_por: a!.userId, decidido_em: new Date().toISOString(), resposta: resposta || null,
  }).eq("id", aj.id).eq("status","pendente").select("id").maybeSingle();
  if(decisao.error||!decisao.data)return NextResponse.json({error:"Não foi possível confirmar a decisão. Atualize o pedido."},{status:409});
  const antes = aj.tipo === "atestado" ? { tipo: aj.tipo, status: aj.status, data: aj.data, data_fim: aj.data_fim } : aj;
  await logAudit({ user_id: a!.userId, acao: aprovar ? "ponto_ajuste_aprovado" : "ponto_ajuste_recusado", entidade: "ponto_ajustes", entidade_id: aj.id, dados_antes: antes });
  await notificar(aj.user_id, aprovar ? "info" : "atencao", aprovar ? "Seu ajuste de ponto foi aprovado" : "Seu ajuste de ponto foi recusado",
    resposta || null, "/admin/ponto");
  return NextResponse.json({ ok: true });
}
