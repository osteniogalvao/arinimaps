import { receberCanalExterno } from "@/lib/atendimento-canais-externos";

export function POST(request: Request) {
  return receberCanalExterno(request, "sms");
}

export function GET() {
  return Response.json({ ok: true, canal: "sms" });
}
