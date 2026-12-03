import { Vazio } from "@/components/ui/Pagina";
import { Database } from "lucide-react";

export default function AvisoMigration({ numero = "0188", nome = "Jurídico por setor" }: { numero?: string; nome?: string }) {
  return <Vazio icone={Database} titulo="Falta atualizar o banco" texto={`Estas telas do Jurídico precisam da migration ${numero} (${nome}). Depois de rodar o SQL, recarregue a página.`} />;
}
