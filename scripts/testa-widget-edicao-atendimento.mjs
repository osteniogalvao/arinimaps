import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

const load=(file,deps={})=>{
  const source=readFileSync(new URL("../src/"+file,import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};compileFunction(js,["require","exports"])(k=>{assert.ok(Object.hasOwn(deps,k),k);return deps[k]},exports);return exports;
};
const regras=load("lib/atendimento-widget.ts"),ed=load("lib/atendimento-edicao.ts"),corpo=load("lib/seguranca/json-limitado.ts");
const script=load("lib/atendimento-widget-script.ts");
const id=()=>randomUUID();
const site="https://equipe.example", outro="https://outro.example";
function mockDb(tabelas){
  return {from(tabela){
    const tabelaAtual=tabelas[tabela];assert.ok(tabelaAtual,tabela);
    const filtros=[];let op="select",valor;
    const obter=(unico=false)=>{
      let linhas=tabelaAtual.filter(l=>filtros.every(f=>f(l)));
      if(op==="insert"){linhas=[{id:id(),created_at:new Date().toISOString(),...valor}];tabelaAtual.push(...linhas);}
      if(op==="update")for(const l of linhas)Object.assign(l,valor);
      return {data:structuredClone(unico?linhas[0]??null:linhas),error:null};
    };
    const q={select:()=>q,order:()=>q,limit:()=>q,eq:(k,v)=>{filtros.push(l=>l[k]===v);return q},is:(k,v)=>{filtros.push(l=>(l[k]??null)===v);return q},
      or:f=>{assert.equal(f,"status.is.null,status.neq.apagada");filtros.push(l=>l.status!=="apagada");return q;},
      insert:v=>{op="insert";valor=v;return q},update:v=>{op="update";valor=v;return q},maybeSingle:async()=>obter(true),single:async()=>obter(true),
      then:(resolve,reject)=>Promise.resolve().then(()=>obter()).then(resolve,reject)};
    return q;
  }};
}
test("Widget exige origem exata e isola os visitantes entre duas instalações e origens",async()=>{
  const caixa=(token)=>({id:id(),token,ativo:true,titulo:"Atendimento de teste",origens:[site,outro],pedir_nome:true,cor:"#125a41",saudacao:"Olá",posicao:"direita"});
  const a=caixa(id()),b=caixa(id());
  const ts={atendimento_widgets:[a,b],atendimento_widget_sessoes:[],whatsapp_mensagens:[],atendimento_bloqueados:[]};
  const db=mockDb(ts),recebidas=[];
  const api=load("app/api/widget/[token]/[operacao]/route.ts",{"@/lib/seguranca/json-limitado":corpo,"node:crypto":{randomBytes,createHash},
    "@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/atendimento":{entradaAtendimento:async o=>{recebidas.push(o);return true}},
    "@/lib/seguranca/limite":{ipDoPedido:()=>"local",limitar:async()=>({permitido:true})},"@/lib/atendimento-widget":regras,"@/lib/atendimento-widget-script":script});
  const fazer=(box,op,method,origem=site,token="",body)=>api[method](new Request("https://brasil.example/api/widget/"+box.token+"/"+op,{method,
    headers:{Origin:origem,...(token?{Authorization:"Bearer "+token}:{}),"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})}),{params:Promise.resolve({token:box.token,operacao:op})});
  assert.equal(regras.origemWidget("https://site.example/path"),null);
  assert.equal(regras.origemWidget("https://*.site.example"),null);
  assert.equal(regras.origemWidget("https://site.example"),"https://site.example");
  assert.equal((await fazer(a,"config","GET","https://equipe.example.fora.invalid")).status,404);
  const opts=await fazer(a,"messages","OPTIONS");assert.equal(opts.status,204);assert.equal(opts.headers.get("Access-Control-Allow-Origin"),site);
  const conf=await fazer(a,"config","GET");assert.equal((await conf.json()).preChatAtivo,true);
  assert.equal((await fazer(a,"session","POST",site,"",{})).status,400);
  const resp=await fazer(a,"session","POST",site,"",{preChat:{nome:"Visitante sintético"}}), {contactToken}=await resp.json();assert.equal(resp.status,201);assert.match(contactToken,/^[a-f0-9]{64}$/);
  assert.equal((await fazer(a,"session","POST",site,contactToken,{})).status,200);
  assert.equal((await fazer(b,"messages","GET",site,contactToken)).status,404);
  assert.equal((await fazer(a,"messages","GET",outro,contactToken)).status,404);
  assert.equal((await fazer(a,"messages","POST",site,contactToken,{texto:"Teste privado"})).status,201);
  assert.equal(recebidas.length,1);assert.ok(!JSON.stringify(ts).includes(contactToken));
  ts.whatsapp_mensagens.push({id:id(),telefone:recebidas[0].telefone,canal:"site",direcao:"saida",texto:"Resposta sintética",created_at:new Date().toISOString()});
  const hist=await(await fazer(a,"messages","GET",site,contactToken)).json();assert.equal(hist.mensagens.length,2);
  ts.atendimento_bloqueados.push({telefone:recebidas[0].telefone});assert.equal((await fazer(a,"messages","POST",site,contactToken,{texto:"Não enviar"})).status,403);
  assert.equal((await fazer(a,"messages","POST",site,contactToken,{texto:"x".repeat(9500)})).status,400);
  a.ativo=false;assert.equal((await fazer(a,"messages","GET",site,contactToken)).status,404);
});
test("Edição preserva autoria, fila, nota e confirmação do provedor para o mesmo texto",async()=>{
  const user=id(),conv=id(),msg=id(),nota=id();let chamado=0,recusar=false,permitir=true,leitura=false,admin=false;
  const enviado={id:msg,conversa_id:conv,tipo:"text",direcao:"saida",enviado_por:user,status:"sent",texto:"*Ana:* Original",wa_id:"QA-WA",canal:"whatsapp",created_at:new Date().toISOString()};
  const n={id:nota,conversa_id:conv,acao:"nota",autor:user,texto:"Nota original"};
  const ts={atendimento_conversas:[{id:conv,telefone:"551199990000"}],whatsapp_mensagens:[enviado],atendimento_eventos:[n]},db=mockDb(ts);
  class EvolutionErro extends Error {entregaIncerta=false;}
  const api=load("app/api/admin/atendimento/[id]/edicao/route.ts",{"@/lib/atendimento":{atorAtendimento:async()=>({ehArini:true,userId:user,somenteLeitura:leitura}),podeVer:()=>permitir,papelAtendimento:async()=>admin?"administrador":"atendente"},
    "@/lib/meta":{provedorWhatsapp:()=>"evolution"},"@/lib/whatsapp/evolution":{EvolutionErro,evolutionEditarTexto:async(t,mid,novo)=>{chamado++;assert.equal(mid,"QA-WA");assert.equal(novo,"*Ana:* Revisado");if(recusar)throw new EvolutionErro();return "id-confirmado"}},
    "@/lib/atendimento-edicao":ed,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/audit":{logAudit:async()=>{}},
    "@/lib/seguranca/json-limitado":corpo,"@/lib/seguranca/origem":{conferirOrigem:()=>({ok:true})}});
  const editar=(tipo,registro,texto,anterior)=>api.POST(new Request(site,{method:"POST",body:JSON.stringify({tipo,registro,texto,anterior})}),{params:Promise.resolve({id:conv})});
  const enviar=()=>editar("mensagem",msg,"Revisado","*Ana:* Original");
  permitir=false;assert.equal((await enviar()).status,403);permitir=true;leitura=true;assert.equal((await enviar()).status,403);leitura=false;
  enviado.enviado_por=id();assert.equal((await enviar()).status,403);enviado.enviado_por=user;
  enviado.created_at=new Date(Date.now()-16*60000).toISOString();assert.equal((await enviar()).status,403);enviado.created_at=new Date().toISOString();assert.equal(chamado,0);
  assert.equal((await editar("nota",nota,"Outra nota","texto antigo")).status,409);
  assert.equal((await editar("nota",nota,"Nota corrigida","Nota original")).status,200);assert.equal(n.texto,"Nota corrigida");assert.equal(chamado,0);
  recusar=true;assert.equal((await enviar()).status,422);assert.equal(enviado.texto,"*Ana:* Original");assert.equal(enviado.edicao_token,null);
  recusar=false;assert.equal((await enviar()).status,200);assert.equal(enviado.texto,"*Ana:* Revisado");assert.ok(enviado.editada_em);assert.equal(chamado,2);
  assert.equal((await enviar()).status,409);assert.equal(chamado,2);
});

test("Modelos da Meta validam parâmetros, aprovação, origem da fila e repetição sem novo envio",async()=>{
  const modelos=load("lib/atendimento-modelos-meta.ts");
  const modelo=modelos.lerModeloMeta({id:"123",name:"visita_qa",language:"pt_BR",category:"UTILITY",status:"APPROVED",components:[{type:"HEADER",format:"TEXT",text:"Visita"},{type:"BODY",text:"Olá {{1}}. Visita {{2}}."},{type:"BUTTONS",buttons:[{type:"URL",url:"https://example.invalid/{{1}}"}]}]});
  assert.equal(modelo.campos.length,3);
  const dados=modelos.preencherModelo(modelo,["Pessoa","amanhã","abc"]);
  assert.equal(dados.componentes[1].sub_type,"url");assert.equal(dados.texto,"Visita\nOlá Pessoa. Visita amanhã.");
  assert.equal(modelos.preencherModelo({...modelo,status:"PENDING"},["A","B","C"]),null);
  const nomeado=modelos.lerModeloMeta({id:"124",name:"qa",language:"pt_BR",status:"APPROVED",parameter_format:"NAMED",components:[{type:"HEADER",format:"IMAGE"},{type:"BODY",text:"Olá {{nome}}"}]});
  const vars=modelos.preencherModelo(nomeado,["12345","Pessoa"]);assert.deepEqual(vars.componentes[0].parameters[0],{type:"image",image:{id:"12345"}});assert.equal(vars.componentes[1].parameters[0].parameter_name,"nome");
  assert.equal(modelos.preencherModelo(nomeado,["https://example.invalid/img","Pessoa"]),null);
  const c=id(),u=id(),pedido=id(),ts={atendimento_conversas:[{id:c,telefone:"551199990000",setor:"comercial"}],atendimento_catalogo_meta:[{conta:"123",modelos:[modelo]}],atendimento_envios_modelo:[],atendimento_bloqueados:[]};
  let vezes=0,visivel=true,status="PENDING",incerto=false;const db=mockDb(ts);
  db.rpc=async(_f,{p_pedido})=>{const r=ts.atendimento_envios_modelo.find(e=>e.id===p_pedido);r.situacao="confirmado";return {error:null}};
  class MetaErro extends Error {entregaIncerta=true;}
  const api=load("app/api/admin/atendimento/[id]/modelos-meta/route.ts",{"node:crypto":{createHash},"@/lib/atendimento":{atorAtendimento:async()=>({userId:u,ehArini:true}),papelAtendimento:async()=>"atendente",podeTriar:()=>false,podeVer:()=>visivel},
    "@/lib/atendimento-modelos-meta-servidor":{contaCatalogoMeta:()=>"123",verificarModeloMeta:async()=>({...modelo,status})},"@/lib/atendimento-modelos-meta":modelos,"@/lib/meta":{MetaErro,enviarModeloWhatsapp:async(_n,_v,_m,_i,comp)=>{vezes++;assert.equal(comp.length,2);if(incerto)throw new MetaErro();return "qa-confirmado"}},
    "@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/seguranca/origem":{conferirOrigem:()=>({ok:true})},"@/lib/seguranca/json-limitado":corpo,"@/lib/seguranca/limite":{limitar:async()=>({permitido:true})}});
  const ctx={params:Promise.resolve({id:c})};const enviar=(key)=>api.POST(new Request(site,{method:"POST",body:JSON.stringify({pedido:key,modelo:"123",valores:["Pessoa","amanhã","abc"]})}),ctx);
  visivel=false;assert.equal((await enviar(pedido)).status,403);visivel=true;
  assert.equal((await enviar(pedido)).status,409);assert.equal(vezes,0);
  status="APPROVED";assert.equal((await enviar(pedido)).status,200);assert.equal((await enviar(pedido)).status,200);assert.equal(vezes,1);
  const segundo=id();incerto=true;assert.equal((await enviar(segundo)).status,503);assert.equal((await enviar(segundo)).status,409);assert.equal(vezes,2);
});

test("Catálogo consulta as páginas na Graph configurada e preserva definições com variáveis", async()=>{
  const modelos=load("lib/atendimento-modelos-meta.ts");
  const original=globalThis.fetch, env=process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  process.env.WHATSAPP_BUSINESS_ACCOUNT_ID="123";
  const urls=[];
  try{
    globalThis.fetch=async u=>{
      const url=new URL(u);urls.push(url);
      const pag=url.searchParams.has("after");
      return Response.json({data:[{id:pag?"22":"11",name:"qa",status:pag?"PENDING":"APPROVED",language:"pt_BR",components:[{type:"BODY",text:"Olá"}]}],
        ...(pag?{}:{paging:{next:"https://fora.example/pagina",cursors:{after:"cursor-servidor"}}})});
    };
    const serv=load("lib/atendimento-modelos-meta-servidor.ts",{"server-only":{},"@/lib/meta":{GRAPH:"https://graph.example/v23.0",MetaErro:class extends Error{},provedorWhatsapp:()=>"meta"},"@/lib/atendimento-modelos-meta":modelos});
    const lista=await serv.catalogoModelosMeta("123");
    assert.deepEqual(lista.map(v=>v.status),["APPROVED","PENDING"]);
    assert.equal(urls[1].hostname,"graph.example");assert.equal(urls[1].searchParams.get("after"),"cursor-servidor");
  }finally{globalThis.fetch=original;if(env===undefined)delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;else process.env.WHATSAPP_BUSINESS_ACCOUNT_ID=env;}
});

test("Preferências, satisfação e passos validam tipos e a edição é sempre da própria conta",async()=>{
  const prefs=load("lib/atendimento-preferencias.ts");
  assert.equal(prefs.passoValido("canal"),true);assert.equal(prefs.passoValido("erro"),false);
  assert.equal(prefs.preferenciasValidas({acao:"avisos",som:"sim",desktop:false}),null);
  assert.equal(prefs.textoConvitePesquisa(" Minha pesquisa ",new URL("https://teste.example/avaliar#abc")),"Minha pesquisa\nhttps://teste.example/avaliar#abc");
  let ator={ehArini:true,userId:id(),somenteLeitura:false}, salvo=null;
  const api=load("app/api/admin/atendimento/perfil/route.ts",{"next/server":{NextResponse:Response},"@/lib/atendimento":{atorAtendimento:async()=>ator},
    "@/lib/atendimento-preferencias":prefs,"@/lib/seguranca/origem":{conferirOrigem:r=>({ok:r.headers.get("origin")===site})},"@/lib/seguranca/json-limitado":corpo,
    "@/lib/supabase/admin":{supabaseAdmin:()=>({from:()=>({upsert:async(d)=>{salvo=d;return {error:null};}})})}});
  const enviar=(b,origin=site)=>api.POST(new Request(site+"/perfil",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(b)}));
  const dados={acao:"avisos",user_id:id(),som:null,desktop:true};
  assert.equal((await enviar(dados,outro)).status,403);assert.equal(salvo,null);
  assert.equal((await enviar(dados)).status,200);assert.equal(salvo.user_id,ator.userId);assert.equal(salvo.desktop_alerta,true);
  ator.somenteLeitura=true;assert.equal((await enviar(dados)).status,403);
});

test("Marketing só serve a vitrine sem sessão e os códigos ficam em documento isolado",async()=>{
  const lib=load("lib/tags-marketing.ts"), tag={todas_paginas:true,paginas:[],excluir:[],codigo:'<script>window.qa=true;</script>',posicao:"body_fim"};
  const api=load("app/api/marketing/pixels/route.ts",{"@/lib/tags-marketing":lib,"@/lib/tags-marketing-servidor":{tagsMarketingAtivas:async()=>[tag]},"@/lib/compartilhar":{urlDoSite:()=>site}});
  const pegar=(p,headers={})=>api.GET(new Request(site+"/api/marketing/pixels?pagina="+encodeURIComponent(p),{headers}));
  for(const p of ["/conta","/entrar","/admin/atendimento","/crm2","/imovel/a/relatorio","/redefinir-senha","/planos/solicitacoes","/assinar","/avaliar-atendimento"])assert.equal((await pegar(p)).status,404,p);
  assert.equal((await pegar("/imoveis",{cookie:"sb-ficticio-auth-token.0=fixture"})).status,204);
  assert.equal((await pegar("/imoveis",{"sec-fetch-dest":"document"})).status,204);
  const ok=await pegar("/imovel/QA-12/tour",{"sec-fetch-dest":"iframe"});
  assert.equal(ok.status,200);assert.match(await ok.text(),/window.qa=true/);assert.match(ok.headers.get("Content-Security-Policy"),/sandbox allow-scripts;/);assert.doesNotMatch(ok.headers.get("Content-Security-Policy"),/allow-same-origin/);
  const root=readFileSync(new URL("../src/app/layout.tsx",import.meta.url),"utf8"), publico=readFileSync(new URL("../src/app/(public)/layout.tsx",import.meta.url),"utf8");
  assert.doesNotMatch(root,/TagsMarketing/);assert.match(publico,/<TagsMarketing/);
});

test("Fichas imobiliárias por origem respeitam as carteiras, papéis e perfis de consulta",async()=>{
  const original=id(),nativo=id(),eu=id(),outrem=id();
  const carteiras=load("lib/crm2/acesso-captacao.ts");
  const ts={crm_negocios_imoveis:[{origem_id:original,property_id:nativo}],properties:[{id:nativo,created_by:outrem,captador_user_id:outrem}],crm_antigo_registros:[],crm_pareceres_imovel:[]},db=mockDb(ts);
  const agir=load("lib/imovel/origem-negocios.ts",{"server-only":{},"next/navigation":{notFound(){throw Error("404")},redirect(url){throw Error(url)}},"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/crm2/acesso-captacao":carteiras});
  const ir=(setores,secao="captacao")=>agir.redirecionarImovelAntigo(original,{id:eu,setores},secao);
  await assert.rejects(ir(["captacao"]),/404/);ts.properties[0].captador_user_id=eu;await assert.rejects(ir(["captacao"]),new RegExp(nativo));
  await assert.rejects(ir(["juridico"],"juridico"),new RegExp("/admin/juridico/imoveis/"+nativo));await assert.rejects(ir(["administrativo"]),new RegExp(nativo));
  let ator={userId:eu,setores:["administrativo"]},aud=0;
  const api=load("app/api/admin/imoveis/[id]/controle/route.ts",{"@/lib/authz":{ator:async()=>ator,temSetor:(a,...s)=>s.some(x=>a.setores.includes(x))},"@/lib/audit":{logAudit:async()=>{aud++;}},"@/lib/imovel/partes":load("lib/imovel/partes.ts"),"@/lib/registros":{PAPEIS_IMOVEL:[]},"@/lib/supabase/admin":{supabaseAdmin:()=>db}});
  const parecer=()=>api.POST(new Request(site+"/parecer",{method:"POST",body:JSON.stringify({acao:"parecer",status:"aprovado",matricula_atualizada:true,tem_onus:false,apto_juridicamente:true,observacoes:"Fixture"})}),{params:Promise.resolve({id:nativo})});
  assert.equal((await parecer()).status,403);ator.setores=["recepcao"];assert.equal((await parecer()).status,403);
  ator.setores=["juridico"];assert.equal((await parecer()).status,200);ator.somenteLeitura=true;assert.equal((await parecer()).status,403);assert.equal(aud,1);
});

test("Cinco paletas da caixa respeitam a escolha pessoal, o padrão da Diretoria e os perfis antigos",()=>{
  const pal=load("lib/atendimento-paleta.ts"),prefs=load("lib/preferencias.ts",{"./atendimento-paleta":pal});
  assert.deepEqual(Object.keys(pal.PALETAS_ATENDIMENTO),["whatsapp","verde_arini","grafite","azul","dourado"]);
  assert.equal(pal.paletaEfetiva("auto","azul"),"azul");assert.equal(pal.paletaEfetiva("grafite","azul"),"grafite");assert.equal(pal.paletaEfetiva(null,"cor inválida"),"verde_arini");
  assert.equal(prefs.normalizar({tema:"claro"}).atendimento_cor,"auto");assert.deepEqual(prefs.parcialValido({atendimento_cor:"azul",site:1}),{atendimento_cor:"azul"});
  assert.deepEqual(prefs.parcialValido({atendimento_cor:"cor inválida"}),{});
});

test("Telas nativas de proprietários, clientes e corretores limitam acesso, edição e anexos por função",async()=>{
  const pessoa=id(), tabelas={crm_clientes_equipe:[{id:pessoa,nome:"Cliente QA"}],crm_proprietarios_equipe:[{id:pessoa,nome:"Titular QA"}],
    crm_imovel_partes:[],crm_documentos_clientes:[],crm_corretores_equipe:[{id:pessoa,nome:"Corretor QA"}]};
  const db=mockDb(tabelas);let setor="administrativo",leitura=false;
  const base={"react/jsx-runtime":jsx,"next/link":{default:"a"},"next/navigation":{notFound(){throw Error("404")},redirect(){throw Error("redirect")}},
    "@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/setores-servidor":{exigirSetor:async(...s)=>{if(!s.includes(setor))throw Error("403");return {setores:[setor],equipe_acesso:leitura?"leitura":"operador"};}}};
  const cadastro=load("app/admin/pessoas/[tipo]/[id]/page.tsx",{...base,"@/lib/imovel/origem-negocios":{procurarPessoaImobiliaria:async()=>null},"@/lib/registros":{PAPEIS_IMOVEL:[]},
    "@/components/crm/EnviarDocumentoCliente":{default:()=>"CAMPO UPLOAD QA",SituacaoDocumento:()=>null}}).default;
  const corretor=load("app/admin/corretores/[id]/page.tsx",base).default;
  const ficha=async(tipo)=>renderToStaticMarkup(await cadastro({params:Promise.resolve({tipo,id:pessoa})}));
  assert.match(await ficha("proprietario"),/Titular QA/);assert.match(await ficha("cliente"),/CAMPO UPLOAD QA/);
  assert.match(renderToStaticMarkup(await corretor({params:{id:pessoa}})),/Corretor QA/);
  setor="juridico";leitura=true;assert.doesNotMatch(await ficha("cliente"),/CAMPO UPLOAD QA/);assert.match(await ficha("cliente"),/Documentos do cliente/);
  await assert.rejects(corretor({params:{id:pessoa}}),/403/);setor="recepcao";await assert.rejects(ficha("cliente"),/403/);
  setor="comercial";assert.match(await ficha("proprietario"),/Titular QA/);await assert.rejects(ficha("cliente"),/403/);
});

test("Ação da paleta geral exige Diretoria, valida o catálogo e grava apenas a configuração da equipe",async()=>{
  const pal=load("lib/atendimento-paleta.ts"),idUsuario=id(),campos=new FormData();campos.set("cor","azul");
  let setores=["atendimento"],leitura=false,atual=null;
  const fonte=readFileSync(new URL("../src/app/admin/atendimento/perfil/page.tsx",import.meta.url),"utf8")+"\nexport { salvarPaletaConta };";
  const compilado=ts.transpileModule(fonte,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const deps={"@/lib/atendimento-conta":load("lib/atendimento-conta.ts"),"react/jsx-runtime":jsx,"./Paleta":{},"@/lib/authz":{temSetor:(a,s)=>a.setores.includes(s)},"@/lib/atendimento-paleta":pal,
    "next/link":{},"next/navigation":{redirect:v=>{throw Error(v)}},"next/cache":{revalidatePath(){}},
    "@/components/ui/Pagina":{},"@/components/atendimento/MeuPerfilAtendimento":{},"@/lib/atendimento-acesso":{acessoAtendimento:async()=>({a:{setores,somenteLeitura:leitura,userId:idUsuario},diretoria:true})},
    "@/lib/supabase/admin":{supabaseAdmin:()=>({from:t=>{assert.equal(t,"settings");return {upsert:async d=>{atual=d;return {error:null}}};}})},"@/lib/audit":{logAudit:async()=>{}},"./Preferencias":{}};
  const out={};compileFunction(compilado,["exports","require"])(out,k=>deps[k]);
  await assert.rejects(out.salvarPaletaConta(campos),/perfil/);assert.equal(atual,null);
  setores=["diretoria"];leitura=true;await assert.rejects(out.salvarPaletaConta(campos),/perfil/);assert.equal(atual,null);
  leitura=false;campos.set("cor","invalida");await assert.rejects(out.salvarPaletaConta(campos),/perfil/);assert.equal(atual,null);
  campos.set("cor","azul");await assert.rejects(out.salvarPaletaConta(campos),/salvo=paleta/);assert.deepEqual(atual,{chave:"atendimento_paleta_padrao",valor:"azul"});
});

test("Apps da conversa exigem origem externa exata, habilitação e acesso à fila; conta valida idioma e fuso do legado",async()=>{
  const lib=load("lib/atendimento-conta.ts"), ex="https://app.example",rota=ex+"/painel";
  assert.equal(lib.contaValida("pt-BR","America/Manaus"),true);assert.equal(lib.contaValida("es","Outro"),false);
  for(const [url,origem] of [[rota,"https://outro.example"],["http://app.example/a","http://app.example"],[site+"/perfil",site],[ex+"/?token=abc",ex],["https://localhost/p","https://localhost"],["https://teste.local/a","https://teste.local"],["https://user:senha@app.example/",ex]])assert.equal(lib.destinoAppPainel(url,origem,site),null,url);
  const conv=id(), app=id();let permitida=false;
  const tab={atendimento_conversas:[{id:conv}],atendimento_apps_painel:[{id:app,ativo:true,origem:ex,endereco:rota}]}, db=mockDb(tab);
  const api=load("app/api/admin/atendimento/[id]/apps/[app]/route.ts",{"@/lib/atendimento":{atorAtendimento:async()=>({ehArini:true}),papelAtendimento:async()=>"recepcao",podeVer:()=>permitida},"@/lib/atendimento-conta":lib,"@/lib/supabase/admin":{supabaseAdmin:()=>db},"@/lib/compartilhar":{urlDoSite:()=>site}});
  const ler=()=>api.GET(new Request(site),{params:{id:conv,app}});
  assert.equal((await ler()).status,403);permitida=true;const res=await ler();
  assert.equal(res.status,200);const html=await res.text();assert.ok(html.includes(rota));assert.ok(!html.includes(conv));assert.match(html,/sandbox="allow-scripts"/);assert.ok(!html.includes("allow-same-origin"));
  assert.match(res.headers.get("Content-Security-Policy"),/frame-src https:\/\/app\.example;/);
  tab.atendimento_apps_painel[0].ativo=false;assert.equal((await ler()).status,404);
});
