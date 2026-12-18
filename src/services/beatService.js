import { client } from '../lib/supabase.js';
import { TABLES, STOREFRONT_STATUSES } from '../config/supabase.js';
import { run, fail, ServiceError } from './errors.js';
import * as media from './mediaService.js';

const COLS = '*, licenses:beat_licenses(*)';
const NULLABLE = new Set(['bpm', 'key', 'genre', 'mood', 'buyUrl', 'duration']);
const FIELDS = { type: 'type', title: 'title', slug: 'slug', description: 'description', previewStart: 'preview_start',
  previewDuration: 'preview_duration', bpm: 'bpm', key: 'key', genre: 'genre', mood: 'mood', tags: 'tags',
  duration: 'duration', price: 'price', currency: 'currency', license: 'license', buyUrl: 'buy_url', status: 'status' };

const fromRow = (r) => ({
  id: r.id, type: r.type, title: r.title, slug: r.slug, description: r.description,
  cover: r.cover_url, coverPath: r.cover_path, audio: r.audio_url, audioPath: r.audio_path,
  previewStart: Number(r.preview_start), previewDuration: Number(r.preview_duration),
  bpm: r.bpm, key: r.key, genre: r.genre, mood: r.mood, tags: r.tags ?? [], duration: r.duration,
  price: Number(r.price), currency: r.currency?.trim(), license: r.license, buyUrl: r.buy_url, status: r.status,
  licenses: (r.licenses ?? []).sort((a, b) => a.sort_order - b.sort_order)
    .map((l) => ({ id: l.id, name: l.name, price: Number(l.price), buyUrl: l.buy_url })),
  deletedAt: r.deleted_at, createdAt: r.created_at, updatedAt: r.updated_at,
});
const toRow = (d) => Object.fromEntries(Object.entries(FIELDS).filter(([k]) => k in d)
  .map(([k, col]) => [col, d[k] === '' && NULLABLE.has(k) ? null : d[k]]));

const slugify = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export async function uniqueSlug(base, exceptId = null) {
  const root = slugify(base) || 'beat';
  const rows = await run(client().from(TABLES.beats).select('id, slug').like('slug', `${root}%`).is('deleted_at', null),
    'Could not check the slug.');
  const taken = new Set(rows.filter((r) => r.id !== exceptId).map((r) => r.slug));
  let slug = root, i = 2;
  while (taken.has(slug)) slug = `${root}-${i++}`;
  return slug;
}

// Same rules as the Admin form. The database enforces the numeric ones again via CHECK constraints.
export function validatePublishable(b) {
  const p = [];
  if (!b.title?.trim()) p.push('Title is required.');
  if (!b.cover) p.push('Cover image is required.');
  if (!b.audio) p.push('Audio file is required.');
  if (!(b.price > 0)) p.push('Price is required.');
  if (!b.currency) p.push('Currency is required.');
  if (!(b.previewStart >= 0)) p.push('Preview start is invalid.');
  if (!(b.previewDuration > 0)) p.push('Preview duration is invalid.');
  if (!b.buyUrl) p.push('Payhip URL is missing.');
  return p;
}

// ---- reads ----
export async function getPublishedBeats() {
  const rows = await run(client().from(TABLES.beats).select(COLS).eq('type', 'beat')
    .in('status', STOREFRONT_STATUSES).is('deleted_at', null).order('created_at', { ascending: true }),
    'The collection could not be loaded.');
  return rows.map(fromRow);
}
export async function getBeats() { // admin: every status
  const rows = await run(client().from(TABLES.beats).select(COLS).is('deleted_at', null)
    .order('created_at', { ascending: false }), 'Beats could not be loaded.');
  return rows.map(fromRow);
}
export async function getBeat(id) {
  const row = await run(client().from(TABLES.beats).select(COLS).eq('id', id).maybeSingle(), 'The beat could not be loaded.');
  return row ? fromRow(row) : null;
}
export async function searchBeats(q) {
  const t = String(q).replace(/[^\p{L}\p{N} -]/gu, '').trim();
  if (!t) return getBeats();
  const rows = await run(client().from(TABLES.beats).select(COLS).is('deleted_at', null)
    .or(`title.ilike.%${t}%,slug.ilike.%${t}%,genre.ilike.%${t}%,key.ilike.%${t}%`)
    .order('created_at', { ascending: false }), 'Search failed.');
  return rows.map(fromRow);
}

