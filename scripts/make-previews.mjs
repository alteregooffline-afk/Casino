/* make-previews: recorta previews de 30 s a partir de MP3 largos, SIN instalar nada.
   Corta en frontera de frame MPEG, así que el archivo resultante es válido y exacto.
   Uso:
     node scripts/make-previews.mjs <carpeta_entrada> <carpeta_salida> [segundos] [inicio]
     node scripts/make-previews.mjs <manifest.json> <carpeta_salida> [segundos] [inicio]
   manifest.json = [ { "src": "ruta/original.mp3", "out": "nombre-salida.mp3" }, ... ]
   El original nunca se toca. */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, statSync, existsSync } from "node:fs";
import { join, basename } from "node:path";

const [inArg, outDir, durArg = "30", startArg = "0"] = process.argv.slice(2);
if (!inArg || !outDir) {
  console.error("Uso: node scripts/make-previews.mjs <carpeta|manifest.json> <salida> [segundos] [inicio]");
  process.exit(1);
}
const DUR = Math.max(1, parseFloat(durArg) || 30);
const START = Math.max(0, parseFloat(startArg) || 0);

const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SR = [44100, 48000, 32000];

function frames(buf) {
  let i = 0;
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    i = 10 + size;
  }
  const start0 = i;
  while (i < buf.length - 4 && !(buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0)) i++;
  if (i >= buf.length - 4) return null;

  const list = [];
  let sr = 0;
  while (i < buf.length - 4) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) { i++; continue; }
    const h = buf.readUInt32BE(i);
    const ver = (h >> 19) & 3, layer = (h >> 17) & 3;
    const brIdx = (h >> 12) & 0xf, srIdx = (h >> 10) & 3, pad = (h >> 9) & 1;
    if (ver === 1 || layer !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) { i++; continue; }
    const mpeg1 = ver === 3;
    const br = (mpeg1 ? BR1 : BR2)[brIdx] * 1000;
    const rate = SR[srIdx] / (mpeg1 ? 1 : ver === 2 ? 2 : 4);
    const spf = mpeg1 ? 1152 : 576;
    const len = Math.floor((mpeg1 ? 144 : 72) * br / rate) + pad;
    if (len <= 0) { i++; continue; }
    if (!sr) sr = rate;
    list.push({ off: i, len, spf, sr: rate });
    i += len;
  }
  return { frames: list, sr, tagEnd: start0 };
}

mkdirSync(outDir, { recursive: true });
const isManifest = inArg.toLowerCase().endsWith(".json");
const jobs = isManifest
  ? JSON.parse(readFileSync(inArg, "utf8")).map((j) => ({ src: j.src, out: j.out }))
  : readdirSync(inArg).filter((f) => f.toLowerCase().endsWith(".mp3")).map((f) => ({ src: join(inArg, f), out: f }));
if (!jobs.length) { console.log("Nada que procesar en " + inArg); process.exit(1); }

let fail = 0;
for (const j of jobs) {
  const f = j.out;
  if (!existsSync(j.src)) { console.log(`✗ ${j.src} — no existe`); fail++; continue; }
  const buf = readFileSync(j.src);
  const info = frames(buf);
  if (!info || !info.frames.length) { console.log(`✗ ${f} — no se pudieron leer frames`); fail++; continue; }

  const { frames: fr, sr } = info;
  const wantStart = START * sr;
  const wantEnd = (START + DUR) * sr;

  let acc = 0, a = null, b = null;
  for (const x of fr) {
    if (a === null && acc >= wantStart) a = x.off;
    if (acc >= wantEnd) { b = x.off; break; }
    acc += x.spf;
  }
  if (a === null) a = fr[0].off;
  if (b === null) b = fr[fr.length - 1].off + fr[fr.length - 1].len;

  const out = buf.subarray(a, b);
  const dest = join(outDir, basename(f));
  writeFileSync(dest, out);

  const secs = (() => {
    let s = 0, i = 0;
    while (i < out.length - 4) {
      if (out[i] !== 0xff || (out[i + 1] & 0xe0) !== 0xe0) { i++; continue; }
      const h = out.readUInt32BE(i);
      const ver = (h >> 19) & 3, layer = (h >> 17) & 3;
      const brIdx = (h >> 12) & 0xf, srIdx = (h >> 10) & 3, pad = (h >> 9) & 1;
      if (ver === 1 || layer !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) { i++; continue; }
      const mpeg1 = ver === 3;
      const br = (mpeg1 ? BR1 : BR2)[brIdx] * 1000;
      const rate = SR[srIdx] / (mpeg1 ? 1 : ver === 2 ? 2 : 4);
      const len = Math.floor((mpeg1 ? 144 : 72) * br / rate) + pad;
      s += (mpeg1 ? 1152 : 576) / rate; i += len;
    }
    return s;
  })();

  console.log(`✓ ${f}\n    → ${secs.toFixed(1)} s · ${(statSync(dest).size / 1024).toFixed(0)} KB · ${basename(dest)}`);
}
if (fail) process.exitCode = 1;
