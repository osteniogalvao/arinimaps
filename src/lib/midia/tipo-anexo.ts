import { CONTENT_TYPE, tipoReal } from "@/lib/seguranca/arquivos";

type Classe = "image" | "audio" | "video" | "document";
type Anexo = { mime: string; tipo: Classe };
const binario: Anexo = { mime: "application/octet-stream", tipo: "document" };
const apelidos: Record<string, string> = {
  "image/jpg": "image/jpeg", "audio/x-wav": "audio/wav", "audio/wave": "audio/wav", "audio/vnd.wave": "audio/wav",
  "audio/mp3": "audio/mpeg", "audio/x-mp3": "audio/mpeg", "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4", "audio/x-aac": "audio/aac",
  "audio/opus": "audio/ogg", "audio/x-flac": "audio/flac", "image/heif": "image/heic",
};
const midias = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/heic",
  "audio/ogg", "audio/webm", "audio/mp4", "audio/3gpp", "audio/3gpp2", "audio/mpeg", "audio/aac", "audio/wav", "audio/amr", "audio/amr-wb", "audio/flac",
  "video/webm", "video/mp4", "video/3gpp", "video/3gpp2", "video/quicktime", "application/pdf",
]);

/** Lê elementos EBML até as faixas. Os pacotes de áudio e vídeo são pulados. */
function faixaWebm(b: Buffer): "audio" | "video" | null {
  function vint(inicio: number, id: boolean) {
    const primeiro = b[inicio];
    if (!primeiro) return null;
    const n = Math.clz32(primeiro) - 23;
    if (n > (id ? 4 : 8) || inicio + n > b.length) return null;
    let valor = id ? primeiro : primeiro & (0xff >> n);
    let aberta = !id && valor === (0xff >> n);
    for (let i = 1; i < n; i++) {
      valor = valor * 256 + b[inicio + i];
      aberta = aberta && b[inicio + i] === 0xff;
    }
    return { n, valor, aberta };
  }
  let webm = false, audio = false, video = false, elementos = 0;
  function percorrer(inicio: number, fim: number, pai = 0, nivel = 0) {
    if (nivel > 4) return;
    for (let pos = inicio; pos < fim && ++elementos <= 4096;) {
      const id = vint(pos, true);
      if (!id) break;
      const tam = vint(pos + id.n, false);
      if (!tam) break;
      const dados = pos + id.n + tam.n;
      const proximo = tam.aberta ? fim : dados + tam.valor;
      if (proximo > fim || !Number.isSafeInteger(proximo)) break;
      if (id.valor === 0x4282 && pai === 0x1a45dfa3) webm = proximo - dados === 4 && b.toString("ascii", dados, proximo) === "webm";
      if (id.valor === 0x83 && pai === 0xae && proximo === dados + 1) {
        audio ||= b[dados] === 2;
        video ||= b[dados] === 1;
      }
      if ((pai === 0 && (id.valor === 0x1a45dfa3 || id.valor === 0x18538067)) ||
          (pai === 0x18538067 && id.valor === 0x1654ae6b) || (pai === 0x1654ae6b && id.valor === 0xae)) {
        percorrer(dados, proximo, id.valor, nivel + 1);
      }
      if (id.valor === 0x1654ae6b && pai === 0x18538067) return;
      pos = proximo;
    }
  }
  percorrer(0, b.length);
  return webm ? (video ? "video" : audio ? "audio" : null) : null;
}

/** No ISO BMFF o cabeçalho de faixas pode vir depois dos dados de mídia. */
function faixaMp4(b: Buffer): "audio" | "video" | null {
  let audio = false, video = false, caixas = 0;
  function percorrer(inicio: number, fim: number, pai: string) {
    for (let pos = inicio; pos + 8 <= fim && ++caixas <= 4096;) {
      const tamanho = b.readUInt32BE(pos), tipo = b.toString("ascii", pos + 4, pos + 8);
      const dados = pos + (tamanho === 1 ? 16 : 8);
      if (dados > fim) break;
      const proximo = tamanho === 0 ? fim : pos + (tamanho === 1 ? Number(b.readBigUInt64BE(pos + 8)) : tamanho);
      if (proximo > fim || proximo < dados || !Number.isSafeInteger(proximo)) break;
      if (tipo === "hdlr" && pai === "mdia" && dados + 12 <= proximo) {
        const faixa = b.toString("ascii", dados + 8, dados + 12);
        audio ||= faixa === "soun";
        video ||= faixa === "vide";
      }
      if ((!pai && tipo === "moov") || (pai === "moov" && tipo === "trak") || (pai === "trak" && tipo === "mdia")) percorrer(dados, proximo, tipo);
      pos = proximo;
    }
  }
  percorrer(0, b.length, "");
  return video ? "video" : audio ? "audio" : null;
}

