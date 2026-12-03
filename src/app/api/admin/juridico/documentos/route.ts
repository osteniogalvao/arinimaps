import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ator } from "@/lib/authz";
import { logAudit } from "@/lib/audit";
import { conferirArquivo } from "@/lib/seguranca/arquivos";
import { blocosValidos, novoId, textoEmBlocos, type Bloco } from "@/lib/juridico-editor";
import { podeRedigir } from "@/lib/juridico-editor-servidor";
import { lerTexto } from "@/lib/juridico-leitura";

export const maxDuration = 180;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOuNull = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);

/**
 * Novo documento no editor do Jurídico:
 * - JSON { titulo, modelo_id?, contrato_id?, property_id? }: em branco ou a partir de um modelo;
 * - JSON { arquivo_id }: modo análise de um arquivo das pastas (minuta de advogado ou banco):
 *   o original fica intacto e o texto lido vira a cópia de trabalho;
 * - multipart { arquivo, titulo?, contrato_id? }: importa um Word, PDF ou foto.
 */
export async function POST(request: Request) {
  const a = await ator();
  if (!podeRedigir(a)) return NextResponse.json({ error: "Só o Jurídico e a Diretoria criam documentos." }, { status: 403 });
  const admin = supabaseAdmin();
  let titulo = "", modo: "editavel" | "analise" = "editavel", blocos: Bloco[] = [];
  let contratoId: string | null = null, propertyId: string | null = null, modeloId: string | null = null, arquivoId: string | null = null;
  let aviso: string | null = null;

  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await request.formData();
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File)) return NextResponse.json({ error: "Envie o arquivo." }, { status: 400 });
    contratoId = uuidOuNull(form.get("contrato_id"));
    const ehTxt = arquivo.name.toLowerCase().endsWith(".txt");
    let bytes: Uint8Array, mime: string;
    if (ehTxt) {
      if (arquivo.size > 2 * 1024 * 1024) return NextResponse.json({ error: "Texto acima de 2 MB." }, { status: 400 });
      bytes = new Uint8Array(await arquivo.arrayBuffer()); mime = "text/plain";
    } else {
      const conf = await conferirArquivo(arquivo, ["pdf", "zip", "jpg", "png", "webp", "gif"], 25 * 1024 * 1024);
      if (!conf.ok) return NextResponse.json({ error: conf.erro }, { status: 400 });
      bytes = new Uint8Array(conf.arquivo.bytes); mime = conf.arquivo.contentType;
    }
    const lido = await lerTexto(bytes, mime, arquivo.name);
    if (!lido.ok) return NextResponse.json({ error: lido.erro }, { status: 400 });
    blocos = textoEmBlocos(lido.texto);
    if (lido.cortado) aviso = "O arquivo é muito longo: confira o fim do texto.";
    titulo = String(form.get("titulo") ?? "").trim() || arquivo.name.replace(/\.[^.]+$/, "");
  } else {
    const b = await request.json().catch(() => ({}));
    titulo = String(b.titulo ?? "").trim();
    contratoId = uuidOuNull(b.contrato_id);
    propertyId = uuidOuNull(b.property_id);
    modeloId = uuidOuNull(b.modelo_id);
    arquivoId = uuidOuNull(b.arquivo_id);
    if (arquivoId) {
      const { data: arq } = await admin.from("juridico_arquivos").select("id, nome, storage_path, mime, texto_ocr, property_id, contrato_id").eq("id", arquivoId).is("apagado_em", null).maybeSingle();
      if (!arq) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
      let texto = arq.texto_ocr as string | null;
      if (!texto) {
        const dl = await admin.storage.from("docs").download(arq.storage_path);
        if (dl.error || !dl.data) return NextResponse.json({ error: "Não foi possível abrir o arquivo." }, { status: 500 });
        const lido = await lerTexto(new Uint8Array(await dl.data.arrayBuffer()), arq.mime ?? dl.data.type, arq.nome);
        if (!lido.ok) return NextResponse.json({ error: lido.erro }, { status: 400 });
        texto = lido.texto;
        await admin.from("juridico_arquivos").update({ texto_ocr: texto, ocr_em: new Date().toISOString(), ocr_erro: null }).eq("id", arq.id);
      }
      blocos = textoEmBlocos(texto);
      modo = "analise";
      titulo ||= `Análise · ${arq.nome.replace(/\.[^.]+$/, "")}`;
      propertyId ??= arq.property_id; contratoId ??= arq.contrato_id;
      await admin.from("juridico_arquivos").update({ modo: "analise" }).eq("id", arq.id);
    } else if (modeloId) {
      const { data: m } = await admin.from("juridico_modelos").select("nome, blocos").eq("id", modeloId).maybeSingle();
      if (!m) return NextResponse.json({ error: "Modelo não encontrado." }, { status: 404 });
      // cada documento ganha identidades novas para as cláusulas (o modelo segue intacto)
      blocos = (blocosValidos(m.blocos) ?? []).map((x) => ({ ...x, id: novoId() }));
      titulo ||= m.nome.replace(/\s*\(modelo inicial\)\s*/i, "");
    } else if (Array.isArray(b.blocos)) {
      blocos = blocosValidos(b.blocos) ?? [];
    }
  }
  if (!blocos.length) blocos = [{ id: novoId(), titulo: "", texto: "" }];
  if (titulo.length < 3) return NextResponse.json({ error: "Dê um título ao documento." }, { status: 400 });
  if (contratoId && !propertyId) {
    const { data: c } = await admin.from("contratos_gerais").select("property_id").eq("id", contratoId).maybeSingle();
    if (!c) return NextResponse.json({ error: "Contrato não encontrado." }, { status: 404 });
    propertyId = c.property_id;
  }
  const { data, error } = await admin.from("juridico_documentos").insert({
    titulo: titulo.slice(0, 200), modo, blocos, contrato_id: contratoId, property_id: propertyId, modelo_id: modeloId,
    arquivo_origem_id: arquivoId, criado_por: a!.userId, atualizado_por: a!.userId,
  }).select("id, codigo").single();
  if (error) return NextResponse.json({ error: error.code === "42P01" ? "Rode a migration 0189 para usar o editor." : "Não foi possível criar." }, { status: 400 });
  await admin.from("juridico_documento_versoes").insert({ documento_id: data.id, numero: 1, blocos, nota: modo === "analise" ? "Texto do original recebido" : "Versão inicial", por: a!.userId });
  await logAudit({ user_id: a!.userId, acao: "juridico_documento_criado", entidade: "juridico_documentos", entidade_id: data.id, dados_depois: { titulo, modo, contratoId, modeloId, arquivoId } });
  return NextResponse.json({ ok: true, id: data.id, codigo: data.codigo, aviso });
}
