import { ConflictError, NotFoundError } from '../../common/errors.js';
import { normalizePhone } from '../../common/phone.js';
import type { PageParams, Paginated } from '../../common/pagination.js';
import type { TenantContext } from '../../common/tenant.js';
import { invalidateAllProfiles } from '../../auth/profile-cache.js';
import { findOrganizationById } from '../organization/organization.repository.js';
import type { CreateBranchInput, UpdateBranchInput } from './branch.schema.js';
import type { Branch } from './branch.types.js';
import * as repository from './branch.repository.js';

export function listBranches(
  ctx: TenantContext,
  filters: { q?: string | null },
  page: PageParams,
): Promise<Paginated<Branch>> {
  return repository.listBranches(ctx, filters, page);
}

export async function getBranch(ctx: TenantContext, id: string): Promise<Branch> {
  const branch = await repository.findBranchById(ctx, id);

  if (!branch) {
    throw new NotFoundError('Branch not found');
  }

  return branch;
}

export async function createBranch(
  ctx: TenantContext,
  input: CreateBranchInput,
): Promise<Branch> {
  const organization = await findOrganizationById(ctx.organizationId);

  if (!organization) {
    throw new NotFoundError('Organization not found');
  }

  return repository.insertBranch({
    organization_id: ctx.organizationId,
    branch_name: input.branch_name,
    // Normalized here rather than in Zod, so a locally-formatted number is
    // accepted and stored in one canonical form. Lookups stay exact-match.
    phone_no: normalizePhone(input.phone_no, dialingCode(organization.default_country)),
    email: input.email ?? null,
    line_1: input.line_1,
    line_2: input.line_2 ?? null,
    city_town: input.city_town,
    province: input.province,
    zip_code: input.zip_code ?? null,
    country: input.country ?? organization.default_country,
  });
}

export async function updateBranch(
  ctx: TenantContext,
  id: string,
  input: UpdateBranchInput,
): Promise<Branch> {
  const organization = await findOrganizationById(ctx.organizationId);

  const patch: repository.BranchPatch = {};

  if (input.branch_name !== undefined) patch.branch_name = input.branch_name;
  if (input.phone_no !== undefined) {
    patch.phone_no = normalizePhone(
      input.phone_no,
      dialingCode(organization?.default_country),
    );
  }
  if (input.email !== undefined) patch.email = input.email ?? null;
  if (input.line_1 !== undefined) patch.line_1 = input.line_1;
  if (input.line_2 !== undefined) patch.line_2 = input.line_2 ?? null;
  if (input.city_town !== undefined) patch.city_town = input.city_town;
  if (input.province !== undefined) patch.province = input.province;
  if (input.zip_code !== undefined) patch.zip_code = input.zip_code ?? null;
  if (input.country !== undefined) patch.country = input.country;

  const updated = await repository.updateBranch(ctx, id, patch);

  if (!updated) {
    throw new NotFoundError('Branch not found');
  }

  return updated;
}

/**
 * Deleting a branch is rare and deliberate — branches are not soft-deleted.
 * It is refused while anyone is still enrolled there, because the alternative
 * is either orphaning enrollment history or cascading it away.
 */
export async function deleteBranch(ctx: TenantContext, id: string): Promise<void> {
  const branch = await repository.findBranchById(ctx, id);

  if (!branch) {
    throw new NotFoundError('Branch not found');
  }

  const activeEnrollments = await repository.countActiveEnrollments(ctx, id);

  if (activeEnrollments > 0) {
    throw new ConflictError(
      `Branch still has ${activeEnrollments} active enrollment(s). Transfer or deactivate them first.`,
    );
  }

  const deleted = await repository.deleteBranch(ctx, id);

  if (!deleted) {
    throw new NotFoundError('Branch not found');
  }

  // Staff assigned here just lost a branch from their scope, and cached
  // AuthContexts still carry the old branch id.
  invalidateAllProfiles();
}

/**
 * Rejects any id that isn't a branch of this organization. Used before writing
 * branch assignments, so a cross-tenant id becomes a 404 rather than reaching
 * the database and surfacing as a foreign key error.
 */
export async function assertBranchesExist(
  ctx: TenantContext,
  branchIds: string[],
): Promise<void> {
  const unique = [...new Set(branchIds)];
  const found = await repository.findExistingBranchIds(ctx, unique);

  if (found.length !== unique.length) {
    const missing = unique.filter((id) => !found.includes(id));
    throw new NotFoundError('One or more branches were not found', { missing });
  }
}

/**
 * Minimal country name -> dialing code map, used only to expand locally
 * formatted phone numbers. A number already in E.164 never touches this.
 * Grows when we sell outside these markets; an unknown country simply means
 * local formats are rejected rather than guessed at.
 */
const DIALING_CODES: Record<string, string> = {
  philippines: '+63',
  singapore: '+65',
  malaysia: '+60',
  indonesia: '+62',
  thailand: '+66',
  vietnam: '+84',
  'united states': '+1',
  canada: '+1',
  australia: '+61',
  'united kingdom': '+44',
  japan: '+81',
  'south korea': '+82',
  'hong kong': '+852',
  taiwan: '+886',
  india: '+91',
  'new zealand': '+64',
};

export function dialingCode(country: string | null | undefined): string | null {
  if (!country) return null;
  return DIALING_CODES[country.trim().toLowerCase()] ?? null;
}
