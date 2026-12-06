import { webhookLinha } from "@/lib/whatsapp/webhook-linha";
type Contexto = RouteContext<"/api/webhooks/whatsapp/linhas/[id]">;
export async function POST(req: Request, ctx: Contexto) { return webhookLinha(req, (await ctx.params).id); }
export async function GET(req: Request, ctx: Contexto) { return webhookLinha(req, (await ctx.params).id); }
