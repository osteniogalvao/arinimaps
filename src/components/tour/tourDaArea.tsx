import { bbox } from "@turf/turf";
import { notFound, redirect } from "next/navigation";
import { BotaoLink } from "@/components/ui/Pagina";
import RaioDaConsulta from "@/components/rural/RaioDaConsulta";
import { direitosDoTour } from "@/lib/map/acesso-tour";
import type { Acesso } from "@/lib/planos";
import Tour3D from "./Tour3D";
import BotaoLinkExclusivo from "@/components/compartilhar/BotaoLinkExclusivo";
import { linkDeTodasAsAreas } from "@/lib/links/exclusivo";

/** Camadas que o perfil liga no Tour 3D; o mapa da consulta oferece as mesmas (vídeo do Carlos, 17/11, 22h00). */
export async function camadasDaSessao(sessao: { user: { entradaAtiva: string | null } | null; acesso: Acesso }) {
  return sessao.user ? direitosDoTour(sessao.acesso, sessao.user.entradaAtiva, false) : null;
}

/**
 * Atalho do Tour 3D no topo da consulta. Áudio do Carlos (18/11/2026, 23h15):
 * no celular o botão do tour ficava cinco telas abaixo, depois do mapa e das
 * camadas, e ele não achava o tour. Agora aparece também junto do título.
 */
export function atalhoTour(camadas: Awaited<ReturnType<typeof camadasDaSessao>>, geometria: GeoJSON.Geometry, caminho: string, raio: number) {
  if (!camadas || (geometria.type !== "Polygon" && geometria.type !== "MultiPolygon")) return null;
  return <BotaoLink href={caminho + "?raio_m=" + raio + "&tour=1"} variante="ouro">Tour 3D da área</BotaoLink>;
}

/**
 * Botão do Tour 3D da consulta, com o raio da pesquisa ao lado, ou o próprio
 * tour quando `abrir`. 17/11/2026 (vídeo do Carlos, 16h37): o Tour 3D fica no
 * dourado do "anunciar" para aparecer, e o raio fica à vista junto dele.
 */
export async function tourDaArea(
  sessao: { user: { entradaAtiva: string | null } | null; acesso: Acesso },
  dados: { caminho: string; raio: number; abrir: boolean; geometria: GeoJSON.Geometry; titulo: string; area: string; car?: string;
    /** alvo do link exclusivo: `car:<cod>`, `lote:<id>` ou `area:<sha1>` */
    alvo?: string },
) {
  const camadas = await camadasDaSessao(sessao);
  const raio = <RaioDaConsulta raioM={dados.raio} />;
  if (!camadas || (dados.geometria.type !== "Polygon" && dados.geometria.type !== "MultiPolygon")) {
    // sem o tour no plano, o atalho "Tour 3D" do mapa volta para a consulta em vez de dar "página não encontrada"
    if (dados.abrir) { if (!camadas) redirect(dados.caminho + "?raio_m=" + dados.raio); notFound(); }
    return raio;
  }
  const voltar = dados.caminho + "?raio_m=" + dados.raio;
  // áudio do Carlos (29/11/2026, 12h16): nos planos maiores, o link exclusivo do tour vale para qualquer área
  if (!dados.abrir) return <div className="space-y-4">
    <BotaoLink href={voltar + "&tour=1"} variante="ouro">Tour 3D da área</BotaoLink>
    {dados.alvo && linkDeTodasAsAreas(sessao.acesso) && <BotaoLinkExclusivo consulta={dados.alvo} titulo={`${dados.titulo.toLowerCase()} (${dados.area})`} />}
    {raio}
  </div>;
  const limites = bbox(dados.geometria) as [number, number, number, number];
  return <Tour3D titulo={dados.titulo} codigo="Consulta territorial" geometry={dados.geometria}
    centroid={{lng: (limites[0] + limites[2]) / 2, lat: (limites[1] + limites[3]) / 2}}
    areaLabel={dados.area} valor={null} tipo="consulta" municipio={null} pois={[]}
    camadas={camadas} medir={sessao.acesso.recursos.has("ferramenta_medir")} consulta={{voltar, limites, car:dados.car, raio: dados.raio, caminho: dados.caminho}} />;
}
