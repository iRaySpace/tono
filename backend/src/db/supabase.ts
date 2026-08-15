import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import type { Database } from './database.types.js';

/**
 * One service-role client, created at boot. There is no RLS in this project, so
 * this key is effectively root on the database — it never leaves the server, and
 * every authorization decision lives in the middleware and service layers.
 *
 * Only repositories import this. The ESLint config enforces it.
 */
export const db = createClient<Database>(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    db: { schema: 'public' },
    global: {
      headers: { 'X-Client-Info': 'tono-backend' },
    },
  },
);

export type Db = typeof db;
