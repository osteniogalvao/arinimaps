"use client";
import { useState,type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CAMPOS_REGRA,CAMPOS_SEGMENTO,OPERADORES,EVENTOS,ACOES,type Acao,type Condicao,type Empresa,type Segmento,type Regra,type Opcao } from "@/lib/atendimento-relacionamento";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

const cls=CAMPO_COMPACTO+" mt-1 w-full",botao="btn-contorno px-3 py-2 text-sm";
const iniciais={campo:"status",operador:"igual",valor:"aberta"};
type Fila=Opcao&{tipo:string;pesquisa_satisfacao:boolean;mensagem_satisfacao?:string|null};
type Resultado={id:string;nome:string|null;codigo:string;status:string;total:number};
type Props={segmentos:Segmento[];regras:Regra[];empresas:Empresa[];filas:Fila[];pessoas:Opcao[];eu:string;gestao:boolean;edita:boolean;dias:number;
  saidas:{id:string;estado:string;criada_em:string}[];csat:{agente:string|null;enviadas:number;respostas:number;media:number|null;notas:number[]}[];execucoes:{id:string;regra_id:string;resultado:string;created_at:string}[]};
const rotulos=(x:Record<string,string>)=>Object.entries(x).map(([v,n])=><option key={v} value={v}>{n}</option>);
const enumOp=(x:string[])=>x.map(v=>({id:v,nome:v}));
export default function Relacionamento(p:Props){
  const router=useRouter();
  const [tela,setTela]=useState("segmento"),[id,setId]=useState(""),[nome,setNome]=useState(""),[tipo,setTipo]=useState("conversa"),[pessoal,setPessoal]=useState(true);
  const [evento,setEvento]=useState("mensagem_criada"),[cs,setCs]=useState<Condicao[]>([]),[as,setAs]=useState<Acao[]>([]);
  const [lista,setLista]=useState<Resultado[]|null>(null),[pagina,setPagina]=useState(1),[msg,setMsg]=useState(""),[enviando,setEnviando]=useState(false);
  const [empresa,setEmpresa]=useState<Partial<Empresa>>({});
  const sg=p.segmentos.find(s=>s.id===id);
  const edita=p.edita && (!sg||sg.autor===p.eu||(!sg.pessoal&&p.gestao));
  const op:Record<string,Opcao[]>={
    responsavel:p.pessoas,fila_caixa_id:p.filas.filter(x=>x.tipo==="caixa"),fila_equipe_id:p.filas.filter(x=>x.tipo==="equipe"),empresa_contato_id:p.empresas,
    prioridade:enumOp(["baixa","normal","alta","urgente"]),status:enumOp(["aberta","pendente","resolvida"]),bloqueado:[{id:"true",nome:"Sim"},{id:"false",nome:"Não"}],
    interna:[{id:"true",nome:"Sim"},{id:"false",nome:"Não"}],horario_comercial:[{id:"true",nome:"Dentro"},{id:"false",nome:"Fora"}],
    direcao:enumOp(["entrada","saida"]),canal:enumOp(["whatsapp","instagram","messenger","telegram","site","email","sms","api"]),
  };
  function valor(campo:string,v:string,alterar:(s:string)=>void){
    return op[campo]?<select aria-label="Valor" className={cls} value={v} onChange={e=>alterar(e.target.value)} required><option value="">Escolher</option>{op[campo].map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}</select>
      :<input aria-label="Valor" className={cls} value={v} maxLength={campo==="nota"?2000:300} onChange={e=>alterar(e.target.value)} required/>;
  }
  function abrir(t:string,registro?:Segmento|Regra){
    setTela(t);setId(registro?.id||"");setNome(registro?.nome||"");setCs(registro?.condicoes||[]);setLista(null);setMsg("");
    setEvento(registro&&"evento"in registro?registro.evento:"mensagem_criada");setAs(registro&&"acoes"in registro?registro.acoes:[]);
    setPessoal(registro&&"pessoal"in registro?registro.pessoal:true);setTipo(registro&&"tipo"in registro?registro.tipo:"conversa");
    if(t==="empresa")setEmpresa({});
  }
  async function executar(dados:Record<string,unknown>,n?:number){
    setEnviando(true);setMsg("");
    try{
      const r=await fetch("/api/admin/atendimento/relacionamento",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(dados)});
      const j=await r.json();if(!r.ok)throw Error(j.error||"Operação indisponível.");
      if(n){setLista(j.itens);setPagina(n);}else{setMsg("Alteração salva.");router.refresh();}
    }catch(e){setMsg(e instanceof Error?e.message:"Falha ao salvar.");}
    finally{setEnviando(false);}
  }
  function salvar(e:FormEvent){e.preventDefault();void executar(tela==="regra"?{id:id||null,acao:tela,nome,evento,condicoes:cs,acoes:as}:{id:id||null,acao:tela,nome,tipo,pessoal,condicoes:cs});}
  const previa=(n=1)=>void executar({acao:"previa",condicoes:cs,pagina:n},n);
  return <div className="space-y-4">
    <nav className="flex flex-wrap gap-2">{[["segmento","Segmentos"],...(p.gestao?[["regra","Automações"],["empresa","Empresas"],["pesquisa","Satisfação"]]:[])].map(([k,n])=><button key={k} type="button" className={botao} aria-pressed={tela===k} onClick={()=>abrir(k)}>{n}</button>)}</nav>
    {msg&&<p role="status">{msg}</p>}
    {(tela==="segmento"||tela==="regra")&&<div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
      <section className="cartao space-y-2 p-4"><h2 className="font-semibold">{tela==="regra"?"Regras da Caixa":"Filtros salvos"}</h2>
        {(tela==="regra"?p.regras:p.segmentos).map(r=><button type="button" key={r.id} className="block text-left text-verde underline" onClick={()=>abrir(tela,r)}>{r.nome}{"ativo"in r?(r.ativo?" · ativa":" · desligada"):(r.pessoal?" · pessoal":" · equipe")}</button>)}
        {p.edita&&<button className={botao} type="button" onClick={()=>abrir(tela)}>{tela==="regra"?"Nova regra":"Novo segmento"}</button>}</section>
      <form className="cartao space-y-4 p-4" onSubmit={salvar}><label className="block">Nome<input className={cls} value={nome} onChange={e=>setNome(e.target.value)} maxLength={150} required/></label>
        {tela==="regra"?<label>Evento<select className={cls} value={evento} onChange={e=>setEvento(e.target.value)}>{rotulos(EVENTOS)}</select></label>:<div className="flex gap-4"><label>Pesquisar<select className={cls} value={tipo} onChange={e=>setTipo(e.target.value)}><option value="conversa">Conversas</option><option value="contato">Contatos</option></select></label>{p.gestao&&<label><input type="checkbox" checked={pessoal} onChange={e=>setPessoal(e.target.checked)}/> Pessoal</label>}</div>}
        <fieldset><legend className="font-semibold">Condições que devem coincidir</legend>{cs.map((c,i)=>{
          const mudar=(patch:Partial<Condicao>)=>{setCs(cs.map((o,j)=>j===i?{...o,...patch}:o));setLista(null);};
          return <div key={i} className="my-2 grid gap-2 md:grid-cols-4"><select aria-label="Campo" className={cls} value={c.campo} onChange={e=>mudar({campo:e.target.value,valor:""})}>{rotulos(tela==="regra"?CAMPOS_REGRA:CAMPOS_SEGMENTO)}</select>
            <select aria-label="Operador" className={cls} value={c.operador} onChange={e=>mudar({operador:e.target.value})}>{rotulos(OPERADORES)}</select>
            {!["existe","nao_existe"].includes(c.operador)&&valor(c.campo,c.valor,v=>mudar({valor:v}))}<button type="button" className={botao} onClick={()=>{setCs(cs.filter((_,j)=>i!==j));setLista(null);}}>Retirar</button></div>;
        })}{cs.length<12&&<button type="button" className={botao} onClick={()=>{setCs([...cs,{...iniciais}]);setLista(null);}}>Adicionar condição</button>}</fieldset>
        {tela==="regra"&&<fieldset><legend className="font-semibold">Ações em ordem</legend>{as.map((a,i)=>{const mudar=(n:Acao)=>setAs(as.map((o,j)=>j===i?n:o));return <div key={i} className="my-2 grid gap-2 md:grid-cols-3">
          <select aria-label="Ação" className={cls} value={a.tipo} onChange={e=>mudar({tipo:e.target.value,valor:""})}>{rotulos(ACOES)}</select>{valor(a.tipo==="equipe"?"fila_equipe_id":a.tipo,a.valor,v=>mudar({...a,valor:v}))}
          <button type="button" className={botao} onClick={()=>setAs(as.filter((_,j)=>j!==i))}>Retirar</button></div>;})}{as.length<10&&<button type="button" className={botao} onClick={()=>setAs([...as,{tipo:"prioridade",valor:"normal"}])}>Adicionar ação</button>}</fieldset>}
        <div className="flex flex-wrap gap-2">{edita&&<button className={botao} disabled={enviando}>{tela==="regra"?"Salvar desligada":"Salvar filtro"}</button>}
          {tela==="regra"&&id&&p.edita&&<button type="button" className={botao} disabled={enviando} onClick={()=>void executar({acao:"ativar_regra",id,ativo:!p.regras.find(r=>r.id===id)?.ativo})}>{p.regras.find(r=>r.id===id)?.ativo?"Desativar":"Ativar regra salva"}</button>}
          {tela==="segmento"&&<button type="button" className={botao} disabled={enviando} onClick={()=>previa()}>{tipo==="contato"?"Consultar contatos":"Consultar conversas"}</button>}
          {tela==="segmento"&&id&&edita&&<button type="button" className={botao} disabled={enviando} onClick={()=>{if(window.confirm("Excluir este segmento?"))void executar({acao:"excluir_segmento",id}).then(()=>abrir(tela));}}>Excluir</button>}</div>
        {lista&&<section><p>{lista[0]?.total??0} resultado(s)</p>{lista.map(r=><Link className="block text-verde underline" key={r.id} href={"/admin/atendimento?conversa="+r.id}>{r.nome||r.codigo} · {r.codigo} · {r.status}</Link>)}
          {pagina>1&&<button type="button" className={botao} onClick={()=>previa(pagina-1)}>Anterior</button>}{pagina*50<(lista[0]?.total??0)&&<button type="button" className={botao} onClick={()=>previa(pagina+1)}>Próxima</button>}</section>}
      </form></div>}
    {tela==="regra"&&<section className="cartao p-4"><h2 className="font-semibold">Últimas execuções</h2>{p.execucoes.length?p.execucoes.map(e=><p key={e.id}>{new Date(e.created_at).toLocaleString("pt-BR")} · {p.regras.find(r=>r.id===e.regra_id)?.nome||"Regra removida"} · {e.resultado}</p>):<p>Nenhuma execução registrada.</p>}{!!p.saidas.length&&<><h3 className="mt-3 font-semibold">Mensagens de regras</h3>{p.saidas.map(s=><p key={s.id}>{new Date(s.criada_em).toLocaleString("pt-BR")} · {s.estado==="conferir"?"Entrega incerta, conferir com o provedor":s.estado}</p>)}</>}</section>}
    {tela==="empresa"&&<section className="cartao space-y-3 p-4"><h2 className="font-semibold">Empresas dos contatos</h2>
      <select aria-label="Selecionar empresa" className={cls} value={empresa.id||""} onChange={e=>setEmpresa(p.empresas.find(x=>x.id===e.target.value)||{})}><option value="">Nova empresa</option>{p.empresas.map(x=><option key={x.id} value={x.id}>{x.nome}</option>)}</select>
      <form key={empresa.id||"nova"} className="grid gap-2 md:grid-cols-2" onSubmit={e=>{e.preventDefault();void executar({acao:"empresa",id:empresa.id,...Object.fromEntries(new FormData(e.currentTarget))});}}>
        {Object.entries({nome:"Nome",dominio:"Domínio",email:"E-mail",telefone:"Telefone",cidade:"Cidade",uf:"UF",setor:"Setor",observacoes:"Observações"}).map(([k,n])=><label key={k}>{n}<input className={cls} type={k==="email"?"email":"text"} name={k} required={k==="nome"} defaultValue={empresa[k as keyof Empresa]||""}/></label>)}
        {p.edita&&<button className={botao} disabled={enviando}>Salvar empresa</button>}</form></section>}
    {tela==="pesquisa"&&<section className="cartao space-y-3 p-4"><h2 className="font-semibold">Pesquisa ao resolver um atendimento</h2>{p.filas.filter(f=>f.tipo==="caixa").map(f=><form key={f.id} className="space-y-2 border-b border-linha pb-3" onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);void executar({acao:"pesquisa",id:f.id,ativo:d.has("ativo"),mensagem:d.get("mensagem")});}}>
      <label className="block"><input type="checkbox" name="ativo" defaultChecked={f.pesquisa_satisfacao} disabled={!p.edita}/> Enviar pesquisa em {f.nome}</label>
      <label className="block">Mensagem do convite<textarea className={cls} name="mensagem" maxLength={450} disabled={!p.edita} defaultValue={f.mensagem_satisfacao||""} placeholder="Como você avalia nosso atendimento? Dê uma nota de 1 a 5."/></label>
      <small>O link individual da avaliação é acrescentado ao final.</small>{p.edita&&<button className={botao} disabled={enviando}>Salvar convite</button>}</form>)}
      <h3 className="font-semibold">Avaliações</h3><div className="flex gap-2">{[7,30,90].map(d=><Link key={d} className={botao} href={"?dias="+d}>{d} dias</Link>)}</div>
      {p.csat.length?p.csat.map(x=><p key={x.agente||"geral"}>{p.pessoas.find(v=>v.id===x.agente)?.nome||"Sem agente"} · {x.enviadas} enviadas · {x.respostas} avaliadas · média {x.media??"—"} · notas de 1 a 5 estrelas {x.notas.join(" / ")}</p>):<p>Nenhuma avaliação neste período.</p>}
    </section>}
  </div>;
}
