/* check-assets: verifica que el catálogo (seed.js) apunte a archivos que existen de verdad.
   Uso: npm run check
   Comprueba: cover, audio, buyUrl https, DEMO y precios. Sale con código 1 si falta algo. */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { SEED } from "../src/data/seed.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "public");

let bad = 0;
const rows = SEED.map((b) => {
  const problems = [];
  const cover = b.cover && join(pub, b.cover);
  const audio = b.audio && join(pub, b.audio);

  if (!b.cover) problems.push("cover vacío");
  else if (!existsSync(cover)) problems.push(`cover no existe: ${b.cover}`);

  if (!b.audio) problems.push("sin audio (preview)");
  else if (!existsSync(audio)) problems.push(`audio no existe: ${b.audio}`);

  if (!b.buyUrl) problems.push("sin buyUrl → COMING SOON");
  else {
    try {
      const u = new URL(b.buyUrl);
      if (u.protocol !== "https:") problems.push("buyUrl no es https");
      if (/DEMO/i.test(b.buyUrl)) problems.push("buyUrl de prueba (DEMO)");
    } catch { problems.push("buyUrl inválida"); }
  }

  if (!(b.price > 0)) problems.push("precio no válido");

  if (problems.length) bad++;
  return { id: b.id, title: b.title, problems };
});

const engine = readFileSync(join(root, "src", "audio", "engine.js"), "utf8");
const demo = /const\s+DEMO\s*=\s*(true|false)/.exec(engine)?.[1];
if (demo === "true") {
  console.log("⚠  DEMO=true en src/audio/engine.js: si falta un MP3 se sintetiza un tono de prueba.");
}

for (const r of rows) {
  const ok = r.problems.length === 0;
  console.log(`${ok ? "✓" : "✗"} ${r.id}  ${r.title}`);
  for (const p of r.problems) console.log(`     - ${p}`);
}

const covers = rows.filter((r) => r.problems.some((p) => p.startsWith("cover"))).length;
const audios = rows.filter((r) => r.problems.some((p) => p.startsWith("audio") || p === "sin audio (preview)")).length;
const links = rows.filter((r) => r.problems.some((p) => p.startsWith("buyUrl"))).length;
console.log(`\n${rows.length} beats · ${covers} problemas de cover · ${audios} de audio · ${links} de buyUrl`);

if (bad) {
  console.log(`\nFalta material en ${bad} beat(s). Copia los archivos a public/ y vuelve a ejecutar.`);
  process.exitCode = 1;
} else {
  console.log("\nTodo el catálogo apunta a archivos reales.");
}
