import { Vazio } from "@/components/ui/Pagina";
import { Database } from "lucide-react";

export default function AvisoMigration() {
  return <Vazio icone={Database} titulo="Falta atualizar o banco" texto="Estas telas do Jurídico precisam da migration 0188 (Jurídico por setor). Depois de rodar o SQL, recarregue a página." />;
}
