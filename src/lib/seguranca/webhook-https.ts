import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { checkServerIdentity } from "node:tls";

export function enderecoPublicoWebhook(ip: string) {
  if (isIP(ip) !== 4) return false;
  const [a, b, c] = ip.split(".").map(Number);
  return a > 0 && a < 224 && ![10, 127].includes(a)
    && !(a === 100 && b >= 64 && b <= 127)
    && !(a === 169 && b === 254) && !(a === 172 && b >= 16 && b <= 31)
    && !(a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99)))
    && !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    && !(a === 203 && b === 0 && c === 113);
}

export function destinoWebhook(valor: string) {
  const u = new URL(valor);
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password
      || u.hash || !u.hostname.includes(".") || isIP(u.hostname) || u.hostname.endsWith(".")
      || u.hostname.endsWith(".local") || u.hostname.endsWith(".localhost")) {
    throw new Error("O destino precisa ser um domínio HTTPS público.");
  }
  return u;
}

/** Resolve uma vez, conecta ao mesmo IP e valida o certificado para o domínio original. */
export async function enviarWebhookHttps(url: string, corpo: string, cabecalhos: Record<string, string>): Promise<{status: number}> {
  const u = destinoWebhook(url);
  const ips = await new Resolver({timeout: 2500, tries: 2}).resolve4(u.hostname);
  if (!ips.length || ips.some(ip => !enderecoPublicoWebhook(ip))) throw new Error("Destino privado ou indisponível.");
  const bytes = Buffer.from(corpo);
  if (bytes.length > 512 * 1024) throw new Error("Evento excede o limite de envio.");
  return new Promise((resolve, reject) => {
    const req = request({ method:"POST", hostname:ips[0], port:443, servername:u.hostname, family:4, agent:false,
      rejectUnauthorized:true, checkServerIdentity:(_host,cert)=>checkServerIdentity(u.hostname,cert),
      path:u.pathname+u.search, signal:AbortSignal.timeout(6500),
      headers:{...cabecalhos, host:u.host, "content-type":"application/json", "content-length":String(bytes.length)} }, res => {
        const status = res.statusCode ?? 0;
        res.destroy();
        resolve({status});
      });
    req.once("error", () => reject(new Error("Falha na entrega HTTPS.")));
    req.end(bytes);
  });
}
