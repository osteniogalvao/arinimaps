import Link from "next/link";
import { exigirSetor } from "@/lib/setores-servidor";
import { lerContratosJuridico } from "@/lib/juridico-servidor";
import { CATEGORIAS, ETAPA_LABEL, ITBI_LABEL, type ItbiId } from "@/lib/juridico-setor";
import { CabecalhoPagina, Etiqueta } from "@/components/ui/Pagina";
import { aba, CODIGO, TABELA, TABELA_CAIXA, TBODY, TH, THEAD, TR } from "@/components/admin/estilos";
import { dataBR } from "@/components/admin/Painel";
import { formatBRL } from "@/lib/format";
import QuadroContratos from "@/components/admin/juridico/QuadroContratos";
import AvisoMigration from "@/components/admin/juridico/AvisoMigration";

export const metadata = { title: "Contratos do Jurídico" };

/**
 * "Gerenciar os contratos dos seus imóveis" (Setor 02 §5, §7 e §17): contratos
 * separados por categoria, com contagem por pasta, quadro arrastável por etapa
 * (Entrada → Ativo) e lista com os mesmos dados. Exclusividade perto de
 * vencer fica em vermelho; ITBI pendente e documentos faltando aparecem no cartão.
 */
export default async function ContratosJuridico({ searchParams }: PageProps<"/admin/juridico/contratos">) {
  const user = await exigirSetor("juridico", "diretoria", "comercial", "operacoes", "administrativo");
  const sp = await searchParams;
  const cat = typeof sp.cat === "string" ? sp.cat : "todos";
  const ver = sp.ver === "lista" ? "lista" : "quadro";
  const arquivo = sp.arquivo === "1";
  const { contratos, semMigration } = await lerContratosJuridico({ incluirEncerrados: arquivo });
  const podeMover = user.setores.includes("juridico") || user.setores.includes("diretoria");
  const filtrados = contratos.filter((c) => cat === "todos" || c.tipo === cat);
  const link = (o: Record<string, string>) => {
    const p = new URLSearchParams({ ...(cat !== "todos" ? { cat } : {}), ...(ver !== "quadro" ? { ver } : {}), ...(arquivo ? { arquivo: "1" } : {}), ...o });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/admin/juridico/contratos${p.size ? `?${p}` : ""}`;
  };
  const vencendo = contratos.filter((c) => c.vencendo).length;

  return (
    <div className="space-y-6">
      <CabecalhoPagina eyebrow="Jurídico" titulo="Contratos dos imóveis"
        subtitulo="Cada contrato fica na pasta do seu tipo e anda pelas etapas, de Entrada até Ativo. Arraste o cartão para mover. Para cadastrar um contrato novo, use Cadastrar contrato."
        acoes={<Link href="/admin/registros/contratos" className="btn-verde px-4 py-2.5 text-sm">Cadastrar contrato</Link>} />
      {semMigration ? <AvisoMigration /> : (
        <>
          {vencendo > 0 && (
            <Link href="/admin/juridico/prazos" className="cartao block border-critico/50 bg-critico/10 px-5 py-3 text-sm font-semibold text-critico">
              {vencendo} termo(s) de exclusividade perto de vencer ou vencido(s). Ver prazos →
            </Link>
          )}
          <nav className="flex flex-wrap gap-2">
            <Link href={link({ cat: "" })} className={aba(cat === "todos")}>Todos <span className="tabular-nums opacity-80">{contratos.length}</span></Link>
            {CATEGORIAS.map((c) => {
              const n = contratos.filter((x) => x.tipo === c.id).length;
              if (!n && c.id === "outro") return null;
              return <Link key={c.id} href={link({ cat: c.id })} className={aba(cat === c.id)}>{c.rotulo} <span className="tabular-nums opacity-80">{n}</span></Link>;
            })}
          </nav>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Link href={link({ ver: "" })} className={aba(ver === "quadro")}>Quadro</Link>
            <Link href={link({ ver: "lista" })} className={aba(ver === "lista")}>Lista</Link>
            <Link href={link({ arquivo: arquivo ? "" : "1" })} className="text-texto-2 underline underline-offset-4 hover:text-texto">
              {arquivo ? "Esconder encerrados" : "Mostrar encerrados (arquivo morto)"}
            </Link>
          </div>
          {ver === "quadro" ? (
            <QuadroContratos podeMover={podeMover} base="/admin/juridico/contratos" contratos={filtrados.map((c) => ({
              id: c.id, codigo: c.codigo, tipoRotulo: c.tipoRotulo, partes: c.partes, imovel: c.imovel, etapa: c.etapa, validade: c.validade,
              vencendo: c.vencendo, diasParaVencer: c.diasParaVencer, docsEntregues: c.docsEntregues, docsTotal: c.docsTotal,
              itbiPendente: c.itbiPendente, responsavel: c.responsavel,
            }))} />
          ) : (
            <div className={TABELA_CAIXA}>
              <table className={TABELA}>
                <thead><tr className={THEAD}><th className={TH}>Contrato</th><th className={TH}>Etapa</th><th className={TH}>Documentos</th><th className={TH}>Vencimento</th><th className={TH}>ITBI</th><th className={TH}>Valor</th></tr></thead>
                <tbody className={TBODY}>
                  {filtrados.map((c) => (
                    <tr key={c.id} className={TR + (c.vencendo ? " bg-critico/10" : "")}>
                      <td className="px-4 py-3">
                        <Link href={`/admin/juridico/contratos/${c.id}`} className="font-medium text-texto hover:text-verde">{c.partes}</Link>
                        <span className={"block " + CODIGO}>{c.codigo} · {c.tipoRotulo}{c.imovel ? ` · ${c.imovel}` : ""}</span>
                      </td>
                      <td className="px-4 py-3"><Etiqueta>{ETAPA_LABEL[c.etapa]}</Etiqueta></td>
                      <td className={"px-4 py-3 tabular-nums " + (c.docsEntregues < c.docsTotal ? "font-semibold text-alerta" : "text-texto-2")}>{c.docsEntregues} de {c.docsTotal}</td>
                      <td className={"px-4 py-3 tabular-nums " + (c.vencendo ? "font-semibold text-critico" : "text-texto-2")}>{c.validade ? dataBR(c.validade) : "—"}</td>
                      <td className="px-4 py-3">{c.itbi_status ? <Etiqueta tom={c.itbiPendente ? "alerta" : "verde"}>{ITBI_LABEL[c.itbi_status as ItbiId]}</Etiqueta> : "—"}</td>
                      <td className="px-4 py-3 tabular-nums">{c.valor !== null ? formatBRL(c.valor) : "—"}</td>
                    </tr>
                  ))}
                  {!filtrados.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-texto-2">Nenhum contrato nesta pasta.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
