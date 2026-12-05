import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { bbox } from "@turf/turf";
import Tour3D from "@/components/tour/Tour3D";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ehUuid } from "@/lib/solicitacoes-planos-servidor";
import { alvoDaConsulta, conferirPasse, cookiePasse } from "@/lib/links/exclusivo";
import { areaDoLink } from "@/lib/links/areaDoLink";
import { camadasDoLink } from "@/lib/links/camadasDoLink";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tour 3D exclusivo", robots: { index: false, follow: false } };

/**
 * Tour 3D de uma área da consulta aberto pelo link exclusivo (áudio do
 * Carlos, 29/11/2026, 12h16). Só o aparelho que abriu /x/<token> tem o passe;
 * repassado, o endereço volta para a página do link, que avisa que já foi usado.
 */
export default async function TourDoLink({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!ehUuid(token)) notFound();
  const admin = supabaseAdmin();
  const { data: l } = await admin.from("links_exclusivos").select("codigo, criado_por, revogado_em").eq("token", token).maybeSingle();
  const alvo = alvoDaConsulta(l?.codigo as string | undefined);
  if (!l || !alvo) notFound();
  const passe = conferirPasse(l.codigo as string, (await cookies()).get(cookiePasse(l.codigo as string))?.value);
  // o passe carrega a validade do link (conferirPasse recusa o vencido)
  if (passe !== token || l.revogado_em) redirect(`/x/${token}`);
  const area = await areaDoLink(alvo, l.criado_por as string);
  if (!area) notFound();
  const limites = bbox(area.geometry) as [number, number, number, number];
  // APP, reserva e área consolidada também para quem recebe o link (áudio do Carlos, 04/12/2026, 21h05)
  const camadas = area.car ? await camadasDoLink(l.criado_por as string) : null;
  return <Tour3D titulo={area.titulo} codigo="Tour 3D exclusivo" geometry={area.geometry}
    centroid={{ lng: (limites[0] + limites[2]) / 2, lat: (limites[1] + limites[3]) / 2 }}
    areaLabel={area.area} valor={null} tipo="consulta" municipio={null} pois={[]} camadas={camadas} medir={false}
    consulta={{ voltar: "/", limites, rotulo: "Conhecer a Arini", car: camadas ? area.car : undefined,
      ambienteUrl: `/api/links-exclusivos/${token}/ambiente` }} />;
}
