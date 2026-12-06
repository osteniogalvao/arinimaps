import Link from "next/link";
import { procurarPessoaImobiliaria } from "@/lib/imovel/origem-negocios";
import { notFound, redirect } from "next/navigation";
import { Building2, MessageCircle } from "lucide-react";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirSetor } from "@/lib/setores-servidor";
import { STATUS_LABEL, formatBRL } from "@/lib/format";
import { CabecalhoPagina, Etiqueta, Vazio } from "@/components/ui/Pagina";
import { Secao, dataBR } from "@/components/admin/Painel";
import { CODIGO, TABELA, TABELA_CAIXA, TBODY, TH, THEAD, TR } from "@/components/admin/estilos";
import LinhaLink from "@/components/admin/LinhaLink";

export const metadata = { title: "Proprietário" };

const UUID = /^[0-9a-f-]{36}$/i;
const ATIVOS = ["aprovado", "ativo"];
const EM_ANALISE = ["solicitado", "em_analise", "pendente"];

/**
 * Ficha do proprietário (tela do CRM da Arini Negócios): dados de contato,
 * situação do cadastro e os imóveis dele, cada um abrindo a ficha do imóvel.
 */
export default async function FichaProprietario({ params }: PageProps<"/admin/proprietarios/[id]">) {
  await exigirSetor("operacoes", "administrativo", "comercial", "juridico");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const admin = supabaseAdmin();

  const { data: dono, error: erroDono } = await admin.from("owners")
    .select("id, status, motivo_pendencia, aceite_termos_at, created_at, profile_id, profile:profiles(nome, telefone, cpf_cnpj)")
    .eq("id", id).maybeSingle();
  if(erroDono)throw Error("Falha ao consultar o proprietário.");
  if(!dono){
    const pessoa=await procurarPessoaImobiliaria(id,"proprietario",true);
    if(pessoa)redirect(`/admin/pessoas/proprietario/${pessoa}`);
    notFound();
  }
  const perfil = dono.profile as unknown as { nome: string; telefone: string | null; cpf_cnpj: string | null } | null;

  const [{ data: imoveis }, usuario] = await Promise.all([
    admin.from("properties").select("id, codigo, titulo, tipo, status, valor, created_at")
      .eq("owner_id", id).eq("demonstracao", false).order("created_at", { ascending: false }).limit(200),
    admin.auth.admin.getUserById(dono.profile_id as string).catch(() => null),
  ]);
  const email = usuario?.data?.user?.email ?? null;
  const lista = (imoveis ?? []) as { id: string; codigo: string; titulo: string | null; tipo: string; status: string; valor: number | null; created_at: string }[];
  const fone = perfil?.telefone?.replace(/\D/g, "") ?? "";
  const status = dono.status as string;

  return (
    <div className="max-w-5xl space-y-8">
      <Link href="/admin/proprietarios" className="text-sm text-texto-2 hover:text-texto">← Proprietários</Link>
      <CabecalhoPagina eyebrow="Proprietário" titulo={perfil?.nome || "Sem nome"}
        subtitulo={<>Cadastro desde {dataBR(dono.created_at as string)}</>}
        acoes={fone ? (
          <a href={`https://wa.me/${fone}`} target="_blank" rel="noreferrer" className="btn-verde inline-flex items-center gap-2 px-4 py-2.5 text-sm">
            <MessageCircle className="size-4" /> WhatsApp
          </a>
        ) : undefined} />

      <Secao titulo="Dados">
        <dl className="cartao grid gap-4 p-6 text-[0.95rem] sm:grid-cols-2">
          <div><dt className="text-xs text-texto-2">Situação do cadastro</dt>
            <dd className="mt-1"><Etiqueta tom={ATIVOS.includes(status) ? "verde" : EM_ANALISE.includes(status) ? "ouro" : "neutro"}>{STATUS_LABEL[status] ?? status.replace("_", " ")}</Etiqueta></dd></div>
          <div><dt className="text-xs text-texto-2">Telefone</dt><dd className="mt-1 text-texto">{perfil?.telefone || "—"}</dd></div>
          <div><dt className="text-xs text-texto-2">E-mail</dt><dd className="mt-1 break-all text-texto">{email || "—"}</dd></div>
          <div><dt className="text-xs text-texto-2">CPF/CNPJ</dt><dd className="mt-1 text-texto">{perfil?.cpf_cnpj ? "Informado (protegido)" : "—"}</dd></div>
          <div><dt className="text-xs text-texto-2">Aceite dos termos</dt><dd className="mt-1 text-texto">{dono.aceite_termos_at ? dataBR(dono.aceite_termos_at as string) : "—"}</dd></div>
          {dono.motivo_pendencia && <div className="sm:col-span-2"><dt className="text-xs text-texto-2">Pendência</dt><dd className="mt-1 text-texto">{dono.motivo_pendencia as string}</dd></div>}
        </dl>
      </Secao>

      <Secao titulo={`Imóveis (${lista.length})`}>
        {!lista.length ? <Vazio icone={Building2} titulo="Nenhum imóvel deste proprietário" /> : (
          <div className={TABELA_CAIXA}>
            <table className={TABELA}>
              <thead><tr className={THEAD}>
                <th className={TH}>Código</th><th className={TH}>Imóvel</th><th className={TH}>Tipo</th><th className={TH}>Valor</th><th className={TH}>Status</th><th className={TH}>Entrada</th>
              </tr></thead>
              <tbody className={TBODY}>
                {lista.map((i) => (
                  <LinhaLink key={i.id} href={`/admin/imoveis/${i.id}`} rotulo={`Abrir ${i.codigo}`} className={TR}>
                    <td className={"px-4 py-3.5 " + CODIGO}>{i.codigo}</td>
                    <td className="px-4 py-3.5 text-texto">{i.titulo || "—"}</td>
                    <td className="px-4 py-3.5 capitalize text-texto-2">{i.tipo}</td>
                    <td className="px-4 py-3.5 tabular-nums">{i.valor != null ? formatBRL(Number(i.valor)) : "—"}</td>
                    <td className="px-4 py-3.5"><Etiqueta>{STATUS_LABEL[i.status] ?? i.status.replace("_", " ")}</Etiqueta></td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-texto-2">{dataBR(i.created_at)}</td>
                  </LinhaLink>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Secao>
    </div>
  );
}
