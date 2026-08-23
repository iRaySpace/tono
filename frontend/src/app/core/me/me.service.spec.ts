import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Me, UpdateMeInput } from './me.types';
import { MeService } from './me.service';

/**
 * The body is the contract.
 *
 * `updateMeSchema` is `.partial().strict()` plus "at least one key", so what
 * this service sends has to be exactly the diff its caller built — no key
 * added, none dropped, and an explicit `null` still a `null` by the time it
 * reaches the wire. A helper that stripped nullish values on the way past would
 * turn "clear my middle name" into a 400 for an empty body, which is why the
 * `null` case below is asserted rather than assumed.
 *
 * These tests run without `apiInterceptor`, so URLs here are the root-relative
 * ones the service actually asks for; the base URL is the interceptor's job.
 */
describe('MeService.update', () => {

  let service: MeService;
  let http: HttpTestingController;

  const me = (): Me => ({
    profile: {
      id: 'p1',
      organization_id: 'org1',
      first_name: 'Maria',
      middle_name: 'Santos',
      last_name: 'Cruz',
      phone_no: '+639171234567',
      email: 'maria@school.example',
      role: 'staff',
      status: 'active',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      branch_ids: ['b1'],
    },
    organization: {
      id: 'org1',
      name: 'Tono Music School',
      slug: 'tono',
      status: 'active',
      timezone: 'Asia/Manila',
      currency: 'PHP',
      locale: 'en-PH',
    },
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [MeService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(MeService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('patches /me', () => {
    service.update({ first_name: 'Maria' }).subscribe();

    const request = http.expectOne('/me');
    expect(request.request.method).toBe('PATCH');
    request.flush({ data: me() });
  });

  it('sends the diff verbatim, adding nothing', () => {
    const body: UpdateMeInput = { first_name: 'Ada', last_name: 'Lovelace' };

    service.update(body).subscribe();

    const request = http.expectOne('/me');
    expect(request.request.body).toEqual(body);
    request.flush({ data: me() });
  });

  it('keeps an explicit null, which is how a column is cleared', () => {
    // Absence means "leave this column alone" server-side. Dropping the key
    // here would silently turn a clear into a no-op — or into a 400, when it
    // was the only key in the body.
    service.update({ middle_name: null }).subscribe();

    const request = http.expectOne('/me');
    expect(request.request.body).toEqual({ middle_name: null });
    request.flush({ data: me() });
  });

  it('unwraps the envelope into the new identity', () => {
    // The response *is* the new `Me` — profile and organization both — which is
    // what lets a caller swap its whole cached identity for it instead of
    // following up with `GET /me`.
    let received: Me | undefined;
    service.update({ phone_no: '0917 123 4567' }).subscribe((value) => {
      received = value;
    });

    http.expectOne('/me').flush({ data: me() });

    expect(received).toEqual(me());
  });
});
