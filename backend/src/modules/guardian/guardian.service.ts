import { NotFoundError, ValidationError } from '../../common/errors.js';
import { normalizePhone } from '../../common/phone.js';
import type { PageParams, Paginated } from '../../common/pagination.js';
import type { TenantContext } from '../../common/tenant.js';
import { findOrganizationById } from '../organization/organization.repository.js';
import { dialingCode } from '../branch/branch.service.js';
import type { CreateGuardianInput, UpdateGuardianInput } from './guardian.schema.js';
import type { Guardian, GuardianDetail, GuardianListFilters } from './guardian.types.js';
import * as repository from './guardian.repository.js';

export function listGuardians(
  ctx: TenantContext,
  filters: GuardianListFilters,
  page: PageParams,
): Promise<Paginated<Guardian>> {
  return repository.listGuardians(ctx, filters, page);
}

export async function getGuardian(ctx: TenantContext, id: string): Promise<Guardian> {
  const guardian = await repository.findGuardianById(ctx, id);

  if (!guardian) {
    throw new NotFoundError('Guardian not found');
  }

  return guardian;
}

/** `GET /guardians/:id` — includes the students they're responsible for. */
export async function getGuardianDetail(
  ctx: TenantContext,
  id: string,
): Promise<GuardianDetail> {
  const guardian = await getGuardian(ctx, id);
  const students = await repository.listStudentsForGuardian(ctx, id);

  return { ...guardian, students };
}

export async function createGuardian(
  ctx: TenantContext,
  input: CreateGuardianInput,
): Promise<Guardian> {
  const organization = await findOrganizationById(ctx.organizationId);

  return repository.insertGuardian({
    organization_id: ctx.organizationId,
    first_name: input.first_name,
    middle_name: input.middle_name ?? null,
    last_name: input.last_name,
    phone_no: normalizePhone(input.phone_no, dialingCode(organization?.default_country)),
    email: input.email ?? null,
    line_1: input.line_1 ?? null,
    line_2: input.line_2 ?? null,
    city_town: input.city_town ?? null,
    province: input.province ?? null,
    zip_code: input.zip_code ?? null,
    country: input.country ?? organization?.default_country ?? null,
  });
}

export async function updateGuardian(
  ctx: TenantContext,
  id: string,
  input: UpdateGuardianInput,
): Promise<Guardian> {
  const existing = await getGuardian(ctx, id);
  const organization = await findOrganizationById(ctx.organizationId);

  const patch: repository.GuardianPatch = {};

  if (input.first_name !== undefined) patch.first_name = input.first_name;
  if (input.middle_name !== undefined) patch.middle_name = input.middle_name ?? null;
  if (input.last_name !== undefined) patch.last_name = input.last_name;
  if (input.phone_no !== undefined) {
    patch.phone_no = normalizePhone(
      input.phone_no,
      dialingCode(organization?.default_country),
    );
  }
  if (input.email !== undefined) patch.email = input.email ?? null;
  if (input.line_1 !== undefined) patch.line_1 = input.line_1 ?? null;
  if (input.line_2 !== undefined) patch.line_2 = input.line_2 ?? null;
  if (input.city_town !== undefined) patch.city_town = input.city_town ?? null;
  if (input.province !== undefined) patch.province = input.province ?? null;
  if (input.zip_code !== undefined) patch.zip_code = input.zip_code ?? null;
  if (input.country !== undefined) patch.country = input.country ?? null;

  // A PATCH doesn't carry the fields it isn't changing, so the "phone or email"
  // rule can't be checked on the input alone — it's the merged row that has to
  // satisfy it. `guardians_contactable` would reject this anyway; checking here
  // turns a constraint violation into a field-level 400.
  const mergedPhone = patch.phone_no !== undefined ? patch.phone_no : existing.phone_no;
  const mergedEmail = patch.email !== undefined ? patch.email : existing.email;

  if (!mergedPhone && !mergedEmail) {
    throw new ValidationError(
      'A guardian needs at least a phone number or an email address',
      [{ path: 'body.phone_no', message: 'Provide a phone number or an email address' }],
    );
  }

  const updated = await repository.updateGuardian(ctx, id, patch);

  if (!updated) {
    throw new NotFoundError('Guardian not found');
  }

  return updated;
}

export async function deleteGuardian(ctx: TenantContext, id: string): Promise<void> {
  await getGuardian(ctx, id);

  const deleted = await repository.softDeleteGuardian(ctx, id);

  if (!deleted) {
    throw new NotFoundError('Guardian not found');
  }
}
