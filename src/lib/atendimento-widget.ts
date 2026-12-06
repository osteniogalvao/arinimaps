export const TOKEN_WIDGET=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const TOKEN_VISITA=/^[0-9a-f]{64}$/;

export function origemWidget(valor:unknown) {
  if(typeof valor!=="string"||valor.length>250)return null;
  try {
    const u=new URL(valor);
    if(u.protocol!=="https:"||u.username||u.password||u.hash||u.search||u.pathname!=="/"||u.hostname.includes("*"))return null;
    return u.origin;
  } catch {return null;}
}

export function validarWidget(d:Record<string,unknown>) {
  const titulo=typeof d.titulo==="string"?d.titulo.trim():"";
  const saudacao=typeof d.saudacao==="string"?d.saudacao.trim():"";
  const origens=Array.isArray(d.origens)?d.origens.map(origemWidget):[];
  if(!titulo||titulo.length>100||saudacao.length>500||!origens.length||origens.length>12||origens.includes(null)||
    typeof d.cor!=="string"||!/^#[a-f0-9]{6}$/i.test(d.cor)||!["esquerda","direita"].includes(String(d.posicao))||
    typeof d.pedir_nome!=="boolean"||typeof d.ativo!=="boolean")return null;
  return {titulo,saudacao,origens:[...new Set(origens as string[])],cor:d.cor,posicao:String(d.posicao),pedir_nome:d.pedir_nome,ativo:d.ativo};
}
