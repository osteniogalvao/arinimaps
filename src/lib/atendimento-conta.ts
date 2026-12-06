export const IDIOMAS_CONTA = {"pt-BR":"Português (Brasil)",en:"English",es:"Español"} as const;
export const FUSOS_CONTA = ["America/Sao_Paulo","America/Manaus","America/Cuiaba","America/Belem","America/Fortaleza","America/Rio_Branco"];
export function contaValida(idioma:unknown,fuso:unknown) {
  return typeof idioma==="string" && Object.hasOwn(IDIOMAS_CONTA,idioma) && typeof fuso==="string" && FUSOS_CONTA.includes(fuso);
}
export function destinoAppPainel(endereco:unknown,origem:unknown,site:string) {
  if(typeof endereco!=="string"||typeof origem!=="string"||endereco.length>1000||origem.length>255)return null;
  try {
    const u=new URL(endereco),base=new URL(origem);
    if(base.pathname!=="/"||base.search||base.hash||base.username||base.password||u.origin!==base.origin||u.origin===new URL(site).origin)return null;
    if(u.protocol!=="https:"||u.port||u.password||u.username||u.search||u.hash||!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(u.hostname)||/\.(?:local|internal|localhost|test)$/.test(u.hostname))return null;
    return {origem:u.origin,endereco:u.href};
  }catch{return null;}
}
