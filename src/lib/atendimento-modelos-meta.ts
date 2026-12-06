export type CampoModelo = { componente: "header"|"body"|"button"; chave: string; indice?:number; nomeado:boolean; formato?:"image"|"video"|"document" };
export type ModeloAtendimento = { id:string;nome:string;idioma:string;status:string;categoria:string;corpo:string;cabecalho:string;rodape:string;campos:CampoModelo[];limite:string|null };
type ParteMeta = {type?:string;format?:string;text?:string;buttons?:{type?:string;url?:string;text?:string}[]};

export function lerModeloMeta(m:{id?:string;name?:string;language?:string;status?:string;category?:string;components?:ParteMeta[];parameter_format?:string}):ModeloAtendimento|null {
  if(!m?.id||!/^\d{1,32}$/.test(m.id)||!m.name||!m.language||!m.status||!Array.isArray(m.components))return null;
  const r:ModeloAtendimento={id:m.id,nome:m.name,idioma:m.language,status:m.status,categoria:m.category??"",cabecalho:"",corpo:"",rodape:"",campos:[],limite:null};
  function variaveis(parte:"header"|"body"|"button",text:string,indice?:number){
    const vars=[...new Set([...text.matchAll(/\{\{([^{}]+)\}\}/g)].map(v=>v[1]))];
    if(vars.length===0)return;
    const nomeado=m.parameter_format==="NAMED" && parte!=="button";
    if(vars.some(v=>nomeado?!/^[a-z][a-z0-9_]{0,39}$/.test(v):!/^\d{1,2}$/.test(v))){r.limite="Formato das variáveis não reconhecido.";return;}
    if(!nomeado)vars.sort((a,b)=>Number(a)-Number(b));
    if(!nomeado && vars.some((v,i)=>Number(v)!==i+1)){r.limite="Sequência de variáveis não reconhecida.";return;}
    vars.forEach(chave=>r.campos.push({componente:parte,chave,indice,nomeado}));
  }
  for(const p of m.components){
    const text=p.text??"";
    if(p.type==="BODY"){r.corpo=text;variaveis("body",text);}
    else if(p.type==="HEADER"){
      if(!p.format||p.format==="TEXT"){r.cabecalho=text;variaveis("header",text);}
      else if(["IMAGE","VIDEO","DOCUMENT"].includes(p.format))r.campos.push({componente:"header",chave:"media",nomeado:false,formato:p.format.toLowerCase() as CampoModelo["formato"]});
      else r.limite="O cabeçalho exige um recurso específico da Meta.";
    } else if(p.type==="FOOTER")r.rodape=text;
    else if(p.type==="BUTTONS"){
      for(const [i,botao] of (p.buttons??[]).entries()){
        if(botao.type==="URL")variaveis("button",botao.url??"",i);
        else if(!["QUICK_REPLY","PHONE_NUMBER"].includes(botao.type??""))r.limite="O botão exige um recurso específico da Meta.";
      }
    } else r.limite="O modelo exige um componente específico da Meta.";
  }
  if(!r.corpo||r.campos.length>30)r.limite="O formato não oferece corpo de texto compatível.";
  return r;
}
export function preencherModelo(m:ModeloAtendimento,valores:unknown) {
  if(m.status!=="APPROVED"||m.limite||!Array.isArray(valores)||valores.length!==m.campos.length||valores.some(v=>typeof v!=="string"||!v.trim()||v.length>500))return null;
  const componentes:{type:string;sub_type?:string;index?:string;parameters:Record<string,unknown>[]}[]=[];
  const partes={header:m.cabecalho,body:m.corpo};
  const campos=m.campos.map((c,i)=>({...c,valor:(valores[i] as string).trim()}));
  for(const c of campos){
    if(c.formato&&!/^\d{1,32}$/.test(c.valor))return null;
    const indice=c.indice===undefined?undefined:String(c.indice);
    let comp=componentes.find(x=>x.type===c.componente&&x.index===indice);
    if(!comp){comp={type:c.componente,...(indice!==undefined?{sub_type:"url",index:indice}:{}),parameters:[]};componentes.push(comp);}
    comp.parameters.push(c.formato?{type:c.formato,[c.formato]:{id:c.valor}}:{type:"text",text:c.valor,...(c.nomeado?{parameter_name:c.chave}:{})});
  }
  function render(tipo:"body"|"header"){return partes[tipo].replace(/\{\{([^{}]+)\}\}/g,(_,k:string)=>campos.find(c=>c.componente===tipo&&c.chave===k)?.valor??"");}
  return {componentes,texto:[render("header"),render("body"),m.rodape].filter(Boolean).join("\n")};
}
