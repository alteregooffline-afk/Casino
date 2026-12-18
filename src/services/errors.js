// Services throw ServiceError: `message` is safe to show users; technical detail goes to the console.
export class ServiceError extends Error {
  constructor(code, message, cause) { super(message); this.name = 'ServiceError'; this.code = code; this.cause = cause; }
}
export function fail(code, message, cause) {
  console.error(`[${code}] ${message}`, cause ?? '');
  return new ServiceError(code, message, cause);
}
const KNOWN = {
  '23505': 'That slug is already in use.',
  '23514': 'A value is out of range (check price, BPM and the preview).',
  '42501': 'You do not have permission to do that.',
  'PGRST301': 'Your session expired. Please sign in again.',
};
export async function run(promise, fallback) {
  const { data, error } = await promise;
  if (error) throw fail(error.code || 'db_error', KNOWN[error.code] || fallback, error);
  return data;
}
