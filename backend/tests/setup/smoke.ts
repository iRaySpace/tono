import { vi } from 'vitest';
import { decodeTestToken, lookupIdentity } from '../helpers/auth.js';

/**
 * Two things every smoke test needs mocked, hoisted here so individual files
 * only mock the repositories they actually exercise.
 *
 * Token *verification* is faked; everything downstream of it is real. The
 * profile repository is faked because the smoke suite runs without a database —
 * routing, validation, role gates, and error mapping are what's under test.
 */

vi.mock('../../src/auth/jwt.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/auth/jwt.js')>();

  return {
    ...actual,
    // Header parsing and the email-confirmation check stay real; only the
    // signature check is replaced.
    verifyAccessToken: vi.fn(async (token: string) => decodeTestToken(token)),
  };
});

vi.mock('../../src/modules/profile/profile.repository.js', () => ({
  findAuthContext: vi.fn(async (userId: string) => lookupIdentity(userId)),
  findBranchIdsForProfile: vi.fn(async () => []),
  listProfiles: vi.fn(async () => []),
  findProfileById: vi.fn(async () => null),
  findProfileByEmail: vi.fn(async () => null),
  findAnyProfileById: vi.fn(async () => null),
  inviteAuthUser: vi.fn(async () => ({ userId: 'invited', alreadyExisted: false })),
  provisionStaffProfile: vi.fn(async () => null),
  updateProfile: vi.fn(async () => null),
  updateOwnProfile: vi.fn(async () => null),
  replaceProfileBranches: vi.fn(async () => undefined),
  countProfilesAtBranch: vi.fn(async () => 0),
}));
