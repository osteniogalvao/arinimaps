import Link from "next/link";
import { notFound } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import { CAMPO_COMPACTO, TD, TH, TR, TABELA_CAIXA, TABELA, THEAD } from "@/components/admin/estilos";
import { exigirEquipe } from "@/lib/setores-servidor";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerEmLotes } from "@/lib/supabase/lotes";
import { diaSP, horaSP } from "@/lib/ponto";

const TIPOS: Record<string,string> = { entrada: "Entrada", intervalo_inicio: "Início do intervalo", intervalo_fim: "Fim do intervalo", saida: "Saída" };
type Pessoa = { tipo: string; id_antigo: string; nome: string; setor_antigo: string | null; cargo: string | null };
type Marcacao = { id_antigo: string; tipo: string; registrado_em: string; origem: string };

export default async function HistoricoPonto({searchParams}: PageProps<"/admin/ponto/historico">) {
  const usuario = await exigirEquipe();
  const sp = await searchParams;
  const admin = supabaseAdmin();
  const pessoas = await lerEmLotes<Pessoa>((de,ate) => admin.rpc("ponto_antigo_pessoas_visiveis",{p_ator:usuario.id})
    .order("nome").order("tipo").order("id_antigo").range(de,ate), {maximo:Infinity});
  if (pessoas.error) return <p role="alert">Não foi possível consultar o histórico da Arini Negócios.</p>;
  const chave = (p: Pessoa) => p.tipo + "/" + p.id_antigo;
  const selecionada = typeof sp.titular === "string" ? pessoas.data.find(p => chave(p) === sp.titular) : pessoas.data[0];
  if (sp.titular && !selecionada) notFound();
  const marcacoes = selecionada ? await lerEmLotes<Marcacao>((de,ate) => admin.rpc("ponto_antigo_espelho",{
    p_ator:usuario.id,p_tipo:selecionada.tipo,p_id:selecionada.id_antigo,
  }).order("registrado_em",{ascending:false}).order("id_antigo").range(de,ate),{maximo:Infinity}) : null;
  return <div className="max-w-5xl space-y-5">
    <CabecalhoPagina eyebrow="Ponto" titulo="Histórico da Arini Negócios" subtitulo="Marcações registradas no sistema anterior, apresentadas no horário de São Paulo."
      acoes={<Link href="/admin/ponto" className="btn-contorno px-4 py-2">Meu ponto</Link>}/>
    {usuario.role==="admin_central"&&<Link href="/admin/equipe/identidades" className="text-sm text-verde underline">Gerenciar vínculos de identidade da equipe</Link>}
    {!pessoas.data.length ? <p>Nenhum histórico disponível para o seu acesso.</p> : <>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label>Pessoa<select name="titular" className={CAMPO_COMPACTO + " block"} defaultValue={selecionada && chave(selecionada)}>
          {pessoas.data.map(p => <option key={chave(p)} value={chave(p)}>{p.nome} · {p.tipo === "perfil" ? "Conta de acesso" : "Cadastro do terminal"}{p.setor_antigo ? " · " + p.setor_antigo : ""}</option>)}
        </select></label><button className="btn-contorno px-4 py-2">Consultar</button>
      </form>
      {marcacoes?.error ? <p role="alert">Não foi possível carregar o histórico completo.</p> : <>
        <p>{marcacoes?.data.length ?? 0} marcações{selecionada?.cargo && " · " + selecionada.cargo}</p>
        <div className={TABELA_CAIXA}><table className={TABELA}><thead className={THEAD}><tr>{["Data","Hora","Marcação","Origem"].map(t=><th key={t} className={TH}>{t}</th>)}</tr></thead>
          <tbody>{marcacoes?.data.map(m=><tr key={m.id_antigo} className={TR}><td className={TD}>{diaSP(m.registrado_em).split("-").reverse().join("/")}</td><td className={TD}>{horaSP(m.registrado_em)}</td>
            <td className={TD}>{TIPOS[m.tipo] ?? m.tipo}</td><td className={TD}>{m.origem}</td></tr>)}</tbody>
        </table></div>
      </>}
    </>}
  </div>;
}
