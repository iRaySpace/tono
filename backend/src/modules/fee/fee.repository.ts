import { randomUUID } from 'node:crypto';
import { ConflictError } from '../../common/errors.js';
import { branchScope } from '../../common/scope.js';
import type { TenantContext } from '../../common/tenant.js';
import { toRange, type PageParams, type Paginated } from '../../common/pagination.js';
import type { ChargeRecord, PriceItem } from './fee.types.js';

/*
 * **In memory, until these have tables.** The price list and charges live in
 * this process, so a restart loses them, and `routes.ts` keeps these routes out
 * of production for that reason. Nothing above this file knows.
 *
 * The rules a database would enforce (a unique name, a void that happens once)
 * are done here in one synchronous step, so requests cannot interleave between
 * the check and the write.
 */

type StoredItem = Omit<PriceItem, 'charge_count'>;

/** A charge as kept. The branch stands in for the join through `student_branches`. */
export type StoredCharge = {
  charge: ChargeRecord;
  studentId: string;
  branchId: string;
};

const items = new Map<string, StoredItem>();

/** Insertion order is creation order, which decides which package is the oldest. */
const charges = new Map<string, StoredCharge>();

const NAME_TAKEN = 'Another item on the price list already has this name';

function chargesInOrganization(organizationId: string): StoredCharge[] {
  return [...charges.values()].filter(
    (row) => row.charge.organization_id === organizationId,
  );
}

function withCount(item: StoredItem): PriceItem {
  const chargeCount = chargesInOrganization(item.organization_id).filter(
    (row) => row.charge.price_item_id === item.id,
  ).length;

  return { ...item, charge_count: chargeCount };
}

function nameTaken(organizationId: string, name: string, exceptId: string | null) {
  const wanted = name.toLowerCase();

  return [...items.values()].some(
    (item) =>
      item.organization_id === organizationId &&
      !item.archived_at &&
      item.id !== exceptId &&
      item.name.toLowerCase() === wanted,
  );
}

function ownItem(ctx: TenantContext, id: string): StoredItem | null {
  const item = items.get(id);
  return item?.organization_id === ctx.organizationId ? item : null;
}

/** Packages first, then fees, each by name. */
export async function listPriceItems(
  ctx: TenantContext,
  options: { includeArchived: boolean },
  page: PageParams,
): Promise<Paginated<PriceItem>> {
  const matching = [...items.values()]
    .filter(
      (item) =>
        item.organization_id === ctx.organizationId &&
        (options.includeArchived || !item.archived_at),
    )
    .sort((a, b) =>
      a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'package' ? -1 : 1,
    );

  const { from, to } = toRange(page);

  return { rows: matching.slice(from, to + 1).map(withCount), total: matching.length };
}

export async function findPriceItem(
  ctx: TenantContext,
  id: string,
): Promise<PriceItem | null> {
  const item = ownItem(ctx, id);
  return item ? withCount(item) : null;
}

export type PriceItemValues = Pick<
  PriceItem,
  'kind' | 'name' | 'price' | 'currency' | 'lessons' | 'valid_for' | 'valid_unit'
>;

export async function insertPriceItem(
  ctx: TenantContext,
  values: PriceItemValues,
): Promise<PriceItem> {
  if (nameTaken(ctx.organizationId, values.name, null)) {
    throw new ConflictError(NAME_TAKEN);
  }

  const now = new Date().toISOString();
  const item: StoredItem = {
    ...values,
    id: randomUUID(),
    organization_id: ctx.organizationId,
    archived_at: null,
    created_at: now,
    updated_at: now,
  };

  items.set(item.id, item);
  return withCount(item);
}

/** Charges already made keep their own copy; only the list changes (roadmap D6). */
export async function updatePriceItem(
  ctx: TenantContext,
  id: string,
  values: PriceItemValues,
): Promise<PriceItem | null> {
  const current = ownItem(ctx, id);

  if (!current) return null;

  if (values.kind !== current.kind && withCount(current).charge_count > 0) {
    throw new ConflictError('This item has been charged, so its kind cannot change');
  }

  if (!current.archived_at && nameTaken(ctx.organizationId, values.name, id)) {
    throw new ConflictError(NAME_TAKEN);
  }

  const updated: StoredItem = {
    ...current,
    ...values,
    updated_at: new Date().toISOString(),
  };

  items.set(id, updated);
  return withCount(updated);
}

/** Idempotent both ways: archiving an archived item changes nothing. */
export async function setPriceItemArchived(
  ctx: TenantContext,
  id: string,
  archived: boolean,
): Promise<PriceItem | null> {
  const current = ownItem(ctx, id);

  if (!current) return null;
  if (Boolean(current.archived_at) === archived) return withCount(current);

  if (!archived && nameTaken(ctx.organizationId, current.name, id)) {
    throw new ConflictError(NAME_TAKEN);
  }

  const now = new Date().toISOString();
  const updated: StoredItem = {
    ...current,
    archived_at: archived ? now : null,
    updated_at: now,
  };

  items.set(id, updated);
  return withCount(updated);
}

/** Newest `charged_on` first, then the later-made first. Voided charges stay. */
export async function listCharges(
  ctx: TenantContext,
  studentId: string,
  page: PageParams,
): Promise<Paginated<ChargeRecord>> {
  const visible = branchScope(ctx);

  const matching = chargesInOrganization(ctx.organizationId)
    .filter((row) => row.studentId === studentId && visible(row.branchId))
    .reverse()
    .sort((a, b) => b.charge.charged_on.localeCompare(a.charge.charged_on));

  const { from, to } = toRange(page);

  return {
    rows: matching.slice(from, to + 1).map((row) => row.charge),
    total: matching.length,
  };
}

/** Organization-scoped only, so a branch the caller lacks is a 403 and not a 404. */
export async function findCharge(
  ctx: TenantContext,
  studentId: string,
  chargeId: string,
): Promise<StoredCharge | null> {
  const row = charges.get(chargeId);

  return row &&
    row.charge.organization_id === ctx.organizationId &&
    row.studentId === studentId
    ? row
    : null;
}

export type ChargeInsert = Omit<
  ChargeRecord,
  'id' | 'created_at' | 'voided_at' | 'voided_by' | 'voided_by_name' | 'void_reason'
> & { studentId: string; branchId: string };

export async function insertCharge(input: ChargeInsert): Promise<ChargeRecord> {
  const { studentId, branchId, ...values } = input;

  const charge: ChargeRecord = {
    ...values,
    id: randomUUID(),
    created_at: new Date().toISOString(),
    voided_at: null,
    voided_by: null,
    voided_by_name: null,
    void_reason: null,
  };

  charges.set(charge.id, { charge, studentId, branchId });
  return charge;
}

/** Voids the charge, or returns `null` if it was already void, in one step. */
export async function markChargeVoid(
  chargeId: string,
  voided: Pick<ChargeRecord, 'voided_by' | 'voided_by_name' | 'void_reason'>,
): Promise<ChargeRecord | null> {
  const row = charges.get(chargeId);

  if (!row || row.charge.voided_at) return null;

  row.charge = { ...row.charge, ...voided, voided_at: new Date().toISOString() };
  return row.charge;
}

/** Every charge at the school, voided ones too, oldest made first. */
export async function listAllCharges(ctx: TenantContext): Promise<ChargeRecord[]> {
  return chargesInOrganization(ctx.organizationId).map((row) => row.charge);
}

export function hasChargesOrItems(organizationId: string): boolean {
  return (
    chargesInOrganization(organizationId).length > 0 ||
    [...items.values()].some((item) => item.organization_id === organizationId)
  );
}
