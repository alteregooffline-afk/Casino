import { client } from '../lib/supabase.js';
import { BUCKETS } from '../config/storage.js';
import { fail } from './errors.js';

const ext = (file) => (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
// Unique path per upload (never reuse a name), so a replaced file is never served from a stale CDN cache.
const pathFor = (beatId, file) => `${beatId}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.${ext(file)}`;

function validate(file, cfg) {
  if (!file || !cfg.types.includes(file.type)) throw fail('invalid_file_type', 'Invalid file type.');
  if (file.size > cfg.maxBytes) throw fail('file_too_large', `File too large (max ${Math.round(cfg.maxBytes / 1048576)} MB).`);
}

// Downscale oversized covers in the browser (keeps aspect ratio). Small images are left untouched.
async function optimizeImage(file) {
  const { maxSide } = BUCKETS.cover;
  try {
    const bmp = await createImageBitmap(file);
    if (Math.max(bmp.width, bmp.height) <= maxSide && file.size <= 1.5 * 1048576) return file;
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const canvas = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
    return new File([blob], file.name.replace(/\.\w+$/, '.webp'), { type: 'image/webp' });
  } catch (e) { console.warn('Cover optimization skipped', e); return file; }
}

async function upload(cfg, beatId, file) {
  const path = pathFor(beatId, file);
  const { error } = await client().storage.from(cfg.name).upload(path, file, {
    contentType: file.type, cacheControl: '31536000', upsert: false,
  });
  if (error) throw fail('upload_failed', 'Upload failed.', error);
  return { path, url: client().storage.from(cfg.name).getPublicUrl(path).data.publicUrl };
}

export async function uploadCover(file, beatId) {
  validate(file, BUCKETS.cover);
  return upload(BUCKETS.cover, beatId, await optimizeImage(file));
}
export async function uploadAudio(file, beatId) {
  validate(file, BUCKETS.audio);
  return upload(BUCKETS.audio, beatId, file);
}

async function remove(cfg, path) {
  if (!path) return;
  const { error } = await client().storage.from(cfg.name).remove([path]);
  if (error) throw fail('delete_failed', 'The file could not be deleted.', error);
}
export const deleteCover = (path) => remove(BUCKETS.cover, path);
export const deleteAudio = (path) => remove(BUCKETS.audio, path);

// Server-side copy, so a duplicated beat owns independent files (deleting one never breaks the other).
async function copy(cfg, fromPath, toBeatId) {
  if (!fromPath) return null;
  const to = `${toBeatId}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.${fromPath.split('.').pop()}`;
  const { error } = await client().storage.from(cfg.name).copy(fromPath, to);
  if (error) throw fail('copy_failed', 'The file could not be duplicated.', error);
  return { path: to, url: client().storage.from(cfg.name).getPublicUrl(to).data.publicUrl };
}
export const copyCover = (path, beatId) => copy(BUCKETS.cover, path, beatId);
export const copyAudio = (path, beatId) => copy(BUCKETS.audio, path, beatId);
