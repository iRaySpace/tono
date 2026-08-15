import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';

import { routes } from './app.routes';
import { apiInterceptor } from './core/http/api.interceptor';
import { provideSupabase } from './core/supabase/supabase.client';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideSupabase(),
    // Every call to our API goes through `apiInterceptor`: base URL, bearer
    // token, and one error shape. Supabase's own client uses `fetch` and is
    // unaffected.
    provideHttpClient(withInterceptors([apiInterceptor])),
  ]
};
