import { randomUUID } from "node:crypto";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { acessoAtendimento } from "@/lib/atendimento-acesso";
import { SETORES_ATENDIMENTO, nomeSetor } from "@/lib/atendimento-rotulos";
import { temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  identificadorLinhaValido,
  segredoLinha,
  type Linha,
  type ProvedorLinha,
} from "@/lib/whatsapp/linhas";

const pagina = "/admin/atendimento/configurar/linhas-whatsapp";
const nomes = {
  evolution: "Evolution",
  cloud_api: "Cloud API",
  cloud_api_coexistence: "Cloud API em coexistência",
} as const;
const avisos = {
  salvo: "Linha salva.",
  dados: "Confira os dados, a caixa ativa e o identificador exclusivo da linha.",
  cofre: "Configure a credencial da linha no cofre do servidor antes de ativar.",
  falhou: "Não foi possível salvar a linha.",
};
async function acesso() {
  const { a } = await acessoAtendimento();
  if (!temSetor(a, "diretoria")) redirect("/admin/atendimento");
  return a;
}
function terminar(c: keyof typeof avisos): never {
  redirect(pagina + "?aviso=" + c);
}
async function salvar(form: FormData) {
  "use server";
  const a = await acesso();
  if (a.somenteLeitura) redirect("/admin/atendimento");
  const db = supabaseAdmin();
  const campo = (n: string) => String(form.get(n) ?? "").trim();
  const id = campo("id");
  if (id && campo("acao") === "desativar") {
    const { error } = await db.from("atendimento_linhas_whatsapp").update({ ativa: false }).eq("id", id);
    if (error) terminar("falhou");
    revalidatePath(pagina);
    terminar("salvo");
  }
  const ant = id
    ? (
        await db
          .from("atendimento_linhas_whatsapp")
          .select("id,provedor,identificador")
          .eq("id", id)
          .maybeSingle()
      ).data
    : null;
  if (id && !ant) terminar("dados");
  const provedor = (ant?.provedor ?? campo("provedor")) as ProvedorLinha,
    identificador = ant?.identificador ?? campo("identificador");
  const setor = SETORES_ATENDIMENTO.find((s) => s === campo("setor")),
    nome = campo("nome"),
    caixa = campo("caixa");
  if (
    !Object.hasOwn(nomes, provedor) ||
    !identificadorLinhaValido(provedor, identificador) ||
    !nome ||
    nome.length > 120 ||
    !setor
  )
    terminar("dados");
  const fila = await db
    .from("atendimento_filas")
    .select("id")
    .eq("id", caixa)
    .eq("tipo", "caixa")
    .eq("canal", "whatsapp")
    .eq("ativo", true)
    .maybeSingle();
  if (!fila.data) terminar("dados");
  const ativa = !!ant && campo("ativa") === "on";
  if (ativa && !segredoLinha({ id, provedor, identificador })) terminar("cofre");
  const campos = { nome, caixa_id: caixa, setor, ativa };
  const { error } = id
    ? await db.from("atendimento_linhas_whatsapp").update(campos).eq("id", id)
    : await db
        .from("atendimento_linhas_whatsapp")
        .insert({ ...campos, id: randomUUID(), provedor, identificador });
  if (error) terminar(error.code === "23505" ? "dados" : "falhou");
  revalidatePath(pagina);
  terminar("salvo");
}
type Caixa = { id: string; nome: string };
function Campos({ linha, caixas }: { linha?: Linha; caixas: Caixa[] }) {
  return (
    <>
      <label>
        Nome da linha
        <input required className="campo" name="nome" maxLength={120} defaultValue={linha?.nome} />
      </label>
      <label>
        Caixa
        <select className="campo" name="caixa" required defaultValue={linha?.caixa_id ?? ""}>
          <option value="">Escolha a caixa</option>
          {caixas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
      </label>
      <label>
        Setor de entrada
        <select className="campo" name="setor" required defaultValue={linha?.setor ?? ""}>
          <option value="">Escolha o setor</option>
          {SETORES_ATENDIMENTO.map((s) => (
            <option key={s} value={s}>
              {nomeSetor(s)}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
export default async function Linhas({ searchParams }: { searchParams: Promise<{ aviso?: string }> }) {
  const a = await acesso(),
    db = supabaseAdmin();
  const [r, f] = await Promise.all([
    db
      .from("atendimento_linhas_whatsapp")
      .select("id,nome,provedor,identificador,caixa_id,setor,ativa")
      .order("nome"),
    db
      .from("atendimento_filas")
      .select("id,nome")
      .eq("tipo", "caixa")
      .eq("canal", "whatsapp")
      .eq("ativo", true)
      .order("nome"),
  ]);
  const aviso = (await searchParams).aviso ?? "";
  return (
    <div className="space-y-5">
      <CabecalhoPagina
        eyebrow="Atendimento"
        titulo="Outras linhas do WhatsApp"
        subtitulo="Associe uma instância da Evolution ou um número da Cloud API à caixa e ao setor responsáveis."
      />
      <Link href="/admin/atendimento/canais" className="text-verde underline">
        Canais de atendimento
      </Link>
      {Object.hasOwn(avisos, aviso) && <p role="status">{avisos[aviso as keyof typeof avisos]}</p>}
      {r.error || f.error ? (
        <p role="alert">Não foi possível consultar as linhas.</p>
      ) : (
        <>
          {!a.somenteLeitura && (
            <form action={salvar} className="cartao grid gap-3 p-5">
              <h2 className="font-semibold">Nova linha</h2>
              <Campos caixas={f.data} />
              <label>
                Provedor
                <select className="campo" name="provedor">
                  {Object.entries(nomes).map(([k, n]) => (
                    <option value={k} key={k}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Nome da instância Evolution ou ID do número na Meta
                <input className="campo" required name="identificador" maxLength={100} />
              </label>
              <button className="btn-contorno">Cadastrar linha desativada</button>
            </form>
          )}
          {!r.data.length && <p>Nenhuma linha adicional cadastrada.</p>}
          {(r.data as Linha[]).map((l) => (
            <section className="cartao space-y-3 p-5" key={l.id}>
              <h2 className="font-semibold">
                {l.nome} · {nomes[l.provedor]} · {l.ativa ? "Ativa" : "Desativada"}
              </h2>
              <p>
                Webhook da linha <code className="break-all">/api/webhooks/whatsapp/linhas/{l.id}</code>
              </p>
              <p>
                Variável do cofre{" "}
                <code className="break-all">
                  ATENDIMENTO_WHATSAPP_{l.id.replaceAll("-", "").toUpperCase()}
                </code>
              </p>
              <p>
                {l.provedor === "evolution"
                  ? "Configure um objeto JSON com base_url HTTPS, envio (chave da instância) e entrada (segredo com 24 ou mais caracteres, no cabeçalho x-arini-token do webhook). O pareamento é feito no provedor."
                  : "Configure um objeto JSON com envio (token do número), entrada (segredo do aplicativo Meta) e verificacao (token de verificação do webhook). O cadastro do número e a aprovação da coexistência são feitos na Meta."}
              </p>
              {!a.somenteLeitura && (
                <form action={salvar} className="grid gap-3">
                  <input type="hidden" name="id" value={l.id} />
                  <Campos linha={l} caixas={f.data} />
                  <label>
                    <input type="checkbox" name="ativa" defaultChecked={l.ativa} /> Ativar entrada e respostas
                  </label>
                  <button className="btn-contorno">Salvar linha</button>
                  {l.ativa && (
                    <button name="acao" value="desativar" formNoValidate className="btn-contorno">
                      Desativar agora
                    </button>
                  )}
                </form>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
