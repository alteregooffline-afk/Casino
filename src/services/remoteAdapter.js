/* ===== REMOTE ADAPTER: el catálogo vive en Supabase (tabla `beats` + buckets `covers`/`audio`) =====
   Solo se carga si .env define VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver SUPABASE-SETUP.md).
   Es una importación DINÁMICA desde dataAdapter.js: si no hay claves, supabase-js ni entra al bundle.

   Interfaz (async, todo):
     loadProducts()            -> lista completa de beats visibles para la sesión actual
     createProduct(p, files)   -> inserta y devuelve el beat
     updateProduct(id, patch)  -> actualiza y devuelve el beat
     deleteProduct(id)         -> borrado lógico (deleted_at), igual que el modo local
     saveMedia(file)           -> sube a un bucket y devuelve la URL pública (eso es el "ref")
     getMedia(ref) / deleteMedia(ref)

   RLS: el público solo ve status in (published, sold, coming-soon) y deleted_at is null;
   escribir exige estar autenticado Y aparecer en public.admins. Nada de service_role aquí. */
import { client } from "../lib/supabase.js";
import * as media from "./mediaService.js";
import { run } from "./errors.js";
import { localAdapter } from "./localAdapter.js";

const TABLE = "beats";
const STATES = new Set(["sold", "coming-soon"]);   // status del DB que la tienda enseña como published+availability

/* ---------- conversiones de ida y vuelta ---------- */
const clock = (s) => {
  if (s == null || s === "") return "";
  const n = Math.max(0, Math.round(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};
const secs = (v) => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Math.round(v);
  const m = /^(\d+):(\d{1,2})$/.exec(String(v).trim());
  return m ? +m[1] * 60 + +m[2] : Math.round(Number(v) || 0);
};
const pathOf = (url, bucket) =>
  typeof url === "string" && url.includes(`/${bucket}/`)
    ? url.slice(url.indexOf(`/${bucket}/`) + bucket.length + 2).split("?")[0]
    : null;

function fromRow(r) {
  const st = STATES.has(r.status)
    ? { status: "published", availability: r.status }
    : { status: r.status || "draft", availability: "available" };
  return {
    id: r.id, type: r.type || "beat", title: r.title, slug: r.slug, description: r.description || "",
    cover: r.cover_url || null, audio: r.audio_url || null,
    previewStart: Number(r.preview_start) || 0, previewDuration: Number(r.preview_duration) || 30,
    bpm: r.bpm == null ? "" : r.bpm, key: r.key || "", genre: r.genre || "", mood: r.mood || "",
    tags: r.tags || [], duration: clock(r.duration),
    price: Number(r.price) || 0, currency: String(r.currency || "USD").trim(), license: r.license || "Basic Lease",
    buyUrl: r.buy_url || "", ...st,
    deletedAt: r.deleted_at, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function statusIn(p) {
  if (p.status === "published" && STATES.has(p.availability)) return p.availability;
  return ["draft", "hidden", "published"].includes(p.status) ? p.status : "draft";
}

function toRow(p) {
  const row = {
    type: p.type || "beat",
    title: String(p.title || "").trim().slice(0, 120),
    slug: p.slug,
    description: p.description || "",
    preview_start: Math.max(0, Number(p.previewStart) || 0),
    preview_duration: Math.max(1, Number(p.previewDuration) || 30),
    bpm: p.bpm === "" || p.bpm == null ? null : Math.round(Number(p.bpm)),
    key: p.key || null, genre: p.genre || null, mood: p.mood || null,
    tags: Array.isArray(p.tags) ? p.tags : [],
    duration: secs(p.duration),
    price: Math.max(0, Number(p.price) || 0),
    currency: String(p.currency || "USD").slice(0, 3).toUpperCase(),
    license: p.license || "Basic Lease",
    buy_url: p.buyUrl || null,
    status: statusIn(p),
  };
  if ("cover" in p) { row.cover_url = p.cover || null; row.cover_path = p.cover ? pathOf(p.cover, "covers") : null; }
  if ("audio" in p) { row.audio_url = p.audio || null; row.audio_path = p.audio ? pathOf(p.audio, "audio") : null; }
  if (p.deletedAt) { row.deleted_at = p.deletedAt; row.status = "hidden"; }
  return row;
}

const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));

/* ---------- lecturas ---------- */
export async function loadProducts() {
  const rows = await run(
    client().from(TABLE).select("*").is("deleted_at", null).order("created_at", { ascending: true }),
    "The catalog could not be loaded.",
  );
  return rows.map(fromRow);
}

/* ---------- escrituras ---------- */
export async function createProduct(p, { coverFile, audioFile } = {}) {
  const id = isUuid(p.id) ? p.id : crypto.randomUUID();
  const row = { id, ...toRow({ ...p, id }) };
  if (coverFile) { const c = await media.uploadCover(coverFile, id); row.cover_url = c.url; row.cover_path = c.path; }
  if (audioFile) { const a = await media.uploadAudio(audioFile, id); row.audio_url = a.url; row.audio_path = a.path; }
  return fromRow(await run(client().from(TABLE).insert(row).select("*").single(), "The beat could not be saved."));
}

export async function updateProduct(id, patch) {
  const row = toRow(patch);
  delete row.id;
  return fromRow(await run(
    client().from(TABLE).update(row).eq("id", id).select("*").single(),
    "Changes could not be saved.",
  ));
}

export async function deleteProduct(id) {
  await run(
    client().from(TABLE).update({ status: "hidden", deleted_at: new Date().toISOString() }).eq("id", id),
    "The beat could not be deleted.",
  );
}

/* ---------- media ---------- */
export async function saveMedia(file) {
  const folder = crypto.randomUUID();                       // subida inmediata: la fila aún puede no existir
  const up = /^image\//.test(file.type || "") ? await media.uploadCover(file, folder) : await media.uploadAudio(file, folder);
  return up.url;                                             // el "ref" del modo remoto es la URL pública
}

export async function getMedia(ref) {
  if (!ref) return { url: null, name: null };
  if (/^(https?:)?\/\//.test(ref) || /^(data|blob):/.test(ref)) return { url: ref, name: null };
  return localAdapter.getMedia(ref);                          // refs heredados del modo local (IndexedDB)
}

export async function deleteMedia(ref) {
  const c = pathOf(ref, "covers"), a = pathOf(ref, "audio");
  if (c) await media.deleteCover(c);
  else if (a) await media.deleteAudio(a);
}
