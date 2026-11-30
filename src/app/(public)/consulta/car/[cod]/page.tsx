import { raioConsulta } from "@/lib/rural/raios";
import { atalhoTour, camadasDaSessao, tourDaArea } from "@/components/tour/tourDaArea";
import GeradorRelatorio from "@/components/rural/GeradorRelatorio";
import { whatsappConfigurado } from "@/lib/meta";
import { notFound, redirect } from "next/navigation";
import { podeVerArea } from "@/lib/dados-terceiros";
import BloqueioTerceiros from "@/components/conta/BloqueioTerceiros";
import type { Metadata } from "next";
import Moldura from "@/components/shell/Moldura";
import MiniMapa from "@/components/map/MiniMapa";
import SecaoFontesOficiais from "@/components/map/SecaoFontesOficiais";
import { BotaoLink, CabecalhoPagina, Conteudo, PilulaPonto, Secao } from "@/components/ui/Pagina";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { carregarConsultaArea } from "@/lib/geo/consultaArea";
import { consultarCar } from "@/lib/geo/car";
import { listarMunicipiosAtendidos } from "@/lib/geo/municipiosAtendidos";
import { municipioAtendidoDoCar } from "@/lib/geo/atendimento";
import { formatArea } from "@/lib/format";
import MatriculaSigef from "@/components/rural/MatriculaSigef";
import DocumentosOficiaisCar from "@/components/rural/DocumentosOficiaisCar";
import IndicadoresMunicipio from "@/components/rural/IndicadoresMunicipio";
import TempoDaArea from "@/components/rural/TempoDaArea";
import bbox from "@turf/bbox";
import EnviarWhatsApp from "@/components/compartilhar/EnviarWhatsApp";
import BotaoExportarSig from "@/components/compartilhar/BotaoExportarSig";
import { OG_IMAGEM_PADRAO, OG_NOME_SITE } from "@/lib/compartilhar";
import { formatarHa, quadroAmbiental, type LinhaQuadro } from "@/lib/geo/ambienteCar";

export const dynamic = "force-dynamic";
/** Prévia do link (WhatsApp): área e município do CAR. Só lê as propriedades, sem a divisa. */
export async function generateMetadata({ params }: PageProps<"/consulta/car/[cod]">): Promise<Metadata> {
  const cod = decodeURIComponent((await params).cod);
  // 18/11/2026: a prévia do link não entrega a área de terceiro a quem não pode vê-la
  if (!(await podeVerArea({ car: cod })).pode) return { title: "Consulta de área rural" };
  const { data } = await consultarCar(cod);
  const p = (data as Car | null)?.properties;
  if (!p) return { title: "Consulta de área rural" };
  const area = p.area_ha ? formatArea(Number(p.area_ha) * 10_000, "rural") : "Área rural";
  const titulo = `CAR · ${area}${p.municipio ? ` em ${p.municipio}` : ""}`;
  const descricao = `Cadastro Ambiental Rural ${p.cod}: dados do SICAR e cruzamento com as fontes oficiais, no mapa da Arini.`;
  return {
    title: titulo, description: descricao,
    openGraph: {
      type: "website", siteName: OG_NOME_SITE, locale: "pt_BR", url: `/consulta/car/${encodeURIComponent(p.cod)}`,
      title: titulo, description: descricao, images: [{ url: OG_IMAGEM_PADRAO, alt: titulo }],
    },
    twitter: { card: "summary_large_image" },
  };
}

