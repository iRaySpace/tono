import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap, tap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session.store';
import { ApiError } from '../../../core/http/api.types';
import { ModalComponent } from '../../../shared/components/ui/modal/modal.component';
import { validForLabel } from '../fee-format';
import { PriceItem } from '../fee.types';
import { formatMoney } from '../payment-format';
import { FeeService } from '../services/fee.service';
import { PriceItemModalComponent } from './components/price-item-modal/price-item-modal.component';

/** A school's price list fits one request; `MAX_LIMIT` is 100. */
const LIMIT = 100;

type Result = { ok: true; items: PriceItem[] } | { ok: false; error: unknown };

/**
 * `/price-list`: what the school charges (roadmap D6). Admins add, change,
 * archive and restore items; staff read the list, and pick from it when they
 * charge a student.
 *
 * The role decides which buttons show, never what can be done: the server's
 * `requireAdmin` is the boundary, and answers 403 to anyone else.
 *
 * Nothing is ever deleted. Charges point at their item, so an item that is no
 * longer sold is archived, and restoring it brings it back.
 */
@Component({
  selector: 'app-price-list',
  imports: [ModalComponent, PriceItemModalComponent],
  templateUrl: './price-list.page.html',
})
export class PriceListPage implements OnInit {

  private readonly fees = inject(FeeService);
  private readonly session = inject(SessionStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly isAdmin = computed(() => this.session.isAdmin());

  readonly items = signal<PriceItem[]>([]);
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  /** A 403 on the read: a staff account with no branches. */
  readonly notAssigned = signal(false);
  readonly notice = signal<string | null>(null);
  readonly showArchived = signal(false);

  readonly formOpen = signal(false);
  readonly editing = signal<PriceItem | null>(null);
  readonly archiving = signal<PriceItem | null>(null);
  readonly busy = signal(false);
  readonly actionError = signal<string | null>(null);

  readonly offered = computed(() => this.items().filter((item) => !item.archived_at).length);

  readonly rows = computed(() => {
    const locale = this.session.organization()?.locale ?? 'en-PH';
    return this.items().map((item) => ({
      item,
      archived: item.archived_at !== null,
      kind: item.kind === 'package' ? 'Lesson package' : 'Fee',
      price: formatMoney(item.price, item.currency, locale),
      lessons: item.kind === 'package' ? String(item.lessons) : '—',
      valid: validForLabel(item),
      charged:
        item.charge_count === 0
          ? 'Not yet'
          : `${item.charge_count} ${item.charge_count === 1 ? 'time' : 'times'}`,
    }));
  });

  private readonly requests = new Subject<boolean>();

  ngOnInit() {
    this.requests
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.errorMessage.set(null);
        }),
        switchMap((archived) =>
          this.fees.listItems({ page: 1, limit: LIMIT, include_archived: archived }).pipe(
            map((result): Result => ({ ok: true, items: result.items })),
            catchError((error: unknown) => of<Result>({ ok: false, error })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.settle(result));

    this.load();
  }

  onShowArchived(event: Event) {
    this.showArchived.set((event.target as HTMLInputElement).checked);
    this.load();
  }

  retry() {
    this.load();
  }

  openAdd() {
    this.notice.set(null);
    this.editing.set(null);
    this.formOpen.set(true);
  }

  openEdit(item: PriceItem) {
    this.notice.set(null);
    this.editing.set(item);
    this.formOpen.set(true);
  }

  onSaved(item: PriceItem) {
    const wasEdit = this.editing() !== null;
    this.formOpen.set(false);
    const locale = this.session.organization()?.locale ?? 'en-PH';
    this.notice.set(
      wasEdit
        ? `Saved ${item.name}. Charges already made keep the price they had.`
        : `Added ${item.name} at ${formatMoney(item.price, item.currency, locale)}. It is offered from now on when charging a student.`,
    );
    this.load();
  }

  askArchive(item: PriceItem) {
    this.notice.set(null);
    this.actionError.set(null);
    this.archiving.set(item);
  }

  closeArchive() {
    if (!this.busy()) this.archiving.set(null);
  }

  confirmArchive() {
    const item = this.archiving();
    if (!item || this.busy()) return;

    this.busy.set(true);
    this.fees.archiveItem(item.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.archiving.set(null);
        this.notice.set(`Archived ${item.name}. Charges already made are not affected.`);
        this.load();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.actionError.set(this.describe(error));
      },
    });
  }

  restore(item: PriceItem) {
    if (this.busy()) return;

    this.notice.set(null);
    this.busy.set(true);
    this.fees.restoreItem(item.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.notice.set(`Restored ${item.name}. It is offered again when charging a student.`);
        this.load();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.notice.set(null);
        this.errorMessage.set(this.describe(error));
      },
    });
  }

  /** The archive dialog's words, built here so the template stays plain. */
  archiveText(item: PriceItem): string {
    const count = item.charge_count;
    const charges =
      count === 0 ? '' : count === 1 ? 'The charge already made is not affected. ' : `The ${count} charges already made are not affected. `;
    return `It stops being offered when charging a student. ${charges}You can restore it from Show archived.`;
  }

  private load() {
    this.requests.next(this.showArchived());
  }

  private settle(result: Result) {
    this.loading.set(false);
    this.loaded.set(true);

    if (result.ok) {
      this.items.set(result.items);
      this.notAssigned.set(false);
      return;
    }

    this.items.set([]);
    if (result.error instanceof ApiError && result.error.status === 403) {
      this.notAssigned.set(true);
      return;
    }
    this.errorMessage.set(this.describe(result.error));
  }

  private describe(error: unknown): string {
    if (error instanceof ApiError) {
      if (error.status === 409) return 'Another item on the price list already has this name. Rename that one first.';
      if (error.status === 403) return 'Only admins change the price list.';
      return error.message;
    }
    return 'We could not reach the price list. Please try again.';
  }
}
