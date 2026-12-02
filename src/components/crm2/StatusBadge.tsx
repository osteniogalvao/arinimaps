import { Badge } from "@/components/crm2/ui/badge";
import { STATUS_LABELS, STATUS_VARIANT, type EtapaImovel } from "@/lib/crm2/tipos";

export function StatusBadge({ status }: { status: EtapaImovel }) {
  return <Badge variant={STATUS_VARIANT[status] ?? "muted"}>{STATUS_LABELS[status] ?? status}</Badge>;
}
