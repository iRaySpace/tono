import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';

import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { apiInterceptor } from './core/http/api.interceptor';
import { provideSupabase } from './core/supabase/supabase.client';
import { fakeAttendanceApi } from './features/attendance/dev/fake-attendance-api.interceptor';
import { fakePaymentsApi } from './features/payment/dev/fake-payment-api.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideSupabase(),
    // Every call to our API goes through `apiInterceptor`: base URL, bearer
    // token, and one error shape. Supabase's own client uses `fetch` and is
    // unaffected.
    //
    // `fakeAttendanceApi` and `fakePaymentsApi` answer the routes the backend
    // has not built yet, in development only. They sit *behind*
    // `apiInterceptor`, so the real base URL, token and error mapping still run
    // on every request they answer. Delete each, and its flag, when its backend
    // ships.
    provideHttpClient(
      withInterceptors([
        apiInterceptor,
        ...(environment.fakeAttendanceApi ? [fakeAttendanceApi] : []),
        ...(environment.fakePaymentsApi ? [fakePaymentsApi] : []),
      ]),
    ),
  ]
};