const TIPO: Record<string, string> = { IRU: "Imóvel rural", AST: "Assentamento", PCT: "Povos e comunidades tradicionais" };
const STATUS: Record<string, string> = { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" };

type Car = {
  geometry: GeoJSON.Geometry;
  properties: {
    cod: string; area_ha: number | null; condicao: string | null; status: string | null; tipo: string | null;
    municipio: string | null; atualizado_sicar: string | null; importado_em: string | null;
  };
};

/**
 * "Consultar informações" de uma área do CAR: os dados do cadastro e o
 * cruzamento com as fontes oficiais. Os dados do CAR são públicos e aparecem
 * para qualquer visitante; o cruzamento exige conta e fica registrado.
 */
export default async function ConsultaCar({ params, searchParams }: PageProps<"/consulta/car/[cod]">) {
  const raioM = raioConsulta((await searchParams).raio_m, 2000);
  if (raioM === null) notFound();
  const cod = decodeURIComponent((await params).cod);
  // 18/11/2026: visitante e conta gratuita veem só imóveis à venda
  const direito = await podeVerArea({ car: cod });
  if (!direito.pode) return <BloqueioTerceiros tipo="rural" anunciar={`/painel/cofre?car=${encodeURIComponent(cod)}`} />;
  if (direito.anuncio && !direito.acesso.equipe && !direito.acesso.recursos.has("dados_terceiros")) redirect(`/imovel/${direito.anuncio}`);
  const admin = supabaseAdmin();
  const [{ data: carRaw, error }, { data: anuncio }, consulta, atendidos] = await Promise.all([
    consultarCar(cod),
    admin.from("properties").select("codigo, titulo, status").eq("car_codigo", cod)
      .in("status", ["publicado", "em_negociacao"]).limit(1).maybeSingle(),
    // o próprio CAR fica fora da lista: ele já é o assunto da página
    carregarConsultaArea(`car:${cod}`, { excluir: ["car"], raioM }),
    // áudio do Carlos (17/11, 19h09): o anúncio só abre nos municípios atendidos
    listarMunicipiosAtendidos().catch(() => null),
  ]);
  const car = carRaw as Car | null;
  if (error) throw new Error("O cadastro rural está indisponível. Tente novamente em instantes.");
  if (!car?.geometry) notFound();
  const p = car.properties;
  const foraDaArea = !!atendidos?.length && !municipioAtendidoDoCar(atendidos, p);

  const area = p.area_ha ? formatArea(Number(p.area_ha) * 10_000, "rural") : "—";
  const situacao = STATUS[p.status ?? ""] ?? p.status ?? "—";
  const abrir = (await searchParams).tour === "1";
  const tour = await tourDaArea(consulta, { abrir, geometria: car.geometry, caminho: "/consulta/car/" + encodeURIComponent(p.cod), raio: raioM, titulo: "Área do CAR", area, car:p.cod, alvo: "car:" + p.cod });
  if (abrir) return tour;
  const camadasTour = await camadasDaSessao(consulta);
  const atualizado = p.atualizado_sicar ? new Date(p.atualizado_sicar).toLocaleDateString("pt-BR") : "—";
  // 17/11 (áudio do Carlos, 11h49): a ficha mostra quanto é APP e reserva, em hectares
  let ambiente: LinhaQuadro[] = [];
  if (consulta.acesso.recursos.has("camadas_oficiais")) {
    const { data: amb } = await admin.rpc("fn_ambiente_por_car", { p_cod: p.cod });
    ambiente = quadroAmbiental((amb?.features ?? []) as GeoJSON.Feature[], p.area_ha != null ? Number(p.area_ha) : null);
  }
  const destaque = (tema: string) => ambiente.find((l) => l.tema === tema);
  const pct = (l?: LinhaQuadro) => (l?.pct != null ? ` · ${l.pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "");
  const numeros = [
    { rotulo: "Área declarada", valor: area, extra: "", cor: "#34DB1E" },
    ...(["app", "reserva_legal", "vegetacao_nativa"] as const).flatMap((t) => {
      const l = destaque(t);
      return l ? [{ rotulo: l.nome, valor: formatarHa(l.ha), extra: pct(l).replace(" · ", ""), cor: l.cor }] : [];
    }),
  ];
  const dados = [
    ["Área declarada", area],
    ["Município", p.municipio ?? "—"],
    ["Tipo", TIPO[p.tipo ?? ""] ?? p.tipo ?? "—"],
    ["Situação do cadastro", situacao],
    ["Análise do órgão", p.condicao ?? "—"],
    ["Atualizado no SICAR", atualizado],
  ];

  return (
    <Moldura usuario={consulta.usuario}>
      <CabecalhoPagina
        variante="faixa"
        eyebrow="01 · Consulta territorial"
        titulo={p.area_ha ? formatArea(Number(p.area_ha) * 10_000, "rural") : "Área rural"}
        destaque={p.municipio ? `em ${p.municipio}` : undefined}
        subtitulo="Cadastro Ambiental Rural · consulta de área"
        acoes={<>
          {atalhoTour(camadasTour, car.geometry, "/consulta/car/" + encodeURIComponent(p.cod), raioM)}
          {anuncio ? (
            <BotaoLink href={`/imovel/${anuncio.codigo}`}>Esta área está à venda — ver o anúncio</BotaoLink>
          ) : foraDaArea ? (
            <BotaoLink href="/expansao">Anúncio ainda não disponível neste município · quero a Arini aqui</BotaoLink>
          ) : (
            <BotaoLink href={`/painel/novo?car=${encodeURIComponent(p.cod)}`}>Esta área é minha — anunciar</BotaoLink>
          )}
        </>}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <PilulaPonto>{situacao}</PilulaPonto>
          <p className="text-xs text-texto-2 break-all">Código do CAR: <span className="font-mono">{p.cod}</span></p>
        </div>
      </CabecalhoPagina>

      <Conteudo className="py-12 md:py-16 space-y-12 md:space-y-16">
        <Secao eyebrow="02 · Cadastro no mapa" titulo="Dados do cadastro">
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <MiniMapa geometry={car.geometry} status="publicado"
            carAmbiental={consulta.acesso.recursos.has("camadas_oficiais") ? p.cod : undefined} areaHa={p.area_ha != null ? Number(p.area_ha) : null} raioM={raioM} camadasTour={camadasTour} podeMedir={consulta.acesso.recursos.has("ferramenta_medir")}
            className="h-80 lg:h-96 w-full rounded-[20px] overflow-hidden border border-linha" />
          <div className="cartao p-6 space-y-5">
            <p className="lp-display text-5xl leading-none text-verde">{area}</p>
            {numeros.length > 1 && <div className="grid grid-cols-2 gap-2">
              {numeros.slice(1).map((n) => (
                <div key={n.rotulo} className="rounded-xl border border-linha bg-superficie-2/50 px-3 py-2.5" style={{ borderLeft: `4px solid ${n.cor}` }}>
                  <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-texto-2">{n.rotulo}</p>
                  <p className="mt-0.5 text-lg font-bold leading-tight text-texto">{n.valor}{n.extra && <span className="ml-1.5 text-xs font-semibold text-texto-2">{n.extra}</span>}</p>
                </div>
              ))}
            </div>}
            {tour}
            <dl className="divide-y divide-linha border-y border-linha">
              {dados.map(([r, v]) => (
                <div key={r} className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="shrink-0 text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-texto-2">{r}</dt>
                  <dd className="text-right text-[0.95rem] font-semibold text-texto">{v}</dd>
                </div>
              ))}
            </dl>
            {/* itens 6 e 8: enviar o link e exportar a divisa do CAR para SIG */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              <EnviarWhatsApp caminho={`/consulta/car/${encodeURIComponent(p.cod)}`} titulo={`CAR ${p.cod}`}
                texto={`Área do CAR no mapa da Arini: ${area}${p.municipio ? ` em ${p.municipio}` : ""} (${p.cod}).`}
                aviso="Quem receber vê os dados públicos do CAR. O cruzamento com as fontes oficiais pede uma conta na Arini." />
              <BotaoExportarSig nomeBase={p.cod}
                divisa={{
                  geometry: car.geometry, rotulo: `CAR ${p.cod}`,
                  atributos: { cod_car: p.cod, area_ha: p.area_ha != null ? Number(p.area_ha) : null, municipio: p.municipio, situacao: situacao, fonte: "SICAR" },
                }} />
            </div>
            <div className="border-t border-linha pt-4"><MatriculaSigef cod={p.cod} /></div>
            <div className="border-t border-linha pt-4"><DocumentosOficiaisCar cod={p.cod} /></div>
            {whatsappConfigurado() && <p className="text-sm text-texto-2">Para receber esta consulta pelo WhatsApp oficial da ARINI, envie <strong>CONSULTAR CAR {p.cod}</strong>.</p>}
            <p className="text-xs text-texto-2 leading-relaxed border-t border-linha pt-4">
              Dados públicos do SICAR, copiados em{" "}
              {p.importado_em ? new Date(p.importado_em).toLocaleDateString("pt-BR") : "—"}. O CAR é
              autodeclarado: não comprova propriedade nem substitui a matrícula.
            </p>
          </div>
        </div>
        <div className="mt-6">
          <GeradorRelatorio caminho={"/api/consulta/car/" + encodeURIComponent(p.cod) + "/relatorio"} raioM={raioM}
            completo={consulta.acesso.recursos.has("relatorio_territorial")} nomeArquivo={p.cod} />
        </div>
        </Secao>

        {/* o código do CAR traz o município: UF-IBGE-... */}
        <IndicadoresMunicipio codIbge={Number(p.cod.match(/^[A-Z]{2}-(\d{7})-/)?.[1]) || null} />

        {(() => {
          const [x0, y0, x1, y1] = bbox(car.geometry);
          return Number.isFinite(x0) ? <TempoDaArea lat={(y0 + y1) / 2} lng={(x0 + x1) / 2}
            ibge={Number(p.cod.match(/^[A-Z]{2}-(\d{7})-/)?.[1]) || null} /> : null;
        })()}

        <SecaoFontesOficiais
          url={`/api/consulta/car/${encodeURIComponent(p.cod)}`}
          raioM={raioM} descricao="Consulte mineração, terras indígenas, desmatamento, queimadas, unidades de conservação, água e energia no perímetro ou no entorno selecionado. Cada resultado mostra o órgão e a data."
          logado={!!consulta.user} podeConsultar={consulta.podeConsultar} acesso={consulta.acesso}
          cotaRestante={consulta.cotaRestante} lista={consulta.lista} pendentes={consulta.pendentes}
          jaConsultou={consulta.jaConsultou} />
      </Conteudo>
    </Moldura>
  );
}
