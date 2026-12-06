import { receberCanalExterno } from "@/lib/atendimento-canais-externos";

export function POST(request: Request) {
  return receberCanalExterno(request, "email");
}

export function GET() {
  return Response.json({ ok: true, canal: "email" });
}
