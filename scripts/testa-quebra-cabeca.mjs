// Quebra-cabeça da planta (áudios do Carlos, 30/11/2026): bairros que vêm em
// bloco no DXF viram peças sem sobreposição, e a divisão em N partes não corta
// quadra. Uso: node scripts/testa-quebra-cabeca.mjs — não precisa de servidor.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false, alias: {
  "@": fileURLToPath(new URL("../src", import.meta.url)),
  "server-only": fileURLToPath(new URL("../node_modules/server-only/empty.js", import.meta.url)),
} });
const { converterDxf } = await jiti.import("../src/lib/geo/dxf.ts");
const Q = await jiti.import("../src/lib/geo/quebraCabeca.ts");
const D = await jiti.import("../src/lib/geo/deslocar.ts");

// ---- quadras sintéticas em graus (Iturama), 100 m x 60 m, ruas de 14 m ----
const LNG = -50.19, LAT = -19.72, KX = 111_320 * Math.cos((LAT * Math.PI) / 180), KY = 111_320;
const g = (xm, ym) => [LNG + xm / KX, LAT + ym / KY];
/** quadra com 4 lotes: contorno + 3 divisas */
function quadra(x, y) {
  const l = [];
  l.push([g(x, y), g(x + 100, y), g(x + 100, y + 60), g(x, y + 60), g(x, y)]);
  for (const d of [25, 50, 75]) l.push([g(x + d, y), g(x + d, y + 60)]);
  return l;
}
function bairro(x0, y0, nx, ny) {
  const l = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) l.push(...quadra(x0 + i * 114, y0 + j * 74));
  return l;
}

// 1. dois bairros encostados (só a rua no meio) viram duas peças sem sobreposição
{
  const a = bairro(0, 0, 3, 3), b = bairro(3 * 114, 0, 3, 3);
  const pecas = Q.pecasPorGrupos([{ nome: "Bairro A", linhas: a }, { nome: "Bairro B", linhas: b }]);
  assert.equal(pecas.length, 2);
  const { novas, puladas } = Q.pecasParaAjustes(pecas, []);
  assert.deepEqual(puladas, []);
  assert.equal(novas.length, 2);
  assert.equal(D.partesSobrepostas(novas[0], novas[1]), false, "bairros vizinhos não podem se sobrepor");
  for (const p of novas) assert.ok(D.aneisParte(p).every(r => r.length <= 300), "anel com no máximo 300 vértices");
  // cada linha cai na peça do próprio bairro
  const fa = { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: a } };
  const fb = { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: b } };
  const ia = novas.findIndex(p => p.nome === "Bairro A"), ib = novas.findIndex(p => p.nome === "Bairro B");
  assert.ok([...D.partesDasLinhas(fa, novas)].every(k => k === ia), "linhas do bairro A na peça A");
  assert.ok([...D.partesDasLinhas(fb, novas)].every(k => k === ib), "linhas do bairro B na peça B");
  console.log("ok  dois bairros encostados viram duas peças sem sobreposição");
}

// 2. bairro novo não invade peça que já existe
{
  const a = bairro(0, 0, 4, 4);
  const existente = { id: "x", nome: "Já separada", area: [g(-10, -10), g(200, -10), g(200, 130), g(-10, 130)], t: { ...D.TRANSFORM_ZERO } };
  const { novas } = Q.pecasParaAjustes(Q.pecasPorGrupos([{ nome: "Bairro", linhas: a }]), [existente]);
  assert.equal(novas.length, 1);
  assert.equal(D.partesSobrepostas(novas[0], existente), false);
  console.log("ok  peça nova contorna a que já existia");
}

// 3. dividir em N partes não corta quadra
{
  const linhas = bairro(0, 0, 6, 5);
  const partes = Q.dividirEmPartes(linhas, 4);
  assert.equal(partes.length, 4);
  const { novas, puladas } = Q.pecasParaAjustes(partes, []);
  assert.deepEqual(puladas, []);
  for (let i = 0; i < novas.length; i++) for (let j = i + 1; j < novas.length; j++) assert.equal(D.partesSobrepostas(novas[i], novas[j]), false);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
    const q = quadra(i * 114, j * 74);
    const f = { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: q } };
    const donos = new Set(D.partesDasLinhas(f, novas));
    assert.equal(donos.size, 1, `quadra ${i},${j} ficou em ${donos.size} peças`);
    assert.ok(!donos.has(-1), `quadra ${i},${j} ficou sem peça`);
  }
  console.log("ok  divisão em 4 partes: 30 quadras, cada uma inteira numa peça");
}

// 4. linha de moldura (km) não entra na divisão
{
  const linhas = [...bairro(0, 0, 3, 3), [g(-3000, -3000), g(3000, 3000)]];
  const partes = Q.dividirEmPartes(linhas, 2);
  const total = partes.reduce((s, p) => s + p.linhas, 0);
  assert.equal(total, linhas.length - 1);
  console.log("ok  moldura comprida fica fora da divisão");
}

// 5. sigla: "06 BS" e "2-A BS" juntam; "JB II" é bairro
{
  const l = [[g(0, 0), g(1, 1)]];
  const gs = Q.agruparBlocosPorSigla([{ nome: "06 BS", linhas: l }, { nome: "2-A BS", linhas: l }, { nome: "JB II", linhas: l }, { nome: "D SH", linhas: l }]);
  assert.deepEqual(gs.map(x => x.nome).sort(), ["JB II", "Quadras BS", "Quadras SH"]);
  console.log("ok  blocos de quadra com a mesma sigla viram uma peça");
}

// 6. o leitor de DXF devolve o desenho de cada bloco inserido uma vez (bairro), e não o de símbolo repetido
{
  const X = 600000, Y = 7820000;
  const lw = (pts, layer = "LOTES") => ["0", "LWPOLYLINE", "8", layer, "90", String(pts.length), "70", "0", ...pts.flatMap(([x, y]) => ["10", String(x), "20", String(y)])];
  const bloco = (nome, ents) => ["0", "BLOCK", "8", "0", "2", nome, "70", "0", "10", "0", "20", "0", ...ents, "0", "ENDBLK"];
  const insert = (nome, x, y) => ["0", "INSERT", "8", "0", "2", nome, "10", String(x), "20", String(y)];
  const quadrado = (x, y, s) => lw([[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]);
  const blocos = [...bloco("RIVIERA", [...quadrado(0, 0, 50), ...quadrado(60, 0, 50)]), ...bloco("ARVORE", [...quadrado(0, 0, 2)])];
  const ents = [...insert("RIVIERA", X, Y), ...insert("ARVORE", X + 200, Y), ...insert("ARVORE", X + 210, Y),
    ...Array.from({ length: 30 }, (_, i) => quadrado(X + 400 + i * 20, Y, 10)).flat()];
  const txt = ["0", "SECTION", "2", "BLOCKS", ...blocos, "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES", ...ents, "0", "ENDSEC", "0", "EOF"].join("\n");
  const r = await converterDxf(new Blob([txt]).stream(), 22);
  assert.deepEqual(r.blocos.map(b => b.nome), ["RIVIERA"]);
  assert.equal(r.blocos[0].linhas.length, 2);
  console.log("ok  DXF: bloco inserido uma vez vira grupo; símbolo repetido não");
}
