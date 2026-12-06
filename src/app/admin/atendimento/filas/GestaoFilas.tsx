"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CAMPO_COMPACTO } from "@/components/admin/estilos";

type Horario = {dia_semana:number;aberto:boolean;abre:string;fecha:string};
type Registro = { id?:string;nome:string;descricao?:string;tipo?:string;ativo?:boolean;canal?:string;
  politica_id?:string;fuso?:string;horarios?:Horario[];membros?:string[];primeira_resposta_min?:number;
  proxima_resposta_min?:number;resolucao_min?:number;apenas_horario_comercial?:boolean;chave?:string;aplica_a?:string;opcoes?:string[] };
type Acao="fila"|"sla"|"atributo";
const dias=["Domingo","Segunda","Terça","Quarta","Quinta","Sexta","Sábado"];
const cls=CAMPO_COMPACTO+" mt-1 block w-full";
const prazos=[["primeira_resposta_min","Primeira resposta"],["proxima_resposta_min","Próxima resposta"],["resolucao_min","Resolução"]] as const;

export default function GestaoFilas({filas,politicas,atributos,pessoas,leitura}:{
  filas:Registro[];politicas:Registro[];atributos:Registro[];pessoas:{user_id:string;nome:string|null}[];leitura:boolean
}) {
  const router=useRouter();
  const [edicao,setEdicao]=useState<{acao:Acao;r:Registro}|null>(null);
  const [erro,setErro]=useState("");const [ocupado,setOcupado]=useState(false);
  const r=edicao?.r;
  function abrir(acao:Acao,r:Registro) {setEdicao({acao,r});setErro("");}
  async function salvar(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();if(!edicao)return;
    const f=new FormData(e.currentTarget);
    const b:Record<string,unknown>={acao:edicao.acao,id:r?.id,nome:f.get("nome"),descricao:f.get("descricao")};
    if(edicao.acao==="fila")Object.assign(b,{tipo:r?.tipo,ativo:f.has("ativo"),membros:f.getAll("membros"),canal:f.get("canal"),
      politica_id:f.get("politica_id"),fuso:f.get("fuso")||"America/Sao_Paulo",horarios:r?.tipo==="caixa" && f.has("expediente")?
        dias.map((_,i)=>({dia_semana:i,aberto:f.has("aberto"+i),abre:f.get("abre"+i)||"08:00",fecha:f.get("fecha"+i)||"18:00"})):[]});
    if(edicao.acao==="sla"){for(const [k] of prazos)b[k]=f.get(k);b.apenas_horario_comercial=f.has("expediente");}
    if(edicao.acao==="atributo")Object.assign(b,{chave:r?.id?r.chave:f.get("chave"),tipo:r?.id?r.tipo:f.get("tipo"),
      aplica_a:r?.id?r.aplica_a:f.get("aplica_a"),opcoes:String(f.get("opcoes")||"").split("\n").map(v=>v.trim()).filter(Boolean)});
    setOcupado(true);setErro("");
    try{const resp=await fetch("/api/admin/atendimento/filas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)});
      if(!resp.ok)throw new Error((await resp.json()).error);setEdicao(null);router.refresh();
    }catch(e){setErro(e instanceof Error?e.message:"Falha ao salvar.");}finally{setOcupado(false);}
  }
  const listas:[string,Acao,Registro[],Registro][]=[
    ["Equipes","fila",filas.filter(x=>x.tipo==="equipe"),{nome:"",tipo:"equipe"}],
    ["Caixas de entrada","fila",filas.filter(x=>x.tipo==="caixa"),{nome:"",tipo:"caixa"}],
    ["Políticas de SLA","sla",politicas,{nome:""}],["Atributos","atributo",atributos,{nome:""}],
  ];
  return <div className="space-y-5">
    {listas.map(([titulo,acao,itens,novo])=><section key={titulo} className="cartao p-4"><div className="flex items-center justify-between"><h2 className="font-semibold">{titulo}</h2>
      {!leitura && <button className="btn-contorno px-3 py-1" onClick={()=>abrir(acao,novo)}>Adicionar</button>}</div>
      <ul className="mt-2 divide-y divide-linha">{itens.map(x=><li key={x.id} className="py-1">
        <button className="text-verde underline" onClick={()=>abrir(acao,x)}>{x.nome}</button>{x.ativo===false?" · desativada":""}{x.membros?` · ${x.membros.length} membro(s)`:""}
      </li>)}</ul></section>)}
    {edicao && r && <form key={edicao.acao+":"+(r.id??r.tipo??"novo")} onSubmit={salvar} className="cartao space-y-3 p-4">
      <fieldset disabled={leitura||ocupado} className="grid gap-3 sm:grid-cols-2">
        <label>Nome<input name="nome" required maxLength={150} defaultValue={r.nome} className={cls}/></label>
        <label>Descrição<input name="descricao" maxLength={2000} defaultValue={r.descricao||""} className={cls}/></label>
        {edicao.acao==="fila" && <>
          <label><input type="checkbox" name="ativo" defaultChecked={r.ativo!==false}/> Ativa</label>
          <label>Membros<select multiple name="membros" defaultValue={r.membros||[]} className={cls}>{pessoas.map(p=><option key={p.user_id} value={p.user_id}>{p.nome||"Pessoa da equipe"}</option>)}</select></label>
          {r.tipo==="caixa" && <>
            <label>Canal<select name="canal" defaultValue={r.canal||"whatsapp"} className={cls}>{["whatsapp","instagram","facebook","messenger","telegram","email","sms","site","api"].map(c=><option key={c}>{c}</option>)}</select></label>
            <label>Política de prazo<select name="politica_id" defaultValue={r.politica_id||""} className={cls}><option value="">Sem política</option>{politicas.map(s=><option key={s.id} value={s.id}>{s.nome}</option>)}</select></label>
            <label>Fuso horário<input name="fuso" defaultValue={r.fuso||"America/Sao_Paulo"} className={cls}/></label>
            <label><input name="expediente" type="checkbox" defaultChecked={!!r.horarios?.length}/> Usar o expediente abaixo</label>
            <div className="space-y-2 sm:col-span-2">{dias.map((dia,i)=>{const h=r.horarios?.find(x=>x.dia_semana===i);
              return <div key={dia} className="flex flex-wrap gap-2"><label className="min-w-24"><input type="checkbox" name={"aberto"+i} defaultChecked={h?.aberto??(i>0&&i<6)}/> {dia}</label>
                <input type="time" aria-label={"Abertura "+dia} name={"abre"+i} defaultValue={(h?.abre||"08:00").slice(0,5)}/>
                <input type="time" aria-label={"Fechamento "+dia} name={"fecha"+i} defaultValue={(h?.fecha||"18:00").slice(0,5)}/></div>;
            })}</div>
          </>}
        </>}
        {edicao.acao==="sla" && <>{prazos.map(([k,n])=><label key={k}>{n} (minutos)<input className={cls} type="number" name={k} min={1} max={525600} defaultValue={r[k]??""}/></label>)}
          <label><input type="checkbox" name="expediente" defaultChecked={r.apenas_horario_comercial!==false}/> Contar somente no expediente</label></>}
        {edicao.acao==="atributo" && <>
          <label>Chave<input className={cls} name="chave" pattern="[a-zA-Z][a-zA-Z0-9_\-]{0,59}" required disabled={!!r.id} defaultValue={r.chave||""}/></label>
          <label>Aplicação<select className={cls} name="aplica_a" disabled={!!r.id} defaultValue={r.aplica_a||"conversa"}><option>conversa</option><option>contato</option></select></label>
          <label>Tipo<select className={cls} name="tipo" disabled={!!r.id} defaultValue={r.tipo||"texto"}>{["texto","numero","link","data","lista","booleano"].map(t=><option key={t}>{t}</option>)}</select></label>
          <label>Opções da lista (uma por linha)<textarea name="opcoes" defaultValue={r.opcoes?.join("\n")||""} className={cls}/></label>
        </>}
      </fieldset>
      {erro&&<p role="alert" className="text-critico">{erro}</p>}
      <div className="flex gap-2">{!leitura&&<button disabled={ocupado} className="btn-verde px-4 py-2">Salvar</button>}
        <button type="button" className="btn-contorno px-4 py-2" onClick={()=>setEdicao(null)}>Fechar</button></div>
    </form>}
  </div>;
}
