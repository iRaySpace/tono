/**
 * Production values. Swapped for `environment.development.ts` by the
 * `development` build configuration (see `angular.json` → fileReplacements).
 *
 * `publishableKey` is Supabase's `sb_publishable_…` key — the client-side key
 * that replaced the legacy `anon` JWT. Public by design: safe to ship, safe to
 * commit. The `sb_secret_…` key is not, and never belongs in this app.
 */
export const environment = {
  production: true,
  supabase: {
    url: '',
    publishableKey: '',
  },
  /** Base URL of the Tono API. Unused until the org-creation step is built. */
  apiUrl: '/api/v1',
  /**
   * Answer the attendance routes from an in-memory fake. Never in production:
   * the fake exists only until the backend builds those routes.
   */
  fakeAttendanceApi: false,
  /**
   * Answer the payment routes from an in-memory fake. Never in production: the
   * fake exists only until the backend builds those routes.
   */
  fakePaymentsApi: false,
  /**
   * With the payments fake on: the first time Balances loads with nothing
   * charged or paid, fill the fake's ledger with sample data for the school's
   * real students. Only means anything with `fakePaymentsApi`.
   */
  fakePaymentsSample: false,
};
