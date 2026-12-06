import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { credencialCanal, enderecoCanal, type TipoCanalExterno } from "@/lib/atendimento-canais-externos";
import { SETORES_ATENDIMENTO, nomeSetor } from "@/lib/atendimento-rotulos";
import { temSetor } from "@/lib/authz";
import { destinoWebhook } from "@/lib/seguranca/webhook-https";
import { supabaseAdmin } from "@/lib/supabase/admin";

const pagina = "/admin/atendimento/configurar/canais-externos";
const tipos = { email: "E-mail", sms: "SMS", api: "API" } as const;
const avisos = {
  salvo: "Configuração salva.", invalido: "Confira o tipo, nome, setor e remetente da caixa.",
  destino: "Informe um endereço HTTPS público para receber as respostas, sem credenciais nem parâmetros na URL.",
  cofre: "Configure as credenciais desta caixa no ambiente do servidor antes de ativá-la.",
  conflito: "Já existe uma caixa ativa com esse remetente.", falhou: "Não foi possível salvar a caixa.",
};
type Caixa = { id: string; tipo: TipoCanalExterno; nome: string; setor: string; remetente: string | null; endpoint_saida: string | null; ativo: boolean };
async function acesso() {
  const { a } = await acessoAtendimento();
  if (!temSetor(a, "diretoria")) redirect("/admin/atendimento");
  return a;
}
function aviso(tipo: keyof typeof avisos): never { redirect(pagina + "?aviso=" + tipo); }
async function salvar(form: FormData) {
  "use server";
  const ator = await acesso();
  if (ator.somenteLeitura) redirect("/admin/atendimento");
  const campo = (nome: string) => String(form.get(nome) ?? "").trim();
  const id = campo("id");
  const db = supabaseAdmin();
  const anterior = id ? await db.from("atendimento_canais_externos").select("id,tipo").eq("id", id).maybeSingle() : null;
  if (id && !anterior?.data) aviso("falhou");
  if (id && campo("acao") === "desativar") {
    const { error } = await db.from("atendimento_canais_externos").update({ ativo: false }).eq("id", id);
    if (error) aviso("falhou");
    revalidatePath(pagina);
    aviso("salvo");
  }
  const tipo = (anterior?.data?.tipo ?? campo("tipo")) as TipoCanalExterno;
  const nome = campo("nome"), setor = SETORES_ATENDIMENTO.find(s => s === campo("setor"));
  if (!Object.hasOwn(tipos, tipo) || !nome || nome.length > 120 || !setor) aviso("invalido");
  const remetente = tipo === "api" ? null : enderecoCanal(campo("remetente"), tipo);
  if (tipo !== "api" && !remetente) aviso("invalido");
  let destino: string | null = null;
  if (tipo !== "email" && campo("destino")) {
    try {
      const url = destinoWebhook(campo("destino"));
      if (!url.search && url.href.length <= 2048) destino = url.href;
    } catch { /* endereço inválido */ }
    if (!destino) aviso("destino");
  }
  const ativo = !!id && campo("ativo") === "on";
  if (ativo && !credencialCanal(id)) aviso("cofre");
  if (ativo && tipo !== "email" && !destino) aviso("destino");
  const campos = { nome, setor, remetente, endpoint_saida: destino, ativo };
  const { error } = id
    ? await db.from("atendimento_canais_externos").update(campos).eq("id", id)
    : await db.from("atendimento_canais_externos").insert({ ...campos, tipo, id: randomUUID() });
  if (error) aviso(error.code === "23505" ? "conflito" : "falhou");
  revalidatePath(pagina);
  aviso("salvo");
}
function Campos({ caixa }: { caixa?: Caixa }) {
  return <>
    <label>Nome da caixa<input className="campo" name="nome" required maxLength={120} defaultValue={caixa?.nome}/></label>
    <label>Setor de entrada<select className="campo" name="setor" required defaultValue={caixa?.setor ?? ""}><option value="">Selecione o setor</option>{SETORES_ATENDIMENTO.map(s => <option key={s} value={s}>{nomeSetor(s)}</option>)}</select></label>
    {caixa?.tipo !== "api" && <label>Remetente de e-mail ou número de SMS<input className="campo" name="remetente" defaultValue={caixa?.remetente ?? ""}/></label>}
    {caixa?.tipo !== "email" && <label>Destino HTTPS das respostas de SMS ou API<input className="campo" type="url" name="destino" defaultValue={caixa?.endpoint_saida ?? ""}/></label>}
  </>;
}
export default async function CanaisExternos({ searchParams }: { searchParams: Promise<{ aviso?: string }> }) {
  const a = await acesso();
  const { data, error } = await supabaseAdmin().from("atendimento_canais_externos").select("id,tipo,nome,setor,remetente,endpoint_saida,ativo").order("nome");
  const codigo = (await searchParams).aviso ?? "";
  return <div className="space-y-5">
    <CabecalhoPagina titulo="E-mail, SMS e API" eyebrow="Atendimento" subtitulo="Cada caixa recebe as mensagens em seu setor e responde pelo mesmo provedor."/>
    {Object.hasOwn(avisos, codigo) && <p role="status">{avisos[codigo as keyof typeof avisos]}</p>}
    {error ? <p role="alert">Não foi possível consultar os canais externos.</p> : <>
      {!a.somenteLeitura && <form action={salvar} className="cartao grid gap-3 p-5">
        <h2 className="font-semibold">Nova caixa</h2>
        <label>Canal<select className="campo" name="tipo">{Object.entries(tipos).map(([id,n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <Campos/><button className="btn-contorno">Criar caixa desativada</button>
      </form>}
      {!(data ?? []).length && <p>Nenhuma caixa cadastrada.</p>}
      {(data as Caixa[] ?? []).map(c => <article key={c.id} className="cartao space-y-3 p-5">
        <h2 className="font-semibold">{c.nome} · {tipos[c.tipo]} · {c.ativo ? "Ativa" : "Desativada"}</h2>
        <p>Entrada do provedor <code className="break-all">/api/webhooks/{c.tipo}?canal={c.id}</code></p>
        <p>Variável no cofre do servidor <code className="break-all">ATENDIMENTO_CANAL_{c.id.replaceAll("-","").toUpperCase()}</code></p>
        <p>Use JSON com as chaves <code>entrada</code> e <code>saida</code>. A entrada aceita um token Bearer com pelo menos 24 caracteres{c.tipo === "email" ? " ou a assinatura do webhook Resend" : ""}.
          {c.tipo === "email" ? " A saída usa a chave da API Resend e requer remetente verificado." : c.tipo === "sms" ? " A saída envia JSON com para, mensagem e remetente usando o token Bearer do gateway." : " A saída envia o evento mensagem_enviada assinado com HMAC-SHA256 em X-Arini-Signature."}</p>
        {!a.somenteLeitura && <form action={salvar} className="grid gap-3"><input type="hidden" name="id" value={c.id}/><Campos caixa={c}/>
          <label><input type="checkbox" name="ativo" defaultChecked={c.ativo}/> Ativar recebimento e respostas</label>
          <button className="btn-contorno">Salvar caixa</button>
          {c.ativo && <button className="btn-contorno" name="acao" value="desativar" formNoValidate>Desativar imediatamente</button>}
        </form>}
      </article>)}
    </>}
  </div>;
}