// ---- writes: files go first, the row last; if anything fails, uploaded files are removed ----
const cleanup = (items) => Promise.allSettled(items.map(([kind, path]) =>
  kind === 'cover' ? media.deleteCover(path) : media.deleteAudio(path)));

export async function createBeat(data, { coverFile, audioFile } = {}) {
  const id = crypto.randomUUID(), uploaded = [];
  try {
    const row = { ...toRow(data), id, slug: await uniqueSlug(data.slug || data.title) };
    if (coverFile) { const c = await media.uploadCover(coverFile, id); uploaded.push(['cover', c.path]); Object.assign(row, { cover_url: c.url, cover_path: c.path }); }
    if (audioFile) { const a = await media.uploadAudio(audioFile, id); uploaded.push(['audio', a.path]); Object.assign(row, { audio_url: a.url, audio_path: a.path }); }
    return fromRow(await run(client().from(TABLES.beats).insert(row).select(COLS).single(), 'The beat could not be saved.'));
  } catch (e) { await cleanup(uploaded); throw e; }
}

export async function updateBeat(id, patch, { coverFile, audioFile, removeCover = false } = {}) {
  const current = await getBeat(id);
  if (!current) throw fail('not_found', 'This beat no longer exists.');
  const uploaded = [], stale = [], row = toRow(patch);
  try {
    if (patch.slug) row.slug = await uniqueSlug(patch.slug, id);
    if (coverFile) {
      const c = await media.uploadCover(coverFile, id); uploaded.push(['cover', c.path]);
      Object.assign(row, { cover_url: c.url, cover_path: c.path }); stale.push(['cover', current.coverPath]);
    } else if (removeCover) { Object.assign(row, { cover_url: null, cover_path: null }); stale.push(['cover', current.coverPath]); }
    if (audioFile) {
      const a = await media.uploadAudio(audioFile, id); uploaded.push(['audio', a.path]);
      Object.assign(row, { audio_url: a.url, audio_path: a.path }); stale.push(['audio', current.audioPath]);
    }
    const saved = fromRow(await run(client().from(TABLES.beats).update(row).eq('id', id).select(COLS).single(),
      'Changes could not be saved.'));
    await cleanup(stale.filter(([, p]) => p)); // replaced files are removed only after the row points to the new ones
    return saved;
  } catch (e) { await cleanup(uploaded); throw e; }
}

export async function publishBeat(id) {
  const problems = validatePublishable((await getBeat(id)) ?? {});
  if (problems.length) { const e = new ServiceError('invalid', `Cannot publish: ${problems.join(' ')}`); e.problems = problems; throw e; }
  return updateBeat(id, { status: 'published' });
}
export const unpublishBeat = (id) => updateBeat(id, { status: 'draft' });

export async function deleteBeat(id, { soft = false } = {}) {
  if (soft) {
    await run(client().from(TABLES.beats).update({ status: 'hidden', deleted_at: new Date().toISOString() }).eq('id', id),
      'Could not delete the beat.');
    return;
  }
  const b = await getBeat(id);
  await run(client().from(TABLES.beats).delete().eq('id', id), 'Could not delete the beat.');
  // The row is gone; leftover files are logged by mediaService, not fatal.
  await cleanup([b?.coverPath && ['cover', b.coverPath], b?.audioPath && ['audio', b.audioPath]].filter(Boolean));
}

export async function duplicateBeat(id) {
  const src = await getBeat(id);
  if (!src) throw fail('not_found', 'This beat no longer exists.');
  const newId = crypto.randomUUID(), uploaded = [];
  try {
    const row = { ...toRow(src), id: newId, title: `${src.title} COPY`, status: 'draft', slug: await uniqueSlug(`${src.slug}-copy`) };
    const c = await media.copyCover(src.coverPath, newId); if (c) { uploaded.push(['cover', c.path]); Object.assign(row, { cover_url: c.url, cover_path: c.path }); }
    const a = await media.copyAudio(src.audioPath, newId); if (a) { uploaded.push(['audio', a.path]); Object.assign(row, { audio_url: a.url, audio_path: a.path }); }
    return fromRow(await run(client().from(TABLES.beats).insert(row).select(COLS).single(), 'The beat could not be duplicated.'));
  } catch (e) { await cleanup(uploaded); throw e; }
}
