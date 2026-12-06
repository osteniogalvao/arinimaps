// Transporta somente os materiais da imobiliária que faltam no Brasil.
// Padrão: confere as fontes e o plano sem escrever; --aplicar autoriza a cópia.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";

const digest = (buf) => createHash("sha256").update(buf).digest("hex");
const banco = (e) => createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const falhou = (e, acao) => { if (e) throw new Error(acao + " (" + (e.code || e.statusCode || "falha") + ")."); };
async function listar(db, tabela, campos, filtro) {
  const linhas = [];
  for (let inicio = 0; ; inicio += 500) {
    let q = db.from(tabela).select(campos);
    if (filtro) q = filtro(q);
    const { data, error } = await q.order("id").range(inicio,inicio + 499);
    falhou(error, "Consultar " + tabela);
    linhas.push(...data);
    if (data.length < 500) return linhas;
  }
}

export function chaveArquivoOficial(valor, path, origem) {
  const link = new URL(valor);
  if (link.origin !== new URL(origem).origin || link.search || link.hash || link.username || link.password) throw new Error("Origem de material inesperada.");
  const chave = decodeURIComponent(link.pathname.slice(1));
  if (!chave.startsWith("property-media/") || chave.split("/").some((p) => !p || p === "." || p === "..") ||
    (chave !== path && chave !== "property-media/" + path)) throw new Error("Caminho de material inesperado.");
  return chave;
}

export function tipoImagem(buf) {
  if(buf.subarray(0,3).toString("hex")==="ffd8ff") return ["jpg","image/jpeg"];
  if(buf.subarray(0,8).toString("hex")==="89504e470d0a1a0a") return ["png","image/png"];
  if(buf.subarray(0,4).toString()==="RIFF" && buf.subarray(8,12).toString()==="WEBP") return ["webp","image/webp"];
  throw new Error("Tipo da imagem não reconhecido.");
}

export async function copiaVerificada(bucket, path, buf, contentType, aplicar) {
  const hash = digest(buf);
  async function ler() {
    const { data,error } = await bucket.download(path);
    if (error) {
      if (["400","404"].includes(String(error.statusCode ?? error.status)) && /not found|does not exist|object not found/i.test(error.message)) return false;
      throw new Error("Falha ao verificar a cópia privada.");
    }
    const bytes = Buffer.from(await data.arrayBuffer());
    if (bytes.length !== buf.length || digest(bytes)!==hash) throw new Error("A cópia existente diverge do original.");
    return true;
  }
  const existe = await ler();
  if (!existe && aplicar) {
    const { error } = await bucket.upload(path,buf,{ contentType, upsert:false });
    // Uma execução concorrente pode ter acabado de gravar o mesmo objeto.
    if (error && !await ler()) throw new Error("Falha ao criar a cópia privada.");
    if (!await ler()) throw new Error("Cópia privada indisponível após gravação.");
  }
  return { hash, existe, gravado: aplicar && !existe };
}

async function inserirOuConfirmar(db,tabela,linha,campos,aplicar) {
  const ler = () => db.from(tabela).select(campos.join(",")).eq("id",linha.id).maybeSingle();
  let resultado = await ler(); falhou(resultado.error,"Conferir registro");
  const existia = !!resultado.data;
  if (!existia && aplicar) {
    const ins = await db.from(tabela).insert(linha);
    if (ins.error?.code !== "23505") falhou(ins.error,"Registrar " + tabela);
    resultado=await ler(); falhou(resultado.error,"Reler registro");
    if (!resultado.data) throw new Error("Registro ausente após gravação.");
  }
  if (resultado.data && campos.some((k)=>resultado.data[k]!==linha[k])) throw new Error("UUID de origem em conflito com o destino.");
  return existia;
}

