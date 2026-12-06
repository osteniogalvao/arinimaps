import { receberCanalExterno } from "@/lib/atendimento-canais-externos";

export function POST(request: Request) {
  return receberCanalExterno(request, "email");
}
