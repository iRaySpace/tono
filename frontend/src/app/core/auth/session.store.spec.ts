import { ApiError } from '../http/api.types';
import { stateFromMeFailure } from './session.store';

/**
 * The read that routes a failed `GET /me`.
 *
 * This used to answer `unprovisioned` for *every* failure, on the theory that
 * `/onboarding` self-corrects via a 409. It does not when the API is down —
 * `POST /organizations` fails too — so a dead backend put people on the
 * create-your-school form. Only a 401 means "no profile"; everything else means
 * we learned nothing.
 */
describe('stateFromMeFailure', () => {

  const apiError = (status: number, code = 'UNAUTHORIZED') =>
    new ApiError('nope', code, status);

  it('reads a 401 as an unprovisioned account', () => {
    // A live session plus a 401 from /me: the token is fine, the profile isn't
    // there yet. This is the normal post-confirmation state.
    expect(stateFromMeFailure(apiError(401))).toBe('unprovisioned');
  });

  it('honours an explicit NOT_PROVISIONED code', () => {
    expect(stateFromMeFailure(apiError(401, 'NOT_PROVISIONED'))).toBe('unprovisioned');
  });

  it('honours an explicit ACCOUNT_INACTIVE code', () => {
    expect(stateFromMeFailure(apiError(401, 'ACCOUNT_INACTIVE'))).toBe('revoked');
  });

  it('reads a network failure as unreachable', () => {
    // status 0: the request never landed — backend down, DNS, or CORS.
    expect(stateFromMeFailure(apiError(0, 'NETWORK_ERROR'))).toBe('unreachable');
  });

  it('reads a 500 as unreachable', () => {
    expect(stateFromMeFailure(apiError(500, 'INTERNAL_ERROR'))).toBe('unreachable');
  });

  it('reads a 503 as unreachable', () => {
    expect(stateFromMeFailure(apiError(503, 'UNKNOWN'))).toBe('unreachable');
  });

  it('reads a 403 as unreachable, not as a missing profile', () => {
    // A rejected token is not "no school". Sending them to /onboarding would
    // be a guess, and the wrong one.
    expect(stateFromMeFailure(apiError(403))).toBe('unreachable');
  });

  it('reads a 404 as unreachable', () => {
    expect(stateFromMeFailure(apiError(404))).toBe('unreachable');
  });

  it('reads a non-ApiError throw as unreachable', () => {
    expect(stateFromMeFailure(new TypeError('boom'))).toBe('unreachable');
  });
});
