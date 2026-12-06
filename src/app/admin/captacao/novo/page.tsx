import { exigirCrm2 } from "@/lib/crm2/sessao";
import { municipiosAtivos } from "@/lib/crm2/municipios";
import { FormCaptacao } from "@/components/crm2/FormCaptacao";

export default async function NovaCaptacaoPage() {
  await exigirCrm2(["operacoes", "comercial", "administrativo", "captacao"]);
  const municipios = await municipiosAtivos();
  return (
    <div className="crm2 space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-3xl text-arini">Nova captação</h1>
        <p className="text-muted-foreground mt-1">Cadastre o imóvel. Ao enviar, ele vai para a aprovação da Administração (Operações).</p>
      </div>
      <FormCaptacao municipios={municipios} />
    </div>
  );
}
