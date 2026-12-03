import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator, temSetor } from "@/lib/authz";

/** Busca por conteúdo nos arquivos do Jurídico (nome + texto lido). GET ?q= */
export async function GET(request: Request) {
  const a = await ator();
  if (!temSetor(a, "juridico", "diretoria")) return NextResponse.json({ error: "Só o Jurídico." }, { status: 403 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 120);
  if (q.length < 3) return NextResponse.json({ ids: [] });
  const { data, error } = await supabaseAdmin().rpc("fn_juridico_buscar_arquivos", { p_termo: q });
  if (error) return NextResponse.json({ ids: [] });
  return NextResponse.json({ ids: ((data ?? []) as (string | { fn_juridico_buscar_arquivos: string })[]).map((x) => (typeof x === "string" ? x : x.fn_juridico_buscar_arquivos)) });
}
