import Link from "next/link";
import { procurarPessoaImobiliaria } from "@/lib/imovel/origem-negocios";
import { notFound, redirect } from "next/navigation";
import { exigirSetor } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { PAPEIS_IMOVEL } from "@/lib/registros";
import EnviarDocumentoCliente, { SituacaoDocumento } from "@/components/crm/EnviarDocumentoCliente";

export default async function PessoaImobiliaria({ params }: PageProps<"/admin/pessoas/[tipo]/[id]">) {
  const { tipo, id } = await params;
  if (!["cliente","proprietario"].includes(tipo) || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = tipo === "cliente"
    ? await exigirSetor("juridico","administrativo","diretoria")
    : await exigirSetor("juridico","administrativo","operacoes","comercial","diretoria");
  const cliente = tipo === "cliente", db = supabaseAdmin();
  const verDocs = cliente && user.setores.some((s) => ["juridico","administrativo","diretoria"].includes(s));
  const [p, vinculos, docs] = await Promise.all([
    db.from(cliente ? "crm_clientes_equipe" : "crm_proprietarios_equipe").select("id,nome,email,telefone,cidade,observacoes,ativo").eq("id", id).maybeSingle(),
    db.from("crm_imovel_partes").select("id,papel,observacao,imovel:properties(id,codigo,titulo)").eq(cliente ? "cliente_id" : "proprietario_id", id).order("created_at"),
    verDocs ? db.from("crm_documentos_clientes").select("id,descricao,status,arquivo_privado").eq("cliente_id", id).order("created_at", { ascending: false }) : { data: [], error: null },
  ]);
  if (p.error || vinculos.error || docs.error) throw new Error("Não foi possível ler a ficha imobiliária.");
  if(!p.data){
    const pessoa=await procurarPessoaImobiliaria(id,cliente?"cliente":"proprietario",false);
    if(pessoa)redirect(`/admin/pessoas/${tipo}/${pessoa}`);
    notFound();
  }
  return <div className="max-w-4xl space-y-5">
    <Link className="text-sm text-verde underline" href={`/admin/registros/${cliente ? "clientes" : "proprietarios"}-equipe`}>Voltar ao cadastro</Link>
    <h1 className="text-3xl font-semibold">{p.data.nome}</h1>
    <div className="cartao space-y-1 p-5 text-sm"><p>{p.data.ativo ? "Cadastro ativo" : "Cadastro inativo"}</p>
      {p.data.telefone && <p>Telefone: {p.data.telefone}</p>}{p.data.email && <p>E-mail: {p.data.email}</p>}
      {p.data.cidade && <p>Cidade: {p.data.cidade}</p>}{p.data.observacoes && <p className="whitespace-pre-wrap">{p.data.observacoes}</p>}</div>
    <section className="cartao space-y-2 p-5"><h2 className="font-semibold">Imóveis vinculados</h2>
      {!vinculos.data?.length && <p>Nenhum imóvel vinculado.</p>}{(vinculos.data ?? []).map((v) => {
        const i = Array.isArray(v.imovel) ? v.imovel[0] : v.imovel;
        return i && <p key={v.id}><Link className="text-verde underline" href={`/admin/captacao/${i.id}`}>{i.codigo} · {i.titulo}</Link> · {PAPEIS_IMOVEL.find(([k]) => k === v.papel)?.[1]}{v.observacao && ` · ${v.observacao}`}</p>;
      })}
    </section>
    {verDocs && <section className="cartao space-y-3 p-5"><h2 className="font-semibold">Documentos do cliente</h2>
      {user.equipe_acesso !== "leitura" && <EnviarDocumentoCliente id={id} />}
      {!docs.data?.length && <p>Nenhum documento anexado.</p>}{(docs.data ?? []).map((doc) => <div key={doc.id} className="flex flex-wrap items-center gap-3 text-sm">
        <span>{doc.descricao ?? "Documento"} · {doc.status}</span>
        {user.equipe_acesso !== "leitura" && <SituacaoDocumento key={doc.status} cliente={id} documento={doc.id} status={doc.status} />}
        {doc.arquivo_privado && <a className="text-verde underline" href={`/api/admin/clientes/${id}/documentos?documento=${doc.id}`}>Baixar</a>}</div>)}
    </section>}
  </div>;
}
