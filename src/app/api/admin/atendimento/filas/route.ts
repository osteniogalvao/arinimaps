import { NextResponse } from "next/server";
import { atorAtendimento, papelAtendimento, podeVer, eventoAtendimento } from "@/lib/atendimento";
import { logAudit } from "@/lib/audit";
import { supabaseAdmin } from "@/lib/supabase/admin";

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const erro = (m: string, s = 400) => NextResponse.json({ error: m }, { status: s });
const resposta = (obj: unknown) => NextResponse.json(obj, { headers: { "Cache-Control": "private,no-store" } });
const dbErro = (e: {code?:string;message:string}) => e.code === "P0001" ? erro(e.message,409) : erro("Não foi possível salvar os dados da Caixa.", 503);
const tipos = ["texto","numero","link","data","lista","booleano"];
const canais = ["whatsapp","instagram","facebook","messenger","telegram","email","sms","site","api"];
const texto = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0,max) : "";

export async function GET(req: Request) {
  const a = await atorAtendimento();
  if (!a) return erro("Acesso ao Atendimento necessário.",403);
  const id = new URL(req.url).searchParams.get("conversa");
  if (!id || !UUID.test(id)) return erro("Informe a conversa.");
  const db = supabaseAdmin();
  const c = await db.from("atendimento_conversas").select("id,setor,responsavel,fila_equipe_id,fila_caixa_id,empresa_contato_id,atributos_conversa,atributos_contato").eq("id",id).maybeSingle();
  if (c.error) return erro("Falha ao consultar a conversa.",503);
  if (!c.data || !podeVer(a, await papelAtendimento(a),c.data)) return erro("Conversa indisponível.",403);
  const [filas, atributos, sla, empresas] = await Promise.all([
    db.from("atendimento_filas").select("id,tipo,nome").eq("ativo",true).order("nome"),
    db.from("atendimento_atributos").select("id,chave,nome,tipo,opcoes,aplica_a").order("nome"),
    db.rpc("fn_atendimento_sla_fila",{p_conversa:id}),
    db.from("atendimento_empresas").select("id,nome").order("nome"),
  ]);
  if (filas.error || atributos.error || sla.error || empresas.error) return erro("Falha ao carregar a organização da conversa.",503);
  return resposta({ conversa:c.data,empresas:empresas.data,filas:filas.data,atributos:atributos.data,sla:sla.data?.[0] ?? null,edita:!a.somenteLeitura });
}

