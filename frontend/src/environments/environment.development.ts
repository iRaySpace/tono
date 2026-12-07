export const environment = {
  production: false,
  supabase: {
    url: 'https://ouhyivebouncriiufigp.supabase.co',
    publishableKey: 'sb_publishable_N74ysXV4MWGrf9dGdfEc2A_8908EI2G',
  },
  apiUrl: 'http://localhost:8000/api/v1',
  /** See `environment.ts`. Off: the backend's in-memory attendance routes answer now. */
  fakeAttendanceApi: false,
  /** See `environment.ts`. Off: the backend's in-memory money routes answer now. */
  fakePaymentsApi: false,
  /** See `environment.ts`. Set to false to start from an empty ledger instead. */
  fakePaymentsSample: true,
};
