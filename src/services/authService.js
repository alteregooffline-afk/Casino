import { client } from '../lib/supabase.js';
import { fail } from './errors.js';

export async function signIn(email, password) {
  const { data, error } = await client().auth.signInWithPassword({ email, password });
  if (error) throw fail('sign_in_failed', 'Incorrect email or password.', error);
  if (!(await isAdmin())) { await signOut(); throw fail('not_admin', 'This account does not have admin access.'); }
  return data.user;
}
export async function signOut() {
  const { error } = await client().auth.signOut();
  if (error) throw fail('sign_out_failed', 'Could not sign out.', error);
}
export async function getSession() {
  const { data } = await client().auth.getSession();
  return data.session; // local read: fine for UI, NOT for authorization
}
// Asks the Auth server to validate the token (the source of truth for route guards).
export async function getCurrentUser() {
  const { data, error } = await client().auth.getUser();
  return error ? null : data.user;
}
// True only if the signed-in user is listed in public.admins (checked in the database).
export async function isAdmin() {
  const { data, error } = await client().rpc('is_admin');
  return !error && data === true;
}
export const onAuthChange = (cb) => client().auth.onAuthStateChange((_event, session) => cb(session));