function tipoDoConteudo(b: Buffer): string | null {
  const tipo = tipoReal(b.subarray(0, 4096));
  // AVIF pode declarar mif1 como marca principal e avif/avis nas marcas compatíveis.
  if (tipo === "heic" && b.length >= 20 && ["mif1", "msf1"].includes(b.toString("ascii", 8, 12))) {
    const fim = Math.min(b.readUInt32BE(0), b.length, 4096);
    for (let pos = 16; pos + 4 <= fim; pos += 4) {
      if (["avif", "avis"].includes(b.toString("ascii", pos, pos + 4))) return "image/avif";
    }
  }
  if (tipo === "webm") {
    const faixa = faixaWebm(b);
    return faixa && faixa + "/webm";
  }
  if (tipo === "mp4" || tipo === "mov") {
    const faixa = faixaMp4(b), marca = b.toString("ascii", 8, 12);
    if (!faixa) return null;
    if (tipo === "mov" && faixa === "video") return "video/quicktime";
    return faixa + (/^3g2/i.test(marca) ? "/3gpp2" : /^3gp/i.test(marca) ? "/3gpp" : "/mp4");
  }
  if (tipo) return CONTENT_TYPE[tipo];
  const inicio = b.toString("latin1", 0, 12);
  if (inicio.startsWith("OggS") && b[4] === 0 && (b[5] & 2) && b.length >= 28) {
    const pacote = 27 + b[26];
    const codec = b.toString("latin1", pacote, pacote + 8);
    if (codec === "OpusHead" || codec.startsWith("\x01vorbis") || codec.startsWith("Speex   ") || codec.startsWith("\x7fFLAC")) return "audio/ogg";
  }
  if (inicio.startsWith("RIFF") && inicio.endsWith("WAVE")) return "audio/wav";
  if (inicio.startsWith("fLaC")) return "audio/flac";
  if (inicio.startsWith("#!AMR-WB\n")) return "audio/amr-wb";
  if (inicio.startsWith("#!AMR\n")) return "audio/amr";
  let p = 0;
  if (inicio.startsWith("ID3") && b.length >= 10 && b.subarray(6, 10).every((v) => v < 128)) {
    p = 10 + b.subarray(6, 10).reduce((total, v) => total * 128 + v, 0);
    if (b[3] === 4 && (b[5] & 0x10)) p += 10;
  }
  if (p + 4 <= b.length && b[p] === 0xff) {
    if ((b[p + 1] & 0xf6) === 0xf0 && ((b[p + 2] >> 2) & 15) < 13) return "audio/aac";
    if ((b[p + 1] & 0xe0) === 0xe0 && (b[p + 1] & 6) !== 0 && (b[p + 1] & 0x18) !== 8 &&
        (b[p + 2] & 0xf0) !== 0xf0 && (b[p + 2] & 0x0c) !== 0x0c) return "audio/mpeg";
  }
  return null;
}

/** Arquivo administrativo arbitrário segue como documento. Uma declaração de mídia precisa corresponder aos bytes. */
export function conferirTipoAnexo(bytes: Buffer, declarado: string, gravacao = false): Anexo | null {
  const original = declarado.split(";")[0].trim().toLowerCase();
  const mime = Object.hasOwn(apelidos, original) ? apelidos[original] : original;
  if (gravacao || midias.has(mime)) {
    const real = tipoDoConteudo(bytes);
    if (!real || (gravacao && !real.startsWith("audio/")) || (mime !== real && !(gravacao && (!mime || mime === binario.mime)))) return null;
    return { mime: real, tipo: real === "application/pdf" ? "document" : real.split("/")[0] as Classe };
  }
  if (/^(?:image|audio|video)\//.test(mime) && tipoDoConteudo(bytes)) return null;
  // Nomes e MIME de documentos Office são úteis ao provedor. Esses tipos sempre são baixados como anexo.
  if (mime === "text/plain" || /^application\/(?:msword|vnd\.(?:ms-|openxmlformats-officedocument\.|oasis\.opendocument\.))/.test(mime)) {
    const real = tipoDoConteudo(bytes);
    if (real && midias.has(real)) return null;
    return { tipo: "document", mime };
  }
  return binario;
}
