export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY; // public by design; never put a service_role key here
export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const TABLES = { beats: 'beats', licenses: 'beat_licenses' };
// Statuses the public storefront can see. Must match the RLS policy in the migration.
export const STOREFRONT_STATUSES = ['published', 'sold', 'coming-soon'];
export const PRODUCT_TYPES = ['beat', 'sample-pack', 'loop-pack', 'midi', 'sound-pack'];
