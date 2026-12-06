export const JANELA_EDICAO=14*60_000+30_000;
type Texto={direcao:string;tipo:string;status:string|null;enviado_por:string|null;created_at:string;texto:string|null};
export function permiteEditarSaida(m:Texto,eu:string,administrador:boolean,agora:number) {
  const idade=agora-Date.parse(m.created_at);
  return m.direcao==="saida"&&m.tipo==="text"&&!!m.enviado_por&&(m.enviado_por===eu||administrador)&&!!m.texto&&
    m.status!=="apagada"&&m.status!=="failed"&&Number.isFinite(idade)&&idade>=0&&idade<=JANELA_EDICAO;
}
export const marcaSaida=(texto:string)=>texto.match(/^\*[^*:\r\n]{1,100}:\* /)?.[0]??"";
