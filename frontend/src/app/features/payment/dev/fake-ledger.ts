import { inject } from '@angular/core';
import { SessionStore } from '../../../core/auth/session.store';
import { Charge, PriceItem } from '../fee.types';
import { Payment } from '../payment.types';

/**
 * **Development only.** The money the payments fake keeps, one ledger per
 * school: payments and charges by student, and the price list.
 *
 * Kept in `localStorage` under `tono.fakePayments.<organization id>`, so a
 * reload keeps them and a balance or a summary has history to work from.
 * Delete that key (devtools, Application) to start a school from nothing.
 */

/**
 * One payment as kept. The branch rides along beside it, as the real join
 * through `student_branches` would supply it, so staff scoping and the
 * summary work without asking the backend again.
 */
export interface StoredPayment {
  payment: Payment;
  branchId: string;
  /** Stands in for `created_at` as the tiebreak, without millisecond ties. */
  seq: number;
}

/**
 * One charge as kept, with its branch, like a payment. Its lesson counts are
 * never kept: they are worked out from attendance on every read.
 */
export interface StoredCharge {
  charge: Charge;
  branchId: string;
  seq: number;
}

/** One school's money, and the counter that orders what is added to it. */
export interface Ledger {
  organizationId: string;
  payments: Record<string, StoredPayment[]>;
  charges: Record<string, StoredCharge[]>;
  priceItems: PriceItem[];
  sequence: number;
  /** Sample data was put in once (`fakePaymentsSample`); never again for this school. */
  sampled: boolean;
}

const STORAGE_PREFIX = 'tono.fakePayments.';

/**
 * Bumped when `Ledger` changes shape. Version 1 held payments alone, under
 * `students`; it still loads, with no charges and an empty price list.
 */
const STORAGE_VERSION = 2;

/** Each school's ledger, read from `localStorage` once, then written back on every change. */
const ledgers = new Map<string, Ledger>();

/**
 * The signed-in school's ledger. Calls `inject()`, so every route takes it
 * before its first asynchronous step.
 */
export function ledger(): Ledger {
  const organizationId = inject(SessionStore).me()?.profile.organization_id ?? 'none';
  let found = ledgers.get(organizationId);
  if (!found) {
    found = loadLedger(organizationId);
    ledgers.set(organizationId, found);
  }
  return found;
}

export function saveLedger(book: Ledger): void {
  try {
    localStorage.setItem(
      STORAGE_PREFIX + book.organizationId,
      JSON.stringify({
        v: STORAGE_VERSION,
        payments: book.payments,
        charges: book.charges,
        priceItems: book.priceItems,
        sequence: book.sequence,
        sampled: book.sampled,
      }),
    );
  } catch {
    // Full or blocked: everything still works until the next reload.
  }
}

/** For specs: every school starts again from nothing, in memory and stored. */
export function resetLedgers(): void {
  ledgers.clear();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(STORAGE_PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // No storage to clear.
  }
}

function loadLedger(organizationId: string): Ledger {
  const empty: Ledger = { organizationId, payments: {}, charges: {}, priceItems: [], sequence: 0, sampled: false };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_PREFIX + organizationId) ?? 'null');
    if (saved?.v === 1) {
      // Payments already recorded by hand count as data: no sample over them.
      return { ...empty, payments: saved.students ?? {}, sequence: saved.sequence ?? 0, sampled: true };
    }
    if (saved?.v !== STORAGE_VERSION) return empty;
    return {
      organizationId,
      payments: saved.payments ?? {},
      charges: saved.charges ?? {},
      priceItems: saved.priceItems ?? [],
      sequence: saved.sequence ?? 0,
      sampled: saved.sampled ?? false,
    };
  } catch {
    // Blocked storage or a damaged entry: start empty and keep it in memory.
    return empty;
  }
}
