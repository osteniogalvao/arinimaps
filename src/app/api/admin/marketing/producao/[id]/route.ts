import { createHash, randomUUID } from "node:crypto";
import { ator, temSetor } from "@/lib/authz";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { FORMATOS, PLATAFORMAS, FASES } from "@/lib/producao-marketing";
import { conferirTipoAnexo } from "@/lib/midia/tipo-anexo";
import { CorpoMuitoGrande, limitarFluxo } from "@/lib/seguranca/corpo-limitado";

const falha = (error: string, status = 400) => Response.json({ error }, { status });
const uuid = (v: unknown) =>
  typeof v === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const texto = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const dia = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const corretas = (itens: unknown, opcoes: object) =>
  Array.isArray(itens) && itens.every((x) => typeof x === "string" && Object.hasOwn(opcoes, x));

export async function GET(req: Request, { params }: RouteContext<"/api/admin/marketing/producao/[id]">) {
  const a = await ator();
  if (!temSetor(a, "marketing", "operacoes", "administrativo")) return falha("Acesso restrito.", 403);
  const { id } = await params;
  if (!uuid(id)) return falha("Pauta inválida.");
  if (new URL(req.url).searchParams.get("conjunto") === "1") {
    const admin = supabaseAdmin();
    const { data, error } = await admin
      .from("crm_mkt_arquivos")
      .select("id,nome,tamanho,mime,caminho")
      .eq("pauta_id", id)
      .eq("ocultado", false)
      .not("caminho", "is", null)
      .order("ordem")
      .order("id");
    if (error) return falha("Falha na consulta.", 503);
    if (!data?.length) return falha("Pauta sem arquivos.", 404);
    if (data.reduce((s, a) => s + Number(a.tamanho), 0) > 100 * 1024 * 1024)
      return falha("O conjunto ultrapassa 100 MB. Baixe os arquivos individualmente.", 413);
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const ext: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/avif": "avif",
      "video/mp4": "mp4",
      "video/webm": "webm",
      "application/pdf": "pdf",
    };
    for (const [i, a] of data.entries()) {
      const arquivo = await admin.storage.from("docs").download(a.caminho);
      if (arquivo.error || !arquivo.data) return falha("Um arquivo está indisponível. Tente de novo.", 503);
      const nome = (a.nome || `${a.id}.${ext[a.mime] || "bin"}`).replace(/[^a-zA-Z0-9._-]/g, "_");
      zip.file(`${i + 1}-${nome}`, await arquivo.data.arrayBuffer());
    }
    const bytes = await zip.generateAsync({ type: "arraybuffer", compression: "STORE" });
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="producao-${id}.zip"`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  const arquivo = new URL(req.url).searchParams.get("arquivo");
  if (!uuid(id) || !uuid(arquivo)) return falha("Arquivo inválido.");
  const admin = supabaseAdmin();
  const { data, error } = await admin
    .from("crm_mkt_arquivos")
    .select("caminho,nome")
    .eq("pauta_id", id)
    .eq("id", arquivo)
    .eq("ocultado", false)
    .maybeSingle();
  if (error) return falha("Falha na consulta.", 503);
  if (!data?.caminho) return falha("Arquivo indisponível.", 404);
  const link = await admin.storage
    .from("docs")
    .createSignedUrl(data.caminho, 90, { download: data.nome || true });
  if (link.error || !link.data) return falha("Não foi possível abrir o arquivo.", 503);
  return new Response(null, {
    status: 303,
    headers: {
      Location: link.data.signedUrl,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function POST(req: Request, { params }: RouteContext<"/api/admin/marketing/producao/[id]">) {
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "marketing", "administrativo"))
    return falha("A edição é do Marketing ou da Gerência.", 403);
  const { id } = await params;
  if (!uuid(id)) return falha("Pauta inválida.");
  const admin = supabaseAdmin();
  const multipart = req.headers.get("content-type")?.includes("multipart/form-data");
  const b = multipart ? null : await req.json().catch(() => null);
  if (b?.acao === "iniciar") {
    const imovel = await admin.from("properties").select("id, demonstracao").eq("id", id).maybeSingle();
    if (!imovel.data || imovel.data.demonstracao) return falha("Imóvel indisponível.", 404);
    const ins = await admin
      .from("crm_mkt_pautas")
      .upsert({ property_id: id }, { onConflict: "property_id", ignoreDuplicates: true });
    if (ins.error) return falha("Falha ao abrir a pauta.", 503);
    const r = await admin.from("crm_mkt_pautas").select("id").eq("property_id", id).single();
    return r.error ? falha("Pauta indisponível.", 503) : Response.json({ ok: true, id: r.data.id });
  }
  const pauta = await admin.from("crm_mkt_pautas").select("id").eq("id", id).maybeSingle();
  if (pauta.error) return falha("Falha ao consultar a pauta.", 503);
  if (!pauta.data) return falha("Pauta não encontrada.", 404);
  const acao = multipart ? "anexar" : b?.acao;
  if (acao === "pauta") {
    if (
      !corretas(b.plataformas, PLATAFORMAS) ||
      !corretas(b.formatos, FORMATOS) ||
      !Number.isInteger(b.versao)
    )
      return falha("Confira a seleção.");
    const pasta = texto(b.pasta, 1800);
    if (pasta && !/^https:\/\/[^\s]+$/i.test(pasta)) return falha("Informe um link HTTPS.");
    const q = await admin
      .from("crm_mkt_pautas")
      .update({
        plataformas: b.plataformas,
        formatos: b.formatos,
        prevista: dia(b.prevista),
        realizada: dia(b.realizada),
        pasta: pasta || null,
        observacoes: texto(b.observacoes, 6000) || null,
        versao: b.versao + 1,
        alterada_em: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("versao", b.versao)
      .select("id")
      .maybeSingle();
    if (q.error) return falha("Confira as datas e os campos.", 400);
    if (!q.data) return falha("Outra pessoa alterou esta pauta. Atualize a página.", 409);
  } else if (acao === "peca") {
    if (!uuid(b.id) || !Object.hasOwn(FORMATOS, b.tipo) || !texto(b.titulo, 200))
      return falha("Confira o título e o tipo.");
    const q = await admin
      .from("crm_mkt_pecas")
      .insert({
        id: b.id,
        pauta_id: id,
        titulo: texto(b.titulo, 200),
        tipo: b.tipo,
        dia: dia(b.dia),
        observacoes: texto(b.observacoes, 3000),
      });
    if (q.error) return falha("Não foi possível registrar a peça.", q.error.code === "23505" ? 409 : 400);
  } else if (acao === "publicada" || acao === "remover_peca" || acao === "remover_arquivo") {
    if (!uuid(b.id) || (acao === "publicada" && typeof b.publicada !== "boolean"))
      return falha("Registro inválido.");
    const arq = acao === "remover_arquivo";
    const q = await admin
      .from(arq ? "crm_mkt_arquivos" : "crm_mkt_pecas")
      .update(
        arq ? { ocultado: true } : acao === "publicada" ? { publicada: b.publicada } : { ocultada: true },
      )
      .eq("id", b.id)
      .eq("pauta_id", id)
      .select("id")
      .maybeSingle();
    if (q.error || !q.data) return falha("O registro não foi alterado.", 409);
  } else if (acao === "anexar") {
    if (Number(req.headers.get("content-length")) > 51 * 1024 * 1024)
      return falha("O limite por arquivo é de 50 MB.", 413);
    let form: FormData;
    try {
      if (!req.body) throw new Error("Arquivo ausente.");
      form = await new Response(limitarFluxo(req.body, 51 * 1024 * 1024), { headers: { "Content-Type": req.headers.get("content-type") ?? "" } }).formData();
    } catch (e) {
      return falha(e instanceof CorpoMuitoGrande ? "O limite por arquivo é de 50 MB." : "Não foi possível ler o arquivo.", e instanceof CorpoMuitoGrande ? 413 : 400);
    }
    const file = form?.get("arquivo");
    const fase = String(form?.get("fase") || "editada");
    if (!(file instanceof File) || !file.size || file.size > 50 * 1024 * 1024 || !Object.hasOwn(FASES, fase))
      return falha("Confira o arquivo, a fase e o tamanho.");
    const tipos = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/avif",
      "video/mp4",
      "video/webm",
      "application/pdf",
    ];
    if (!tipos.includes(file.type)) return falha("Use JPEG, PNG, WebP, AVIF, MP4, WebM ou PDF.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const anexo = conferirTipoAnexo(bytes, file.type);
    if (!anexo) return falha("O conteúdo do arquivo não corresponde ao formato informado ou a mídia está incompleta.");
    const tipo = anexo.tipo === "image" ? "imagem" : anexo.tipo === "video" ? "video" : "documento";
    const item = randomUUID();
    const chave = `marketing-imobiliario/${id}/${item}`;
    const r = await admin.storage
      .from("docs")
      .upload(chave, bytes, { contentType: anexo.mime, upsert: false });
    if (r.error) return falha("Falha no armazenamento.", 503);
    const q = await admin
      .from("crm_mkt_arquivos")
      .insert({
        id: item,
        pauta_id: id,
        fase,
        tipo,
        caminho: chave,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        tamanho: file.size,
        mime: anexo.mime,
        nome: texto(file.name, 220),
      });
    if (q.error) {
      await admin.storage.from("docs").remove([chave]);
      return falha("Falha ao associar o arquivo.", 503);
    }
  } else return falha("Ação desconhecida.");
  await logAudit({
    user_id: a.userId,
    acao: "marketing_" + acao,
    entidade: "crm_mkt_pautas",
    entidade_id: id,
  });
  return Response.json({ ok: true });
}
