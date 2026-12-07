import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors.js';
import type { PageParams } from '../../common/pagination.js';
import type { Paginated } from '../../common/pagination.js';
import type { TenantContext } from '../../common/tenant.js';
import type { VerifiedUser } from '../../auth/auth.types.js';
import { invalidateAllProfiles, invalidateProfile } from '../../auth/profile-cache.js';
import { hasChargesOrItems } from '../fee/fee.repository.js';
import { hasPayments } from '../payment/payment.repository.js';
import { findAnyProfileById } from '../profile/profile.repository.js';
import type {
  CreateOrganizationInput,
  PlatformUpdateOrganizationInput,
  UpdateOrganizationInput,
} from './organization.schema.js';
import type {
  Organization,
  OrganizationWithUsage,
  PlatformOrganizationFilters,
} from './organization.types.js';
import * as repository from './organization.repository.js';

/**
 * Self-serve school signup — the only route reachable without a profile.
 *
 * Supabase owns account creation and the confirmation email; by the time we get
 * here the caller has a confirmed session. That split is deliberate: if we
 * created the auth user ourselves and then failed to create the organization,
 * we'd own an orphaned `auth.users` row and a compensating delete. An abandoned
 * signup here leaves a confirmed user with no profile, which is already a
 * defined state — they get 401 everywhere except this route, so they can finish
 * later.
 */
export async function provisionOrganization(
  user: VerifiedUser,
  input: CreateOrganizationInput,
): Promise<Organization> {
  if (!user.emailConfirmed) {
    // Otherwise anyone can spam organizations with addresses they don't own.
    throw new ForbiddenError('Confirm your email address before creating a school');
  }

  if (!user.email) {
    throw new ForbiddenError('Your account has no email address');
  }

  // One organization per user. The primary key on profiles.id enforces this
  // regardless — checking first only buys a clearer message than a constraint
  // violation, and the transaction below still wins any race.
  const existing = await findAnyProfileById(user.userId);
  if (existing) {
    throw new ConflictError('This account already belongs to an organization');
  }

  const organization = await repository.provisionOrganization({
    userId: user.userId,
    email: user.email,
    name: input.name,
    timezone: input.timezone,
    currency: input.currency,
    locale: input.locale,
    defaultCountry: input.default_country,
    firstName: input.first_name ?? null,
    lastName: input.last_name ?? null,
  });

  // The caller went from "no profile" to "admin"; drop any cached 401 state.
  invalidateProfile(user.userId);

  return organization;
}

export async function getOwnOrganization(
  ctx: TenantContext,
): Promise<OrganizationWithUsage> {
  const [organization, activeStudents] = await Promise.all([
    repository.findOrganizationById(ctx.organizationId),
    repository.countActiveStudents(ctx.organizationId),
  ]);

  if (!organization) {
    throw new NotFoundError('Organization not found');
  }

  return { ...organization, usage: { active_students: activeStudents } };
}

/** The caller's school, for the rules that depend on its timezone or currency. */
export async function requireOrganization(ctx: TenantContext): Promise<Organization> {
  const organization = await repository.findOrganizationById(ctx.organizationId);

  if (!organization) {
    throw new NotFoundError('Organization not found');
  }

  return organization;
}

/**
 * Roadmap D3: once money has been written in one currency, the school can't move
 * to another. Pesos plus dollars has no right answer without exchange rates.
 */
async function assertCurrencyMayChange(
  ctx: TenantContext,
  currency: string | undefined,
): Promise<void> {
  if (
    !currency ||
    !(hasPayments(ctx.organizationId) || hasChargesOrItems(ctx.organizationId))
  ) {
    return;
  }

  const { currency: current } = await requireOrganization(ctx);

  if (current !== currency) {
    throw new ConflictError(
      'The currency cannot change once payments, charges or a price list exist',
    );
  }
}

export async function updateOwnOrganization(
  ctx: TenantContext,
  input: UpdateOrganizationInput,
): Promise<OrganizationWithUsage> {
  await assertCurrencyMayChange(ctx, input.currency);

  const updated = await repository.updateOrganization(ctx.organizationId, input);

  if (!updated) {
    throw new NotFoundError('Organization not found');
  }

  const activeStudents = await repository.countActiveStudents(ctx.organizationId);
  return { ...updated, usage: { active_students: activeStudents } };
}

/* -------------------------------------------------------------------------
 * Platform admin — support and oversight across all tenants. This is us, not a
 * customer role, and these are the only functions that operate outside a single
 * organization's boundary.
 * ---------------------------------------------------------------------- */

export function listAllOrganizations(
  filters: PlatformOrganizationFilters,
  page: PageParams,
): Promise<Paginated<Organization>> {
  return repository.listOrganizations(filters, page);
}

export async function platformUpdateOrganization(
  id: string,
  input: PlatformUpdateOrganizationInput,
): Promise<Organization> {
  const updated = await repository.updateOrganization(id, input);

  if (!updated) {
    throw new NotFoundError('Organization not found');
  }

  if (input.status !== undefined) {
    // Suspension is advisory today, but the cached AuthContext carries
    // organizationStatus and GET /me reports it — so clear it rather than let
    // the banner lag by a TTL.
    invalidateAllProfiles();
  }

  return updated;
}
