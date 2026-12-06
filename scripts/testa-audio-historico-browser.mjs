import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import puppeteer from "puppeteer-core";
import ts from "typescript";

const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((p) => p && existsSync(p));
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
const possuiFfmpeg = spawnSync(ffmpeg, ["-version"], { stdio: "ignore" }).status === 0;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
function tom(formato) {
  const resultado = spawnSync(ffmpeg, ["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=400:duration=5", "-c:a", "libopus", "-f", formato, "pipe:1"]);
  assert.equal(resultado.status, 0, String(resultado.stderr));
  return resultado.stdout;
}

test("Chrome descobre o fim do WebM em fluxo, retoma, avança e toca Ogg com os bytes privados originais", { skip: (!chrome || !possuiFfmpeg) && "Este teste requer Chrome e FFmpeg locais." }, async () => {
  const webm = tom("webm"), ogg = tom("ogg");
  const arquivos = new Map([["/base", webm], ["/mensagem", webm], ["/ogg", ogg], ["/intocado", ogg]]);
  const fontes = new Map([...arquivos].map(([nome, bytes]) => [nome, hash(bytes)]));
  const leituras = [];
  const fonte = readFileSync(new URL("../src/lib/atendimento-audio-player.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  const servidor = createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "teste=local; HttpOnly; SameSite=Strict" });
      return res.end('<button id="tocar">Tocar</button>' + [...arquivos.keys()].map((p) => '<audio controls preload="none" id="'+p.slice(1)+'" src="'+p+'"></audio>').join("") +
        '<script type="module">import {prepararDuracaoDoAudio as preparar} from "/player.js";for(const a of document.querySelectorAll("audio:not(#base)"))preparar(a);window.localPronto=true;</script>');
    }
    if (req.url === "/player.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); return res.end(js); }
    const original = arquivos.get(req.url);
    if (!original) { res.writeHead(404); return res.end(); }
    if (req.headers.cookie !== "teste=local") { res.writeHead(403); return res.end(); }
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const inicio = range ? Number(range[1]) : 0;
    const fim = range?.[2] ? Math.min(Number(range[2]), original.length - 1) : original.length - 1;
    if (inicio > fim || inicio >= original.length) { res.writeHead(416, { "Content-Range": "bytes */" + original.length }); return res.end(); }
    const headers = { "Accept-Ranges": "bytes", "Content-Type": original === webm ? "audio/webm" : "audio/ogg", "Content-Length": fim - inicio + 1, "Cache-Control": "private, no-store" };
    if (range) headers["Content-Range"] = "bytes " + inicio + "-" + fim + "/" + original.length;
    leituras.push({ nome: req.url, range: !!range });
    res.writeHead(range ? 206 : 200, headers);
    res.end(original.subarray(inicio, fim + 1));
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + servidor.address().port;
  let navegador;
  try {
    assert.equal((await fetch(base + "/mensagem")).status, 403);
    navegador = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
    const pagina = await navegador.newPage();
    await pagina.goto(base);
    await pagina.waitForFunction(() => window.localPronto);
    assert.deepEqual(leituras, []);
    const tocar = async (id) => {
      await pagina.evaluate((id) => { document.querySelector("#tocar").onclick = () => { void document.getElementById(id).play(); }; }, id);
      await pagina.click("#tocar");
    };
    await tocar("base");
    await pagina.waitForFunction(() => document.querySelector("#base").currentTime > 0.12);
    assert.equal(await pagina.$eval("#base", (a) => a.duration === Infinity), true);
    await pagina.$eval("#base", (a) => a.pause());
    for (const id of ["mensagem", "ogg"]) {
      await tocar(id);
      await pagina.waitForFunction((id) => {
        const a = document.getElementById(id);
        return Number.isFinite(a.duration) && a.duration > 4.9 && a.duration < 5.1 && a.currentTime > 0.1 && a.currentTime < 1.8 && !a.paused;
      }, { timeout: 7000 }, id);
      await pagina.$eval("#" + id, (a) => { a.currentTime = 3; });
      await pagina.waitForFunction((id) => { const a = document.getElementById(id); return !a.seeking && a.currentTime >= 3.1 && !a.paused; }, { timeout: 3000 }, id);
      await pagina.$eval("#" + id, (a) => a.pause());
    }
    assert.ok(leituras.some((r) => r.nome === "/mensagem" && r.range));
    assert.equal(leituras.filter((r) => r.nome === "/intocado").length, 0);
    for (const [nome, original] of arquivos) assert.equal(hash(original), fontes.get(nome));
  } finally {
    await navegador?.close();
    await new Promise((resolve) => servidor.close(resolve));
  }
});
