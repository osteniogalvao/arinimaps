export async function jsonLimitado(request:Request, maximo:number):Promise<Record<string,unknown>|null> {
  if(Number(request.headers.get("content-length"))>maximo)return null;
  const leitor=request.body?.getReader();
  if(!leitor)return null;
  const partes:Uint8Array[]=[];let bytes=0;
  try{
    while(true){
      const {done,value}=await leitor.read();if(done)break;
      bytes+=value.byteLength;
      if(bytes>maximo){await leitor.cancel();return null;}
      partes.push(value);
    }
    const corpo=JSON.parse(Buffer.concat(partes).toString("utf8"));
    return corpo&&typeof corpo==="object"&&!Array.isArray(corpo)?corpo:null;
  }catch{return null;}finally{leitor.releaseLock();}
}
