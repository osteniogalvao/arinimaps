import { redirecionarImovelAntigo } from "@/lib/imovel/origem-negocios";
import { daCarteira, soCaptacoesProprias } from "@/lib/crm2/acesso-captacao";
import { notFound } from "next/navigation";
import { exigirCrm2 } from "@/lib/crm2/sessao";
import { lerImovel } from "@/lib/crm2/imoveis";
import { municipiosAtivos } from "@/lib/crm2/municipios";
import { FormCaptacao } from "@/components/crm2/FormCaptacao";

export default async function EditarImovelPage({ params }: { params: Promise<{ id: string }> }) {
  const perfil = await exigirCrm2(["operacoes", "comercial", "administrativo", "captacao"]);
  const { id } = await params;
  const [p, municipios] = await Promise.all([lerImovel(id), municipiosAtivos()]);
  if (!p) return redirecionarImovelAntigo(id, perfil, "editar");
  if (soCaptacoesProprias(perfil.setores) && !daCarteira(perfil.id, p)) notFound();
  const c = p.caracteristicas;
  const txt = (v: unknown) => (typeof v === "string" ? v : "");
  return (
    <div className="crm2 space-y-6 max-w-4xl">
      <div>
        <div className="text-xs text-muted-foreground font-mono">{p.codigo}</div>
        <h1 className="font-display text-3xl text-arini">Editar imóvel</h1>
      </div>
      <FormCaptacao municipios={municipios} id={p.id} aprovado={!["rascunho", "pendente", "em_analise", "correcao"].includes(p.status)}
        inicial={{
          tipo_negocios: p.tipoNegocios === "urbano" ? "casa" : p.tipoNegocios, categoria: p.categoria, titulo: p.titulo, descricao: p.descricao,
          valor: p.valor, area_total: p.area, area_construida: p.area_construida, dormitorios: p.quartos, suites: p.suites,
          banheiros: p.banheiros, vagas: p.vagas, ano_construcao: typeof c.ano_construcao === "number" ? c.ano_construcao : null,
          endereco: txt(c.endereco), cep: txt(c.cep), bairro: txt(c.bairro), municipality_id: p.municipality_id, maps_url: txt(c.maps_url),
          proprietario_nome: txt(c.proprietario_nome) || (p.owner_id ? "" : p.proprietario ?? ""), proprietario_telefone: txt(c.proprietario_telefone),
        }} />
    </div>
  );
}
