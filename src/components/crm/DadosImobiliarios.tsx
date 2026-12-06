import { supabaseAdmin } from "@/lib/supabase/admin";
import { lerEmLotes } from "@/lib/supabase/lotes";
import { ParecerImovel, PartesImovel } from "./ControleImobiliario";

export async function DadosPartes({ id, editar }: { id: string; editar: boolean }) {
  const db = supabaseAdmin();
  const [vinculos, clientes, donos] = await Promise.all([
    db.from("crm_imovel_partes").select("id,papel,observacao,cliente:crm_clientes_equipe(nome),dono:crm_proprietarios_equipe(nome)")
      .eq("property_id", id).order("created_at"),
    editar ? lerEmLotes((de,ate) => db.from("crm_clientes_equipe").select("id,nome,tipo").eq("ativo", true).order("nome").order("id").range(de,ate)) : { data: [], error: null },
    editar ? lerEmLotes((de,ate) => db.from("crm_proprietarios_equipe").select("id,nome").eq("ativo", true).order("nome").order("id").range(de,ate)) : { data: [], error: null },
  ]);
  if (vinculos.error || clientes.error || donos.error) return <p role="alert">Não foi possível carregar os vínculos do imóvel.</p>;
  const pessoas = [...clientes.data.map((c) => ({ chave: "cliente:" + c.id, nome: c.nome, tipo: c.tipo })),
    ...donos.data.map((d) => ({ chave: "proprietario:" + d.id, nome: d.nome, tipo: "proprietario" }))].sort((a,b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const itens = (vinculos.data ?? []).map((v) => {
    const cliente = Array.isArray(v.cliente) ? v.cliente[0] : v.cliente;
    const dono = Array.isArray(v.dono) ? v.dono[0] : v.dono;
    const nome = cliente?.nome ?? dono?.nome;
    return { id: v.id, papel: v.papel, observacao: v.observacao, nome: nome ?? "Sem nome" };
  });
  return <PartesImovel id={id} itens={itens} pessoas={pessoas} editar={editar} />;
}

export async function DadosCaptacaoHistorica({ id }: { id: string }) {
  const db = supabaseAdmin();
  const mapa = await db.from("crm_negocios_imoveis").select("origem_id").eq("property_id", id).maybeSingle();
  if (mapa.error) return <p role="alert">Não foi possível conferir a origem da captação.</p>;
  if (!mapa.data) return null;
  const materiais = await db.from("crm_negocios_materiais").select("id,finalidade").eq("origem_imovel",mapa.data.origem_id).order("finalidade").order("id");
  const { data: ficha, error } = mapa.data ? await db.from("crm_antigo_registros").select("dados").eq("tabela", "property_capture_info")
    .eq("dados->>property_id", mapa.data.origem_id).maybeSingle() : { data: null, error: null };
  const cap = ficha?.dados as Record<string, unknown> | undefined;
  const link = typeof cap?.link_midias === "string" && URL.canParse(cap.link_midias) ? new URL(cap.link_midias) : null;
  const linkSeguro = link?.protocol === "https:" && !link.username && !link.password ? link.href : null;
  const equipamentos = [["utilizou_camera", "Câmera"], ["utilizou_celular", "Celular"], ["utilizou_drone", "Drone"], ["utilizou_gimbal", "Gimbal"]]
    .filter(([campo]) => cap?.[campo] === true).map(([,nome]) => nome);
  return <>
    {materiais.error && <p role="alert">Não foi possível carregar os arquivos da captação anterior.</p>}
    {!!materiais.data?.length && <section className="cartao space-y-2 p-5 text-sm"><h2 className="font-semibold">Fotos privadas do CRM anterior</h2>
      {materiais.data.map((m,i)=><p key={m.id}><a className="text-verde underline" target="_blank" rel="noopener noreferrer" href={`/api/admin/imoveis/${id}/materiais?arquivo=${m.id}`}>{m.finalidade === "capa" ? "Foto de capa" : `Foto da galeria · ${i+1}`}</a></p>)}</section>}
    {error && <p role="alert">Não foi possível consultar a ficha de captação do CRM anterior.</p>}
    {cap && <section className="cartao space-y-2 p-5 text-sm"><h2 className="font-semibold">Captação registrada no CRM anterior</h2>
      {typeof cap.placa_colocada === "boolean" && <p>Placa colocada: {cap.placa_colocada ? "Sim" : "Não"}</p>}
      {equipamentos.length > 0 && <p>Equipamentos: {equipamentos.join(", ")}</p>}
      {Array.isArray(cap.materiais) && cap.materiais.length > 0 && <p>Materiais: {cap.materiais.filter((x) => typeof x === "string").join(", ")}</p>}
      {linkSeguro && <a href={linkSeguro} target="_blank" rel="noreferrer noopener" className="text-verde underline">Abrir pasta de mídias da captação</a>}
      {typeof cap.relatorio_texto === "string" && cap.relatorio_texto && <p className="whitespace-pre-wrap">{cap.relatorio_texto}</p>}
      {typeof cap.observacoes === "string" && cap.observacoes && <p className="whitespace-pre-wrap">{cap.observacoes}</p>}
    </section>}
  </>;
}

export async function DadosParecer({ id, editar }: { id: string; editar: boolean }) {
  const { data, error } = await supabaseAdmin().from("crm_pareceres_imovel")
    .select("status,matricula_atualizada,tem_onus,apto_juridicamente,observacoes,updated_at,analista:profiles(nome)").eq("property_id", id).maybeSingle();
  if (error) return <p role="alert">Não foi possível carregar o parecer jurídico.</p>;
  const pessoa = data?.analista;
  return <ParecerImovel id={id} parecer={data} analista={(Array.isArray(pessoa) ? pessoa[0] : pessoa)?.nome ?? null} editar={editar} />;
}
