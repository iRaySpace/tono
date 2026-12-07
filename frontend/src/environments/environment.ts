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
};
