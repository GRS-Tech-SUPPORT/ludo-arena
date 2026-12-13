import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { APP, onlineConfigured } from '../config';

/** Client public (clé anon). Null si l'environnement n'est pas configuré : seul l'entraînement est alors disponible. */
export const supabase: SupabaseClient | null = onlineConfigured
  ? createClient(APP.supabaseUrl!, APP.supabaseAnonKey!, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      realtime: { params: { eventsPerSecond: 20 } },
    })
  : null;

export function db(): SupabaseClient {
  if (!supabase) throw new Error('service_not_configured');
  return supabase;
}
