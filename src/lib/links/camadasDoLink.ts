import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { acessoDe } from "@/lib/planos-servidor";
import { direitosDoTour, type CamadasTour } from "@/lib/map/acesso-tour";

/**
 * Camadas do Tour 3D aberto pelo link exclusivo (áudio do Carlos, 04/12/2026,
 * 21h05): quem recebe o link não tem conta e via só a área crua. Vale o plano
 * de quem gerou o link. Só os temas do CAR (APP, reserva legal, área
 * consolidada...) servem a quem não tem sessão, pela rota do próprio link;
 * camadas de órgão e relevo continuam pedindo conta.
 */
export async function camadasDoLink(criadoPor: string): Promise<CamadasTour | null> {
  const [acesso, { data: perfil }] = await Promise.all([
    acessoDe(criadoPor),
    supabaseAdmin().from("profiles").select("entrada_ativa").eq("user_id", criadoPor).maybeSingle(),
  ]);
  const direitos = await direitosDoTour(acesso, (perfil?.entrada_ativa as string | null) ?? null, false);
  return direitos?.ambiente.length ? { oficiais: [], relevo: [], ambiente: direitos.ambiente } : null;
}
