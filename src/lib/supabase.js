import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, isConfigured } from '../config/supabase.js';

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

export function client() {
  if (!supabase) throw new Error('Supabase is not configured. Copy .env.example to .env and fill in both values.');
  return supabase;
}