async function transportar() {
  const args = process.argv.slice(2);
  if (args.some((arg)=>arg!=="--aplicar")) throw new Error("Use somente --aplicar para autorizar escrita.");
  if (!process.env.ARINI_NEGOCIOS_ENV || !process.env.ARINI_BRASIL_ENV) throw new Error("Informe ARINI_NEGOCIOS_ENV e ARINI_BRASIL_ENV com os caminhos privados de origem e destino.");
  const antigo = parseEnv(readFileSync(resolve(process.env.ARINI_NEGOCIOS_ENV),"utf8"));
  const brasil = parseEnv(readFileSync(resolve(process.env.ARINI_BRASIL_ENV),"utf8"));
  if (new URL(antigo.NEXT_PUBLIC_SUPABASE_URL).origin === new URL(brasil.NEXT_PUBLIC_SUPABASE_URL).origin) throw new Error("Os projetos de origem e destino são iguais.");
  const origem = banco(antigo), destino = banco(brasil), aplicar=args.includes("--aplicar");
  const bucket = destino.storage.from("docs");
  const {data:cfg,error:errCfg} = await destino.storage.getBucket("docs");
  if (errCfg || !cfg || cfg.public !== false) throw new Error("O destino precisa ser um bucket privado.");
  const s3 = new S3Client({ region:"auto",endpoint:"https://"+antigo.R2_ACCOUNT_ID+".r2.cloudflarestorage.com",credentials:{accessKeyId:antigo.R2_ACCESS_KEY_ID,secretAccessKey:antigo.R2_SECRET_ACCESS_KEY} });
  const [imoveis,cadastros,galeria,docs,contratos] = await Promise.all([
    listar(origem,"properties","id,codigo,fonte_leads,foto_principal_url,foto_principal_path"),
    listar(destino,"properties","id,codigo,caracteristicas"), listar(origem,"property_media","id,property_id,tipo,url,storage_path"),
    listar(origem,"property_documents","id,property_id,tipo,storage_path,nome,created_at"),
    listar(origem,"contracts","id,property_id,tipo,status_assinatura,partes,valor,arquivo_url,storage_path,criado_em,assinado_em"),
  ]);
  const oficiais = new Map(imoveis.filter(i=>i.fonte_leads!=="arini_brasil").map(i=>[i.id,i]));
  const espelhos = new Map(cadastros.filter(i=>i.caracteristicas?.origem==="arini_negocios").map(i=>[i.caracteristicas.origem_codigo,i]));
  const espelho = (origemId) => espelhos.get(oficiais.get(origemId)?.codigo);
  const fontes = [];
  const incluir = (item) => {
    if (espelho(item.imovel)?.caracteristicas?.origem_fotos?.includes(item.url)) return;
    fontes.push({...item,chave:chaveArquivoOficial(item.url,item.path,antigo.R2_PUBLIC_URL)});
  };
  for(const i of oficiais.values()) if(i.foto_principal_url) incluir({id:i.id,imovel:i.id,finalidade:"capa",url:i.foto_principal_url,path:i.foto_principal_path});
  for(const m of galeria) if(oficiais.has(m.property_id)) {
    if (m.tipo!=="imagem" && !espelho(m.property_id)?.caracteristicas?.origem_fotos?.includes(m.url)) throw new Error("Há um novo formato de galeria para conferir.");
    incluir({id:m.id,imovel:m.property_id,finalidade:"galeria",url:m.url,path:m.storage_path});
  }
  const contagem = {imagens:0,documentos:0,contratos:0,copias_iguais_antes:0,copias_iguais_depois:0,registros_antes:0,registros_depois:0,bytes:0};
  const registrarCopia = (buf,copia) => {contagem.bytes+=buf.length; if(copia.existe)contagem.copias_iguais_antes++; if(copia.existe||aplicar)contagem.copias_iguais_depois++};
  const registrarLinha = (existe) => {if(existe)contagem.registros_antes++;if(existe||aplicar)contagem.registros_depois++};
  for(const m of fontes) {
    const resposta = await s3.send(new GetObjectCommand({Bucket:antigo.R2_BUCKET,Key:m.chave}));
    if (!resposta.ContentLength || resposta.ContentLength>25*1024*1024) throw new Error("Tamanho de imagem fora da faixa aceita.");
    const buf=Buffer.from(await resposta.Body.transformToByteArray());
    if (buf.length!==resposta.ContentLength) throw new Error("Leitura incompleta da imagem.");
    const [ext,mime]=tipoImagem(buf), path="crm/negocios/materiais/"+m.imovel+"/"+m.id+"."+ext;
    const copia=await copiaVerificada(bucket,path,buf,mime,aplicar);registrarCopia(buf,copia);
    registrarLinha(await inserirOuConfirmar(destino,"crm_negocios_materiais",{id:m.id,origem_imovel:m.imovel,finalidade:m.finalidade,storage_path:path,sha256:copia.hash,tamanho:buf.length},["id","origem_imovel","finalidade","storage_path","sha256","tamanho"],aplicar));
    contagem.imagens++;
  }
  for(const d of docs) {
    const im=espelho(d.property_id);if(!im || !d.storage_path || d.tipo!=="contrato") throw new Error("Documento requer correspondência ou classificação manual.");
    const r=await origem.storage.from("property-documents").download(d.storage_path);
    if(r.error||!r.data) throw new Error("Falha ao ler documento privado da origem.");
    const buf=Buffer.from(await r.data.arrayBuffer());if(buf.length>25*1024*1024 || buf.subarray(0,5).toString()!=="%PDF-") throw new Error("Formato de documento inesperado.");
    const path="imoveis/"+im.id+"/contrato-"+d.id+".pdf";
    const {data:mesmoTipo,error}=await destino.from("property_documents").select("id").eq("property_id",im.id).eq("tipo",d.tipo).is("substituido_por",null);
    falhou(error,"Conferir versões");if(mesmoTipo.some(v=>v.id!==d.id))throw new Error("O imóvel já possui um documento deste tipo; confira a versão.");
    const copia=await copiaVerificada(bucket,path,buf,"application/pdf",aplicar);registrarCopia(buf,copia);
    registrarLinha(await inserirOuConfirmar(destino,"property_documents",{id:d.id,property_id:im.id,tipo:d.tipo,storage_path:path,nome_arquivo:d.nome||"Contrato importado.pdf",created_at:d.created_at,verificado:false},["id","property_id","tipo","storage_path"],aplicar));
    contagem.documentos++;
  }
  for(const c of contratos) {
    const im=espelho(c.property_id);
    if(!im || c.tipo!=="locacao" || c.status_assinatura!=="pendente" || c.arquivo_url || c.storage_path || c.assinado_em || Object.keys(c.partes??{}).length) throw new Error("Contrato requer conferência manual de partes, assinatura ou arquivo.");
    const {data:outros,error}=await destino.from("contratos_gerais").select("id").eq("property_id",im.id).eq("tipo",c.tipo);
    falhou(error,"Conferir contratos existentes");if(outros.some(v=>v.id!==c.id))throw new Error("Já existe contrato do mesmo tipo e imóvel para conferir.");
    registrarLinha(await inserirOuConfirmar(destino,"contratos_gerais",{id:c.id,property_id:im.id,tipo:c.tipo,partes:"A identificar",etapa:"entrada",status:"rascunho",valor:c.valor,created_at:c.criado_em,etapa_em:c.criado_em,observacoes:"CRM Arini Negócios: assinatura pendente. O cadastro de origem não informa as partes nem inclui um arquivo do contrato."},["id","property_id","tipo"],aplicar));
    contagem.contratos++;
  }
  console.log(JSON.stringify({modo:aplicar?"aplicacao":"conferencia",...contagem}));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) transportar().catch((e)=>{
  // As mensagens próprias descrevem a operação. Nomes, URLs e identificadores
  // retornados por provedores ficam fora dos logs.
  console.error(e?.$metadata ? "Falha na leitura autenticada do armazenamento." : e.message);
  process.exitCode=1;
});
