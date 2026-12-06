// Fluxos reais do Atendimento, com transporte local e provedor de mensagens simulado.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { createHash, randomUUID } from "node:crypto";
import * as crypto from "node:crypto";
import sharp from "sharp";
import ts from "typescript";
function carregar(arquivo,deps={},processo=process) {
  const js=ts.transpileModule(readFileSync(new URL("../src/"+arquivo,import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m={};compileFunction(js,["require","exports","process"])(id=>{assert.ok(Object.hasOwn(deps,id),id);return deps[id];},m,processo);return m;
}
const origemSintetica = "https://anexos.example.invalid";
test("Foto do WhatsApp aceita somente CDN da conta, guarda imagem válida como privada e preserva cópia após recusa",async()=>{
  const id=randomUUID(),docs=new Map();let tentativa=null,atual=null,chamadas=0;
  const db={from(){let alteracao;let corte=null;const q={update(x){alteracao=x;return q;},or(v){corte=v.split(".lt.")[1];return q;},eq(){return q;},select(){return q;},async maybeSingle(){
    if(corte&&tentativa&&tentativa>=corte)return {data:null,error:null};
    if(alteracao.avatar_tentativa_em)tentativa=alteracao.avatar_tentativa_em;
    if(alteracao.avatar_arquivo)atual=alteracao.avatar_arquivo;
    return {data:{id},error:null};
  }};return q;},storage:{from(t){assert.equal(t,"docs");return{async upload(k,b,op){assert.equal(op.upsert,false);docs.set(k,b);return{error:null};}};}}};
  let origem="https://fora.example.invalid/imagem.jpg";
  const deps={"server-only":{},"node:crypto":crypto,sharp:{default:sharp},"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/whatsapp/evolution":{evolutionFotoContato:async()=>origem}};
  const lib=carregar("lib/atendimento-avatar.ts",deps);
  const png=await sharp({create:{width:12,height:8,channels:3,background:"#789"}}).png().toBuffer();
  const simular=async(url,opt)=>{chamadas++;assert.equal(opt.redirect,"error");assert.ok(url.startsWith("https://pps.whatsapp.net/"));return new Response(new Uint8Array(png));};
  assert.equal(await lib.atualizarAvatar(id,"5511000000000",true,simular),"indisponivel");assert.equal(chamadas,0);
  origem="https://pps.whatsapp.net/avatar.jpg";tentativa=null;
  assert.equal(await lib.atualizarAvatar(id,"5511000000000",false,simular),"atualizada");
  assert.equal((await sharp(docs.get(atual)).metadata()).format,"webp");
  assert.equal(await lib.atualizarAvatar(id,"5511000000000",true,simular),"recente");assert.equal(chamadas,1);
  const original=atual;origem=null;tentativa=null;
  assert.equal(await lib.atualizarAvatar(id,"5511000000000",true,simular),"indisponivel");assert.equal(atual,original);
  assert.ok(!lib.cdnAvatar("https://example.invalid/whatsapp.net"));assert.ok(!lib.cdnAvatar("http://pps.whatsapp.net/a"));
});
test("Caixa respeita a equipe explícita, permite ao membro assumir e mantém o acesso destacado da triagem",async()=>{
  const a=ambiente(),equipe=randomUUID(),caixa=randomUUID();
  a.c.fila_equipe_id=equipe;a.c.fila_caixa_id=caixa;
  a.como(a.vendas,["comercial"]);a.c.setor="comercial";
  a.tab.atendimento_filas_membros.push({user_id:a.vendas,fila_id:caixa});
  assert.equal((await a.get()).status,403);
  a.c.setor=null;a.tab.atendimento_filas_membros.push({user_id:a.vendas,fila_id:equipe});
  assert.equal((await a.get()).status,200);assert.equal((await a.post({acao:"assumir"})).status,200);
  assert.equal(a.c.responsavel,a.vendas);
});

test("Satisfação usa convite único por conversa, recusa respostas repetidas e protege contatos bloqueados",async()=>{
  const c={id:randomUUID(),telefone:"site:qa",fila_caixa_id:randomUUID()},pessoa=randomUUID(),envios=[];
  const tab={atendimento_filas:[{id:c.fila_caixa_id,tipo:"caixa",ativo:true,pesquisa_satisfacao:false}],atendimento_bloqueados:[],atendimento_satisfacao:[],whatsapp_mensagens:[]};
  const db={from(t){
    const filtros=[];let alterar=null,criar=null;
    const run=()=>{
      let linha=tab[t].find(r=>filtros.every(f=>f(r)));
      if(criar){
        if(tab[t].some(r=>r.conversa_id===criar.conversa_id))linha=null;
        else{linha={id:randomUUID(),created_at:new Date().toISOString(),estado:"preparada",respondida_em:null,...criar};tab[t].push(linha);}
      }
      if(alterar&&linha)Object.assign(linha,alterar);
      return {data:linha||null,error:null};
    };
    const q={select(){return q;},eq(k,v){filtros.push(r=>r[k]===v);return q;},is(k,v){return q.eq(k,v);},in(k,v){filtros.push(r=>v.includes(r[k]));return q;},gt(k,v){filtros.push(r=>r[k]>v);return q;},
      update(x){alterar=x;return q;},upsert(x){criar=x;return q;},async insert(x){tab[t].push(x);return{error:null};},async maybeSingle(){return run();},then(ok,no){return Promise.resolve().then(run).then(ok,no);}};
    return q;
  }};
  const deps={"server-only":{},"node:crypto":crypto,"@/lib/atendimento-preferencias":carregar("lib/atendimento-preferencias.ts"),"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/meta-mensagens":{canalDoContato:()=>"site",enviarPeloCanal:async(_,t)=>{envios.push(t);return "";}}};
  const lib=carregar("lib/atendimento-satisfacao.ts",deps,{env:{NEXT_PUBLIC_SITE_URL:"https://local.invalid"}});
  await lib.convidarParaPesquisa(c,pessoa);assert.equal(envios.length,0);
  tab.atendimento_filas[0].pesquisa_satisfacao=true;tab.atendimento_bloqueados.push({telefone:c.telefone});
  await lib.convidarParaPesquisa(c,pessoa);assert.equal(envios.length,0);tab.atendimento_bloqueados.length=0;
  await Promise.all([lib.convidarParaPesquisa(c,pessoa),lib.convidarParaPesquisa(c,pessoa)]);
  assert.equal(envios.length,1);assert.equal(tab.whatsapp_mensagens.length,1);assert.equal(tab.atendimento_satisfacao[0].estado,"enviada");
  const token=envios[0].split("#")[1];assert.equal(tab.atendimento_satisfacao[0].token_hash,lib.resumoToken(token));assert.notEqual(token,tab.atendimento_satisfacao[0].token_hash);
  const api=carregar("app/api/atendimento/avaliar/route.ts",{...deps,"@/lib/atendimento-satisfacao":lib,"@/lib/seguranca/limite":{ipDoPedido:()=>"teste",limitar:async()=>({permitido:true})}});
  const avaliar=(v)=>api.POST(new Request("https://local.invalid/api/atendimento/avaliar",{method:"POST",body:JSON.stringify(v)}));
  assert.equal((await avaliar({token,nota:0,comentario:""})).status,400);
  assert.equal((await avaliar({token,nota:4,comentario:"QA"})).status,200);
  assert.equal((await avaliar({token,nota:1,comentario:""})).status,410);assert.equal(tab.atendimento_satisfacao[0].nota,4);
});

test("Valida as condições, os passos das macros e os tipos de ações configuráveis",()=>{
  const r=carregar("lib/atendimento-relacionamento.ts"),m=carregar("lib/atendimento-macros.ts");
  const campo={campo:"etapa",operador:"igual",valor:"negociacao"};
  assert.ok(r.condicoesValidas([campo]));assert.ok(!r.condicoesValidas([{...campo,campo:"campo_inexistente"}]));
  assert.ok(r.acoesValidas([{tipo:"mensagem",valor:"QA"},{tipo:"prioridade",valor:"alta"}]));
  assert.ok(!r.acoesValidas([{tipo:"prioridade",valor:"sem_valor"}]));
  const a=[{tipo:"prioridade",valor:"urgente"},{tipo:"remover_etiqueta",texto:"qa"},{tipo:"atribuir",setor:"comercial",responsavel:randomUUID()},{tipo:"equipe",equipe:randomUUID()}];
  assert.deepEqual(m.limparPassos(a,["comercial"]),a);
});
const anexosLegado = carregar("lib/atendimento-anexos-legado.ts", { "server-only": {}, "node:crypto": { createHash } }, {
  env: { ATENDIMENTO_MIDIA_LEGADO_HOST_SHA256: createHash("sha256").update(new URL(origemSintetica).hostname).digest("hex") },
});
const setores=carregar("lib/setores.ts"), regras=carregar("lib/crmSetores.ts"),rotulos=carregar("lib/atendimento-rotulos.ts",{"@/lib/setores":setores}),horario=carregar("lib/atendimento-horario.ts");
function ambiente() {
  const dono=randomUUID(),vendas=randomUUID(),juridico=randomUUID(),recepcao=randomUUID(),id=randomUUID(),funil=randomUUID();
  const c={id,codigo:"AT-QA",telefone:"5511000000000",nome:"Contato sintético",setor:null,responsavel:null,status:"aberta",crm_item_id:null,opportunity_id:null,nao_lidas:1,etiquetas:[],resolvida_em:null};
  const tab={atendimento_conversas:[c],atendimento_menu:[{id:1,ocultar_assinatura:false,recepcao_ve_atribuidas:true}],profiles:[{user_id:dono,role:"admin_central",ativo:true},{user_id:vendas,role:"analista_arini",setores:["comercial"],ativo:true},{user_id:juridico,role:"analista_arini",setores:["juridico"],ativo:true},{user_id:recepcao,role:"analista_arini",setores:["suporte"],ativo:true,atendimento_recepcao:true}],atendimento_eventos:[],crm_itens:[],crm_item_eventos:[],whatsapp_mensagens:[],opportunity_events:[],
    atendimento_respostas:[],crm_pipelines:[{id:funil,nome:"Vendas",setor:"comercial",ativo:true}],crm_etapas:[{id:randomUUID(),pipeline_id:funil,ordem:0,nome:"Entrada",sla_horas:24,final:false}],
    atendimento_apps_painel:[],atendimento_contato_notas:[],atendimento_bloqueados:[],atendimento_atendentes:[],atendimento_etiquetas:[],atendimento_permissoes:[],atendimento_filas_membros:[]};
  let ator={userId:dono,ehArini:true,setores:setores.SETOR_IDS};const envios=[],avisos=[];
  const db={from(tabela){if(tabela==="atendimento_historico_mensagens")tabela="whatsapp_mensagens";assert.ok(Object.hasOwn(tab,tabela),tabela);let op="select",dados;const filtros=[];
    const ordens = []; let limite = Infinity, anteriores = null;
    const exec=(single=false)=>{let linhas=tab[tabela].filter(r=>filtros.every(([k,v])=>Array.isArray(v)?v.includes(r[k]):r[k]===v));
      if (anteriores) linhas = linhas.filter((r) => r.created_at < anteriores.data || (r.created_at === anteriores.data && r.id < anteriores.id));
      for (const [campo, asc] of [...ordens].reverse()) linhas.sort((a,b) => (asc ? 1 : -1) * String(a[campo]).localeCompare(String(b[campo])));
      linhas = linhas.slice(0, limite);
      if(op==="insert"){const r={id:randomUUID(),codigo:"CRM-QA",...dados};tab[tabela].push(r);linhas=[r];}
      if(op==="update") for(const r of linhas)Object.assign(r,dados);
      return {data:structuredClone(single?linhas[0]??null:linhas),error:null};};
    const q={select(colunas){if(tabela==='profiles')assert.ok(!colunas.split(',').some(x=>x.trim()==='email'),'email pertence a Auth');return q;},eq(k,v){filtros.push([k,v]);return q;},in(k,v){filtros.push([k,v]);return q;},
      or(filtro) {
        const m = /^created_at\.lt\.([^,]+),and\(created_at\.eq\.([^,]+),id\.lt\.([0-9a-f-]+)\)$/.exec(filtro);
        assert.ok(m); assert.equal(m[1], m[2]); anteriores = { data: m[1], id: m[3] }; return q;
      },
      limit(n){limite=n;return q;},order(k,{ascending=true}={}){ordens.push([k,ascending]);return q;},insert(v){op="insert";dados=v;return q;},update(v){op="update";dados=v;return q;},maybeSingle:async()=>exec(true),single:async()=>exec(true),then(ok,no){return Promise.resolve().then(()=>exec()).then(ok,no);}};return q;}};
  db.auth={admin:{getUserById:async()=>({data:{user:{email:'contato.sintetico@example.invalid'}}})}};
  // A implementação e atomicidade desta RPC são exercitadas no teste SQL separado.
  db.rpc=async(fn,args)=>{
    assert.equal(fn,"fn_atendimento_abrir_crm");assert.equal(args.p_conversa,id);assert.equal(args.p_autor,ator.userId);
    if(c.crm_item_id)return {data:null,error:{code:"23505",message:"Já vinculado"}};
    const item={id:randomUUID(),codigo:"CRM-QA"};tab.crm_itens.push(item);c.crm_item_id=item.id;
    return {data:item,error:null};
  };
  const auth={ator:async()=>ator,temSetor:(a,...s)=>s.some(x=>a.setores.includes(x))};
  const social={canalDoContato:t=>t.startsWith("ig:")?"instagram":"whatsapp",contatoSocial:t=>t.startsWith("ig:"),enviarPeloCanal:async(...v)=>{envios.push(v);return "wa_sintetico";},mensagensSociaisConfiguradas:()=>true};
  const meta={MetaErro:class extends Error {},telefoneWhatsapp:t=>t,provedorWhatsapp:()=>"evolution",whatsappConfigurado:()=>true};
  const deps={"server-only":{},"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/authz":auth,"@/lib/meta":meta,"@/lib/meta-mensagens":social,"@/lib/notificacoes":{notificar:async(...v)=>avisos.push(v)},"@/lib/atendimento-rotulos":rotulos,"@/lib/atendimento-horario":horario,"next/server":{NextResponse:Response,after:()=>{}},"@/lib/rural/atendimento-whatsapp":{pedidoAtendimento:()=>null,respostaAtendimento:async()=>({texto:""})},"@/lib/atendimento-ari":{ariLigada:async()=>false,buscaClaraDeImovel:()=>false,codigoNoTexto:()=>null,pedeHumano:()=>false,responderComAri:async()=>null}};
  const atendimento=carregar("lib/atendimento.ts",deps);
  const api=carregar("app/api/admin/atendimento/[id]/route.ts",{...deps,"next/server":{NextResponse:Response},"@/lib/audit":{logAudit:async()=>{}},"@/lib/seguranca/limite":{limitar:async()=>({permitido:true}),respostaLimite:()=>Response.json({}, {status:429})},"@/lib/crmSetores":regras,"@/lib/setores":setores,"@/lib/atendimento":atendimento,"@/lib/atendimento-anexos-legado":anexosLegado,"@/lib/ia/config":{iaConfigurada:()=>false},"@/lib/ia/copiloto":{copiloto:async()=>null}});
  const contexto = { params: Promise.resolve({ id }) };
  const url = "https://local.invalid/api/admin/atendimento/" + id;
  return {
    c, tab, dono, vendas, juridico, recepcao, funil, envios, avisos,
    depsMidia: { ...deps, "@/lib/atendimento": atendimento },
    sair() { ator = null; },
    como(userId, lista, somenteLeitura = false) { ator = { userId, ehArini: true, setores: lista, somenteLeitura }; },
    get: (antes) => api.GET(new Request(antes === undefined ? url : url + "?" + new URLSearchParams({ antes })), contexto),
    post: (b) => api.POST(new Request(url, { method: "POST", body: JSON.stringify(b) }), contexto),
  };
}

test("Papel da Caixa independe do setor e não autoriza o CRM Comercial", async () => {
  const a = ambiente();
  a.c.setor = "comercial";
  a.como(a.juridico, ["juridico"]);
  assert.equal((await a.get()).status, 403);
  a.tab.atendimento_permissoes.push({user_id: a.juridico, papel: "administrador"});
  const acesso = await (await a.get()).json();
  assert.equal(acesso.papel, "administrador");
  assert.equal(acesso.pode.lead, false);
  a.como(a.juridico, ["juridico"], true);
  assert.equal((await a.post({acao:"nota",texto:"teste"})).status, 403);
  a.tab.atendimento_permissoes[0].papel = "bloqueado";
  a.como(a.juridico, ["comercial"]);
  assert.equal((await a.get()).status, 403);
  assert.equal((await a.post({acao:"nota",texto:"teste"})).status, 403);
  assert.equal(a.tab.atendimento_eventos.length, 0);
});

test("622 mensagens com horários empatados paginam em ordem estável, sem perder anexos nem misturar conversas", async () => {
  const a = ambiente();
  const dados = Array.from({ length: 622 }, (_, i) => ({
    id: "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
    conversa_id: a.c.id, created_at: i < 330 ? "2026-12-01T12:00:00.123456+00:00" : "2026-12-01T12:00:00.123457+00:00",
    texto: i ? "Mensagem" : "[document] " + origemSintetica + "/simulado",
  }));
  a.tab.whatsapp_mensagens.push(...dados.slice().reverse(), { ...dados[0], id: randomUUID(), conversa_id: randomUUID(), texto: "outra conversa" });
  const recente = await (await a.get()).json();
  assert.equal(recente.mensagens.length, 300);
  a.tab.whatsapp_mensagens.push({ ...dados.at(-1), id: randomUUID(), created_at: "2026-12-02T12:00:00Z" });
  const meio = await (await a.get(recente.cursor_anterior)).json();
  const inicio = await (await a.get(meio.cursor_anterior)).json();
  assert.equal(meio.mensagens.length, 300);
  assert.equal(inicio.mensagens.length, 22);
  assert.equal(inicio.cursor_anterior, null);
  assert.equal(inicio.mensagens[0].texto, "[document]");
  assert.deepEqual([...inicio.mensagens, ...meio.mensagens, ...recente.mensagens].map((m) => m.id), dados.map((m) => m.id));
  assert.deepEqual((await (await a.get(recente.cursor_anterior)).json()).mensagens, meio.mensagens);
});

test("Cursor exige a mesma conversa, horário e UUID válidos e acesso atual à fila", async () => {
  const a = ambiente();
  const data = "2026-12-01T12:00:00.123456Z", id = randomUUID();
  for (const cursor of ["", [randomUUID(), data, id].join("|"), [a.c.id, "2026-02-31T12:00:00Z", id].join("|"),
    [a.c.id, data, "inválido"].join("|"), [a.c.id, data, id, "extra"].join("|")]) {
    assert.equal((await a.get(cursor)).status, 400);
  }
  a.c.setor = "comercial";
  a.como(a.juridico, ["juridico"]);
  const cursor = [a.c.id, data, id].join("|");
  assert.equal((await a.get(cursor)).status, 403);
  a.sair();
  assert.equal((await a.get(cursor)).status, 403);
});

test("Junção das páginas com a atualização automática conserva as antigas, incorpora o status novo e não duplica UUID", () => {
  const { unirMensagens } = carregar("lib/atendimento-historico.ts");
  const antiga = { id: "b", created_at: "2026-12-01T00:00:00.123000Z" };
  const meio = { id: "a", created_at: "2026-12-01T00:00:00.123001Z", status: "entregue" };
  const nova = { id: "b2", created_at: meio.created_at };
  const atualizada = { ...meio, status: "lida" };
  const antes = unirMensagens([antiga, meio], [atualizada, nova]);
  const depois = unirMensagens([antiga, meio], unirMensagens([meio], [atualizada, nova]));
  assert.deepEqual(antes, [antiga, atualizada, nova]);
  assert.deepEqual(depois, antes);
  const eco = { ...meio, id: "eco", copia_dispositivo_id: "eco" };
  const confirmado = { ...meio, id: "central", copia_dispositivo_id: "eco" };
  assert.deepEqual(unirMensagens([eco], [confirmado]), [confirmado]);
  assert.deepEqual(unirMensagens([confirmado], [eco]), [confirmado]);
});

function cenarioDoAnexo({ waId = null, temCopia = false, provedor = "evolution" } = {}) {
  const a = ambiente();
  a.c.setor = "comercial";
  const msg = { id: randomUUID(), conversa_id: a.c.id, direcao: "entrada", tipo: "audio", status: "received", canal: "whatsapp", wa_id: waId };
  a.tab.whatsapp_mensagens.push(msg);
  const arquivo = { dados: Buffer.from("audio de teste"), nome: "voz.ogg", mimetype: "audio/ogg" };
  const chamadas = [];
  const rota = carregar("app/api/admin/atendimento/midia/[mensagem]/route.ts", {
    ...a.depsMidia,
    "@/lib/meta": { provedorWhatsapp: () => provedor },
    "@/lib/whatsapp/midia": {
      TIPOS_MIDIA: ["audio"],
      lerMidiaGuardada: async (id) => { chamadas.push(["storage", id]); return temCopia === true || temCopia === id ? arquivo : null; },
      guardarMidiaRecebida: async (id, chave) => { chamadas.push(["evolution", id, chave]); return arquivo; },
    },
  });
  const get = (accept = "*/*", headers = {}) => rota.GET(new Request("https://local.invalid", { headers: { Accept: accept, ...headers } }), { params: Promise.resolve({ mensagem: msg.id }) });
  return { a, msg, chamadas, get };
}

test("Anexo importado sem ID do WhatsApp entrega a cópia privada pelo UUID da mensagem", async () => {
  const { msg, chamadas, get } = cenarioDoAnexo({ temCopia: true });
  const resposta = await get();
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get("content-type"), "audio/ogg");
  assert.equal(resposta.headers.get("cache-control"), "private, no-store");
  assert.equal(await resposta.text(), "audio de teste");
  assert.deepEqual(chamadas, [["storage", msg.id]]);
});

test("Confirmação tardia da Central reproduz o áudio preservado sob o UUID do eco", async () => {
  const eco = randomUUID();
  const { msg, chamadas, get } = cenarioDoAnexo({ temCopia: eco });
  Object.assign(msg, { direcao: "saida", copia_dispositivo_id: eco });
  const res = await get("audio/ogg", { range: "bytes=0-1" });
  assert.equal(res.status, 206);
  assert.equal(await res.text(), "au");
  assert.deepEqual(chamadas, [["storage", msg.id], ["storage", eco]]);
});

test("Sem cópia privada, só um identificador válido na Evolution permite recuperar o arquivo", async () => {
  for (const [waId, provedor] of [[null, "evolution"], [" ", "evolution"], ["https://terceiro.invalid/teste", "evolution"], ["ABC1", "meta"]]) {
    const { msg, chamadas, get } = cenarioDoAnexo({ waId, provedor });
    const resposta = await get();
    assert.equal(resposta.status, 404);
    assert.match((await resposta.json()).error, /anexo não está disponível/);
    assert.deepEqual(chamadas, [["storage", msg.id]]);
  }
  const { msg, chamadas, get } = cenarioDoAnexo({ waId: "ABC123" });
  assert.equal((await get()).status, 200);
  assert.deepEqual(chamadas, [["storage", msg.id], ["evolution", msg.id, "ABC123"]]);
  const documento = await cenarioDoAnexo().get("text/html");
  assert.match(documento.headers.get("content-type"), /^text\/plain/);
  assert.match(await documento.text(), /^Este anexo/);
});

test("Reprodutor recebe os bytes pedidos sem perder as travas da conversa", async () => {
  const { a, get } = cenarioDoAnexo({ temCopia: true });
  for (const [range, conteudo, intervalo] of [
    ["bytes=0-1", "au", "0-1"], ["bytes=2-4", "dio", "2-4"],
    ["bytes=-5", "teste", "9-13"], ["bytes=9-", "teste", "9-13"],
    ["bytes=9-99", "teste", "9-13"],
  ]) {
    const r = await get("*/*", { range });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get("Content-Range"), `bytes ${intervalo}/14`);
    assert.equal(r.headers.get("Content-Length"), String(conteudo.length));
    assert.equal(await r.text(), conteudo);
  }
  for (const range of ["bytes=14-", "bytes=-0", "bytes=3-1"]) {
    const r = await get("*/*", { range });
    assert.equal(r.status, 416);
    assert.equal(r.headers.get("Content-Range"), "bytes */14");
    assert.equal(await r.text(), "");
  }
  assert.equal((await get("*/*", { range: "bytes=0-1", "If-Range": '"anterior"' })).status, 200);
  a.sair();
  assert.equal((await get("*/*", { range: "bytes=0-1" })).status, 403);
});

test("Anexo privado exige acesso à conversa e mensagem disponível antes de consultar o armazenamento", async () => {
  const { a, msg, chamadas, get } = cenarioDoAnexo({ waId: "ABC123", temCopia: true });
  a.como(a.juridico, ["juridico"]);
  assert.equal((await get()).status, 403);
  a.sair();
  assert.equal((await get()).status, 403);
  a.como(a.vendas, ["comercial"]);
  msg.status = "apagada";
  assert.equal((await get()).status, 404);
  assert.deepEqual(chamadas, []);
});

test("Histórico e prévia preservam legenda e link citado, ocultando a origem do anexo legado", async () => {
  const a = ambiente();
  const externo = "https://cliente.invalid/assinatura";
  const texto = `[document] ${origemSintetica}/exemplo.pdf?chave=sintetica\nConferir ${externo}`;
  a.c.ultimo_texto = texto;
  a.tab.whatsapp_mensagens.push({ id: randomUUID(), conversa_id: a.c.id, direcao: "entrada", tipo: "document", texto });
  const resposta = await a.get();
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  assert.equal(corpo.mensagens[0].texto, `[document]\nConferir ${externo}`);
  assert.equal(corpo.conversa.ultimo_texto, corpo.mensagens[0].texto);
  assert.doesNotMatch(JSON.stringify(corpo), /anexos\.example\.invalid|chave=sintetica/);
});

test("Consulta mostra perfil vinculado usando Auth e Leitura não zera pendências da equipe",async()=>{
  const a=ambiente();a.c.setor='comercial';a.c.perfil_user_id=a.vendas;a.como(a.vendas,['comercial'],true);
  const r=await a.get();assert.equal(r.status,200);assert.equal((await r.json()).perfil.email,'contato.sintetico@example.invalid');assert.equal(a.c.nao_lidas,1);
  a.como(a.vendas,['comercial']);assert.equal((await a.get()).status,200);assert.equal(a.c.nao_lidas,0);
});
test("Recepção tria para Comercial; Jurídico não lê nem altera conversa de outra fila",async()=>{
  const a=ambiente();a.como(a.juridico,["juridico"]);
  assert.equal((await a.post({acao:"nota",texto:"Sem autorização"})).status,403);
  a.como(a.recepcao,["suporte"]);
  assert.equal((await a.post({acao:"transferir",setor:"comercial",responsavel:a.vendas})).status,200);
  assert.equal(a.c.setor,"comercial");assert.equal(a.avisos.at(-1)[0],a.vendas);
  a.como(a.juridico,["juridico"]);assert.equal((await a.post({acao:"assumir"})).status,403);
});
test("Transferência exige motivo e responsável ativo do setor de destino",async()=>{
  const a=ambiente();a.c.setor="comercial";a.como(a.vendas,["comercial"]);
  assert.equal((await a.post({acao:"transferir",setor:"juridico",responsavel:a.juridico})).status,400);
  assert.equal((await a.post({acao:"transferir",setor:"juridico",responsavel:a.vendas,motivo:"Analisar contrato"})).status,400);
  assert.equal((await a.post({acao:"transferir",setor:"juridico",responsavel:a.juridico,motivo:"Analisar contrato"})).status,200);
  assert.equal(a.c.setor,"juridico");assert.equal(a.tab.atendimento_eventos.at(-1).acao,"transferencia");
});
test("Atendente assume, responde, resolve e reabre com histórico e mensagem registrada",async()=>{
  const a=ambiente();a.c.setor="comercial";a.como(a.vendas,["comercial"]);
  assert.equal((await a.post({acao:"assumir"})).status,200);
  assert.equal((await a.post({acao:"responder",texto:"Mensagem de homologação"})).status,200);
  assert.equal(a.envios.length,1);assert.equal(a.tab.whatsapp_mensagens.length,1);assert.equal(a.c.nao_lidas,0);
  assert.equal((await a.post({acao:"resolver"})).status,200);assert.ok(a.c.resolvida_em);
  assert.equal((await a.post({acao:"reabrir"})).status,200);assert.equal(a.c.resolvida_em,null);
});
test("Transferir conversa resolvida reabre sem manter data de resolução antiga",async()=>{
  const a=ambiente();a.c.setor="comercial";
  assert.equal((await a.post({acao:"resolver"})).status,200);
  assert.equal((await a.post({acao:"transferir",setor:"juridico",motivo:"Nova dúvida contratual"})).status,200);
  assert.equal(a.c.status,"aberta");assert.equal(a.c.resolvida_em,null);
});
test("Abrir CRM duas vezes na mesma conversa não duplica item nem perde vínculo",async()=>{
  const a=ambiente();a.c.setor="comercial";
  assert.equal((await a.post({acao:"abrir_crm",pipeline_id:a.funil})).status,200);
  const original=a.c.crm_item_id;
  assert.equal((await a.post({acao:"abrir_crm",pipeline_id:a.funil})).status,409);
  assert.equal(a.tab.crm_itens.length,1);assert.equal(a.c.crm_item_id,original);
});

test("Falha temporária no Storage repete o upload sem baixar novamente o áudio da Evolution", async () => {
  const dados = Buffer.from("audio sintetico");
  const caminhos = [];
  let downloads = 0;
  const bucket = {
    async upload(caminho, bytes) {
      assert.equal(bytes, dados);
      caminhos.push(caminho);
      return { error: caminhos.length === 1 ? new Error("Storage indisponível") : null };
    },
  };
  const midia = carregar("lib/whatsapp/midia.ts", {
    "server-only": {},
    "./midia-partes": carregar("lib/whatsapp/midia-partes.ts", { "node:crypto": { createHash } }),
    "@/lib/supabase/admin": { supabaseAdmin: () => ({ storage: { from: () => bucket } }) },
    "@/lib/whatsapp/evolution": {
      async evolutionMidiaRecebida() {
        downloads++;
        return { dados, mimetype: "audio/ogg", nome: "voz.ogg" };
      },
    },
  });
  const id = randomUUID();
  const resultado = await midia.guardarMidiaRecebida(id, "mensagem-sintetica");
  assert.equal(resultado.dados, dados);
  assert.equal(downloads, 1);
  assert.deepEqual(caminhos, Array(2).fill(`whatsapp/midia/${id}/voz.ogg`));
});

test("Mídia grande publica o índice ao concluir, sobrevive à repetição e verifica os bytes", async () => {
  const partes = carregar("lib/whatsapp/midia-partes.ts", { "node:crypto": { createHash } });
  const arquivos = new Map();
  const id = randomUUID();
  const dados = Buffer.alloc(8 * 1024 * 1024 + 111, 0x35);
  let falhar = true;
  const bucket = {
    async upload(caminho, bytes, opcoes) {
      assert.equal(opcoes.upsert, false);
      if (falhar && caminho.endsWith("/1")) return { error: new Error("Falha temporária de rede.") };
      if (arquivos.has(caminho)) return { error: { statusCode: "409" } };
      arquivos.set(caminho, new Blob([bytes], { type: opcoes.contentType }));
      return { error: null };
    },
    async download(caminho) {
      return { data: arquivos.get(caminho) ?? null };
    },
    async list() { return { data: [] }; },
  };
  const midia = carregar("lib/whatsapp/midia.ts", {
    "server-only": {}, "./midia-partes": partes,
    "@/lib/supabase/admin": { supabaseAdmin: () => ({ storage: { from: () => bucket } }) },
    "@/lib/whatsapp/evolution": {},
  });
  const arquivo = { dados, nome: "documento.pdf", mimetype: "application/pdf" };
  await assert.rejects(partes.guardarEmPartes(bucket, id, arquivo), /Falha temporária/);
  assert.equal(arquivos.size, 1);
  assert.equal(await midia.lerMidiaGuardada(id), null);
  falhar = false;
  await Promise.all([partes.guardarEmPartes(bucket, id, arquivo), partes.guardarEmPartes(bucket, id, arquivo)]);
  assert.equal(arquivos.size, 3);
  const lida = await midia.lerMidiaGuardada(id);
  assert.deepEqual(lida, arquivo);
  const chaveFinal = [...arquivos.keys()].find(chave => chave.endsWith("/1"));
  arquivos.set(chaveFinal, new Blob([Buffer.alloc(111)]));
  await assert.rejects(midia.lerMidiaGuardada(id), /diverge/);
  arquivos.delete(chaveFinal);
  await assert.rejects(midia.lerMidiaGuardada(id), /incompleta/);
});

test("Atendimento continua lendo o arquivo simples legado", async () => {
  const objeto = new Blob(["legado"], { type: "audio/ogg" });
  const id = randomUUID();
  const bucket = {
    async list() { return { data: [{ name: "voz.ogg", id: "objeto" }] }; },
    async download(path) { assert.equal(path, `whatsapp/midia/${id}/voz.ogg`); return { data: objeto }; },
  };
  const midia = carregar("lib/whatsapp/midia.ts", {
    "server-only": {}, "./midia-partes": carregar("lib/whatsapp/midia-partes.ts", { "node:crypto": { createHash } }),
    "@/lib/supabase/admin": { supabaseAdmin: () => ({ storage: { from: () => bucket } }) },
    "@/lib/whatsapp/evolution": {},
  });
  assert.deepEqual(await midia.lerMidiaGuardada(id), { dados: Buffer.from("legado"), nome: "voz.ogg", mimetype: "audio/ogg" });
});

test("Recepção restrita vê a central e a própria fila, sem acesso direto à conversa já encaminhada",async()=>{
  const a=ambiente();a.tab.atendimento_menu[0].recepcao_ve_atribuidas=false;a.como(a.recepcao,["recepcao"]);a.c.setor="juridico";a.c.responsavel=a.juridico;
  assert.equal((await a.get()).status,403);
  a.c.responsavel=a.recepcao;assert.equal((await a.get()).status,200);
  a.c.responsavel=null;a.c.setor=null;assert.equal((await a.get()).status,200);
  a.c.fila_equipe_id=randomUUID();assert.equal((await a.get()).status,403);
  a.tab.atendimento_filas_membros.push({user_id:a.recepcao,fila_id:a.c.fila_equipe_id});assert.equal((await a.get()).status,200);
});
