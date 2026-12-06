import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

function carregar(caminho, deps) {
  const fonte=readFileSync(new URL("../src/"+caminho,import.meta.url),"utf8");
  const js=ts.transpileModule(fonte,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const modulo={};
  compileFunction(js,["require","exports"])(nome=>{assert.ok(Object.hasOwn(deps,nome),nome);return deps[nome];},modulo);
  return modulo;
}

// Imagem e gravações curtas de silêncio/quadro preto geradas com FFmpeg.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAHElEQVR4nGNkIBGwjGogArAQowgZjGogBtA+lABiAAA+i8hokAAAAABJRU5ErkJggg==", "base64");
const ogg = Buffer.from("T2dnUwACAAAAAAAAAAAAAAAAAAAAAAIotXIBE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAAAAAAAABAAAASZW+VAEuT3B1c1RhZ3MGAAAAZmZtcGVnAQAAABQAAABlbmNvZGVyPUxhdmMgbGlib3B1c09nZ1MABHgMAAAAAAAAAAAAAAIAAABLmwD1BAMDAwP4//74//74//74//4=", "base64");
const webmAudio = Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggE47AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEBOAAAAAAAAFlSua+2uAQAAAAAAAGTXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhkFfT1BVU1aqg2MuoFa7hATEtACDgQIj44OEATEtAOGRn4EBtYhA53AAAAAAAGJkgRBjopNPcHVzSGVhZAEBOAGAuwAAAAAAElTDZ61zc6pjwItjxYgAAAAAAAAAAWfImUWjh0VOQ09ERVJEh4xMYXZjIGxpYm9wdXMfQ7Z1s+eBAKOHgQAAgPj//qOHgQAVgPj//qOHgQApgPj//qCToYeBAD0A+P/+m4EHdaKEAM3+YA==", "base64");
const webmVideo = Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIG7TbuMU6uEElTDZ1OsggEI7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmlSrXsYMPQkBNgIRMYXZmV0GETGF2ZhZUrmvIrgEAAAAAAAA/14EBc8WIAAAAAAAAAAGcgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QL68IA4JCwgRC6gRCagQJVsIRVuYEBElTDZ7Bzc61jwItjxYgAAAAAAAAAAWfInEWjh0VOQ09ERVJEh49MYXZjIGxpYnZweC12cDkfQ7Z1peeBAKOggQAAgIJJg0IAAPAA9gA4JBwYSgAAMGAAABC///1IjAA=", "base64");
const anexos = carregar("lib/midia/tipo-anexo.ts", {
  "@/lib/seguranca/arquivos": carregar("lib/seguranca/arquivos.ts", {}),
});
const corpoLimitado = carregar("lib/seguranca/corpo-limitado.ts", {});

function requisicaoArquivo(bytes, tipo, gravado = false) {
  const form = new FormData();
  form.set("arquivo", new File([bytes], "teste.bin", { type: tipo }));
  if (gravado) form.set("gravado", "1");
  return new Request("https://example.invalid/anexo", { method: "POST", body: form });
}

test("Atendimento valida o arquivo antes de encaminhar e preserva documentos avulsos como download", async () => {
  const id = crypto.randomUUID(), envios = [];
  const consulta = { select: () => consulta, eq: () => consulta, maybeSingle: async () => ({ data: { id, setor: "comercial" } }) };
  const rota = carregar("app/api/admin/atendimento/[id]/arquivo/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/atendimento": { atorAtendimento: async () => ({ ehArini: true, userId: "teste" }), papelAtendimento: async () => ({}), podeVer: () => true },
    "@/lib/audit": {}, "@/lib/meta": {}, "@/lib/meta-mensagens": { contatoSocial: () => false },
    "@/lib/supabase/admin": { supabaseAdmin: () => ({ from: () => consulta }) },
    "@/lib/whatsapp/midia-saida": { enviarMidiaNaConversa: async (envio) => { envios.push(envio); return { duplicada: true, id }; } },
    "@/lib/seguranca/limite": { limitar: () => ({ permitido: true }) },
    "@/lib/midia/tipo-anexo": anexos, "@/lib/seguranca/corpo-limitado": corpoLimitado,
  });
  for (const [bytes, mime, tipo, transporte, gravado = false] of [
    [png, "image/png", "image", "image/png"],
    [ogg, "audio/ogg", "audio", "audio/ogg"],
    [webmAudio, "audio/webm;codecs=opus", "audio", "audio/webm", true],
    [webmVideo, "video/webm", "document", "application/octet-stream"],
    [Buffer.from("arquivo administrativo"), "text/html", "document", "application/octet-stream"],
    [Buffer.from("PK\x03\x04"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ]) {
    const res = await rota.POST(requisicaoArquivo(bytes, mime, gravado), { params: { id } });
    assert.equal(res.status, 200, await res.text());
    assert.deepEqual(envios.at(-1).dados, bytes);
    assert.equal(envios.at(-1).tipo, tipo);
    assert.equal(envios.at(-1).mime, transporte);
  }
  const totalValido = envios.length;
  for (const [bytes, mime, gravado = false] of [
    [ogg, "image/png"], [png, "audio/ogg"], [webmVideo, "audio/webm"], [webmAudio, "video/webm"],
    [png, "image/png", true], [Buffer.from("arquivo administrativo"), "audio/ogg"], [png, "text/plain"],
  ]) {
    const res = await rota.POST(requisicaoArquivo(bytes, mime, gravado), { params: { id } });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /formato/);
  }
  assert.equal(envios.length, totalValido);
});

test("Produção de marketing grava bytes e hash do PNG e do vídeo WebM e barra formatos trocados antes da gravação", async () => {
  const id = crypto.randomUUID(), objetos = [], linhas = [];
  const pauta = { select: () => pauta, eq: () => pauta, maybeSingle: async () => ({ data: { id } }) };
  const db = {
    from: (nome) => nome === "crm_mkt_pautas" ? pauta : { insert: async (linha) => { linhas.push(linha); return {}; } },
    storage: { from: (bucket) => ({ upload: async (chave, bytes, opcoes) => { objetos.push({ bucket, chave, bytes, opcoes }); return {}; } }) },
  };
  const rota = carregar("app/api/admin/marketing/producao/[id]/route.ts", {
    "node:crypto": crypto, "@/lib/authz": { ator: async () => ({ userId: "teste" }), temSetor: () => true },
    "@/lib/supabase/admin": { supabaseAdmin: () => db }, "@/lib/audit": { logAudit: async () => {} },
    "@/lib/producao-marketing": { FASES: { editada: true } }, "@/lib/midia/tipo-anexo": anexos,
    "@/lib/seguranca/corpo-limitado": corpoLimitado,
  });
  for (const [bytes, mime] of [[png, "image/png"], [webmVideo, "video/webm"]]) {
    const res = await rota.POST(requisicaoArquivo(bytes, mime), { params: { id } });
    assert.equal(res.status, 200, await res.text());
    assert.equal(objetos.at(-1).bucket, "docs");
    assert.deepEqual(objetos.at(-1).bytes, bytes);
    assert.deepEqual(objetos.at(-1).opcoes, { contentType: mime, upsert: false });
    assert.equal(linhas.at(-1).sha256, crypto.createHash("sha256").update(bytes).digest("hex"));
  }
  for (const [bytes, mime] of [[ogg, "image/png"], [webmAudio, "video/webm"], [png, "application/pdf"], [ogg, "audio/ogg"]]) {
    const res = await rota.POST(requisicaoArquivo(bytes, mime), { params: { id } });
    assert.equal(res.status, 400);
    assert.ok((await res.json()).error);
  }
  assert.deepEqual([objetos.length, linhas.length], [2, 2]);
});
test("Cópia privada guarda os bytes do áudio antes do envio, uma repetição não duplica e a falha de armazenamento impede o envio",async()=>{
  const eventos=[], mensagens=new Map(), arquivos=new Map();
  let falharStorage=false;
  const db={from(){let id,sit,atualizacao;
    const aplicar=()=>{const m=mensagens.get(id);if(atualizacao&&m&&(!sit||sit===m.status))Object.assign(m,atualizacao);return {data:m,error:null};};
    const q={insert:async linha=>{if(mensagens.has(linha.id))return {error:{code:"23505"}};mensagens.set(linha.id,linha);eventos.push("reserva");return {error:null};},
      update:valor=>{atualizacao=valor;return q;},select:()=>q,eq:(k,v)=>{if(k==="id")id=v;else if(k==="status")sit=v;return q;},maybeSingle:async()=>aplicar(),
      then:(a,b)=>Promise.resolve(aplicar()).then(a,b)};
    return q;},storage:{from:bucket=>({upload:async(caminho,dados,op)=>{assert.equal(bucket,"docs");assert.equal(op.upsert,false);eventos.push("copia");if(falharStorage)return {error:"falhou"};arquivos.set(caminho,Buffer.from(dados));return {error:null};}})}};
  const midia=carregar("lib/whatsapp/midia-saida.ts",{"server-only":{},"node:crypto":crypto,"@/lib/supabase/admin":{supabaseAdmin:()=>db},
    "@/lib/meta":{enviarArquivoWhatsapp:async(_,arquivo)=>{eventos.push("provedor");assert.deepEqual(Buffer.from(arquivo.base64,"base64"),Buffer.from([0,1,2,255]));return "synthetic-message";}}});
  const e={id:crypto.randomUUID(),conversa:crypto.randomUUID(),autor:crypto.randomUUID(),telefone:"fixture",dados:Buffer.from([0,1,2,255]),tipo:"audio",mime:"audio/ogg",nome:"voz.ogg",legenda:""};
  assert.deepEqual(await midia.enviarMidiaNaConversa(e),{id:e.id,duplicada:false});
  assert.deepEqual(eventos,["reserva","copia","provedor"]);
  assert.deepEqual(arquivos.get("whatsapp/midia/"+e.id+"/voz.ogg"),e.dados);
  assert.equal(mensagens.get(e.id).status,"sent");
  assert.deepEqual(await midia.enviarMidiaNaConversa(e),{id:e.id,duplicada:true});
  falharStorage=true;const novo={...e,id:crypto.randomUUID()};
  await assert.rejects(midia.enviarMidiaNaConversa(novo),/guardar/);
  assert.equal(mensagens.get(novo.id).status,"falha");assert.equal(eventos.filter(v=>v==="provedor").length,1);
});
test("Contato público qualifica uma única ficha e valida o telefone, a origem e o aceite",async()=>{
  const registros=new Map();let permitida=true;
  const db={rpc:async(_,args)=>{if(registros.has(args.p_id))return {error:{}};registros.set(args.p_id,args);return {error:null};},from:()=>{let id;const b={select:()=>b,eq:(k,v)=>{if(k==="id")id=v;return b;},maybeSingle:async()=>({data:registros.get(id)})};return b;}};
  const mod=carregar("app/api/contato-imobiliaria/route.ts",{"node:crypto":crypto,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/seguranca/json-limitado":carregar("lib/seguranca/json-limitado.ts",{}),
    "@/lib/seguranca/origem":{conferirOrigem:()=>({ok:permitida})},"@/lib/crmSetores":{FUNIL_QUALIFICACAO:"funil"},"@/lib/seguranca/limite":{ipDoPedido:()=>"fixture",limitar:()=>({permitido:true})}});
  const dados={nome:"Teste",whatsapp:"(11) 99999-0000",pedido:crypto.randomUUID(),aceite:"on",interesse:"locacao"};
  const enviar=(b)=>mod.POST(new Request("https://example.invalid/api/contato-imobiliaria",{method:"POST",body:JSON.stringify(b)}));
  assert.equal((await enviar({...dados,aceite:""})).status,400);
  assert.equal((await enviar({...dados,whatsapp:"abc"})).status,400);
  assert.equal((await enviar(dados)).status,200);assert.equal((await enviar(dados)).status,200);
  assert.equal(registros.size,1);const [f]=registros.values();assert.equal(f.p_autor,null);assert.equal(f.p_dados.locacao,true);assert.equal(f.p_dados.autorizou_contato,true);
  permitida=false;assert.equal((await enviar(dados)).status,403);
});
