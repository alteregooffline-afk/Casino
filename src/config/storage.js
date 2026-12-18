const MB = 1024 * 1024;
export const BUCKETS = {
  cover: { name: 'covers', maxBytes: 5 * MB, types: ['image/jpeg', 'image/png', 'image/webp'], maxSide: 1600 },
  audio: { name: 'audio', maxBytes: 50 * MB, types: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave'] },
};
