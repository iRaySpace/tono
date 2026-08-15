import { InjectionToken, Provider } from '@angular/core';
import { SupabaseClient, createClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

/**
 * One `SupabaseClient` for the whole app. A token rather than a service because
 * there is nothing of ours to wrap here — anything worth wrapping belongs in
 * `AuthService`.
 */
export const SUPABASE = new InjectionToken<SupabaseClient>('SUPABASE_CLIENT');

export function provideSupabase(): Provider {
  return {
    provide: SUPABASE,
    useFactory: () => {
      const { url, publishableKey } = environment.supabase;

      if (!url || !publishableKey) {
        throw new Error(
          'Supabase is not configured. Set supabase.url and supabase.publishableKey ' +
          'in src/environments/environment.ts (and environment.development.ts).',
        );
      }

      // `createClient` takes the publishable key in the same slot the legacy
      // anon key used.
      return createClient(url, publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // The email-verification link comes back with the tokens in the URL
          // fragment; this is what turns that into a session.
          detectSessionInUrl: true,
        },
      });
    },
  };
}