export async function POST(req: Request) {
  const a = await atorAtendimento();
  if (!a || a.somenteLeitura) return erro("Acesso de edição ao Atendimento necessário.",403);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) return erro("Dados inválidos.");
  const db = supabaseAdmin();
  if (b.acao === "organizar" || b.acao === "valor") {
    if (!UUID.test(String(b.conversa))) return erro("Conversa inválida.");
    const c = await db.from("atendimento_conversas").select("id,setor,responsavel,fila_equipe_id,fila_caixa_id").eq("id",b.conversa).maybeSingle();
    if (c.error) return erro("Falha ao consultar a conversa.",503);
    if (!c.data || !podeVer(a,await papelAtendimento(a),c.data)) return erro("Conversa indisponível.",403);
    if (b.acao === "valor") {
      if (!UUID.test(String(b.atributo))) return erro("Atributo inválido.");
      const r = await db.rpc("fn_atendimento_valor_atributo",{p_conversa:c.data.id,p_atributo:b.atributo,p_valor:b.valor ?? null});
      if (r.error) return dbErro(r.error);
    } else {
      const destinos = {equipe:b.equipe,caixa:b.caixa===undefined?c.data.fila_caixa_id:b.caixa};
      for (const [tipo,id] of Object.entries(destinos)) {
        if (id === null) continue;
        if (typeof id !== "string" || !UUID.test(id)) return erro("Fila inválida.");
        const f = await db.from("atendimento_filas").select("id").eq("tipo",tipo).eq("id",id).eq("ativo",true).maybeSingle();
        if (f.error || !f.data) return erro("A fila precisa estar ativa.");
      }
      const r = await db.from("atendimento_conversas").update({fila_equipe_id:b.equipe,fila_caixa_id:destinos.caixa}).eq("id",c.data.id);
      if (r.error) return dbErro(r.error);
      await eventoAtendimento({conversa_id:c.data.id,acao:"transferencia",autor:a.userId,texto:"Equipe e caixa de entrada atualizadas."});
    }
    return resposta({ok:true});
  }
  if (!a.administradorCaixa) return erro("A gestão de filas requer administração da Caixa.",403);
  const id = b.id ?? null;
  if (id !== null && (typeof id !== "string" || !UUID.test(id))) return erro("Identificador inválido.");
  const nome = texto(b.nome,150);
  if (!nome) return erro("Informe um nome.");
  if (b.acao === "fila") {
    if (!["equipe","caixa"].includes(b.tipo) || (b.tipo==="caixa" && !canais.includes(b.canal))) return erro("Tipo de fila ou canal inválido.");
    if (!Array.isArray(b.membros) || b.membros.length>1000 || b.membros.some((v: unknown)=>typeof v!=="string" || !UUID.test(v))) return erro("Membros inválidos.");
    if (!Array.isArray(b.horarios) || b.horarios.length>7) return erro("Horários inválidos.");
    for (const h of b.horarios) if (!Number.isInteger(h?.dia_semana) || h.dia_semana<0 || h.dia_semana>6 || typeof h.aberto!=="boolean" ||
      !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(h.abre) || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(h.fecha)) return erro("Confira o expediente.");
    if (b.politica_id && !UUID.test(b.politica_id)) return erro("Política inválida.");
    const r = await db.rpc("fn_atendimento_salvar_fila",{p_id:id,p_tipo:b.tipo,p_nome:nome,p_descricao:texto(b.descricao,2000),
      p_canal:b.tipo==="caixa"?b.canal:null,p_ativo:b.ativo!==false,p_politica:b.tipo==="caixa"?b.politica_id||null:null,
      p_fuso:texto(b.fuso,90)||"America/Sao_Paulo",p_horarios:b.tipo==="caixa"?b.horarios:[],p_membros:b.membros});
    if (r.error) return dbErro(r.error);
  } else if (b.acao === "sla") {
    const prazos: Record<string,number|null>={};
    for (const k of ["primeira_resposta_min","proxima_resposta_min","resolucao_min"]) {
      if (b[k]==null || b[k]==="") { prazos[k]=null;continue; }
      const v=Number(b[k]); if (!Number.isInteger(v) || v<1 || v>525600) return erro("Informe prazos entre 1 minuto e 1 ano.");
      prazos[k]=v;
    }
    const r=await db.from("atendimento_politicas_sla").upsert({...(id?{id}:{}),nome,descricao:texto(b.descricao,2000),...prazos,apenas_horario_comercial:b.apenas_horario_comercial===true});
    if (r.error) return dbErro(r.error);
  } else if (b.acao==="atributo") {
    if (!tipos.includes(b.tipo) || !["contato","conversa"].includes(b.aplica_a) || !/^[a-zA-Z][\w-]{0,59}$/.test(b.chave)) return erro("Chave, tipo ou aplicação inválidos.");
    const opcoes=Array.isArray(b.opcoes)?[...new Set(b.opcoes.map((v:unknown)=>texto(v,100)).filter(Boolean))].slice(0,100):[];
    if (b.tipo==="lista" && !opcoes.length) return erro("Informe opções da lista.");
    const linha={nome,descricao:texto(b.descricao,2000),opcoes};
    const r=id ? await db.from("atendimento_atributos").update(linha).eq("id",id)
      : await db.from("atendimento_atributos").insert({...linha,tipo:b.tipo,aplica_a:b.aplica_a,chave:b.chave});
    if (r.error) return dbErro(r.error);
  } else return erro("Ação desconhecida.");
  await logAudit({user_id:a.userId,acao:"atendimento_configurou_"+b.acao,entidade:"atendimento",entidade_id:id || undefined});
  return resposta({ok:true});
}
