import { WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionStore } from '../../../core/auth/session.store';
import { SidebarService } from '../../services/sidebar.service';
import { AppSidebarComponent } from './app-sidebar.component';

/**
 * The nav, and the one bug that made this file worth a spec.
 *
 * Submenu state used to be keyed by `$index` — `'main-4'` — built in two
 * places: the template's `let i = $index` and `setActiveMenuFromRoute`'s own
 * `forEach` index. That held only while both lists were constant. `Staff` is
 * admin-only and `isAdmin` flips **after** first render, when `GET /me` lands,
 * so the list genuinely grows underneath whatever submenu is already open. A
 * positional key does not re-derive: the same string would then point at the
 * next item along, with `subMenuHeights` sizing the wrong element.
 *
 * Every key is now `${section}-${NavItem.id}`, which is what makes filtering
 * the list safe at all.
 */
describe('AppSidebarComponent', () => {

  let isAdmin: WritableSignal<boolean>;

  function build() {
    TestBed.configureTestingModule({
      imports: [AppSidebarComponent],
      providers: [
        // Any URL resolves; these specs only care which one is current.
        provideRouter([{ path: '**', children: [] }]),
        { provide: SessionStore, useValue: { isAdmin } },
      ],
    });

    const fixture = TestBed.createComponent(AppSidebarComponent);
    fixture.detectChanges();
    return fixture;
  }

  /** Jumps every running CSS transition under `element` to its end state. */
  function settle(element: HTMLElement) {
    element.getAnimations({ subtree: true }).forEach((animation) => animation.finish());
  }

  beforeEach(() => {
    isAdmin = signal(false);
  });

  it('hides Staff from someone who is not an admin', () => {
    // Every route behind `/staff` is `requireAdmin`, so a visible entry would
    // be a link to a 403.
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names).not.toContain('Staff');
  });

  it('shows Staff to an admin, directly below Price list', () => {
    // Students, Attendance, Payments, then Price list were inserted above
    // Staff; this assertion named Branch, Students, Attendance, then Payments,
    // and moved each time rather than being deleted.
    isAdmin.set(true);
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names.indexOf('Staff')).toBe(names.indexOf('Price list') + 1);
  });

  it('shows Price list directly below Payments, to staff too', () => {
    // Staff read the price list and pick from it when charging a student.
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names.indexOf('Price list')).toBe(names.indexOf('Payments') + 1);
  });

  it('shows Payments directly below Attendance', () => {
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names.indexOf('Payments')).toBe(names.indexOf('Attendance') + 1);
  });

  it('shows Payments to someone who is not an admin', () => {
    // Roadmap D2: staff see the summary too, narrowed to their own branches by
    // the server.
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names).toContain('Payments');
  });

  it('shows Attendance directly below Students', () => {
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names.indexOf('Attendance')).toBe(names.indexOf('Students') + 1);
  });

  it('shows Attendance to someone who is not an admin', () => {
    // Checking students in is front-desk work, and the front desk is staff.
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names).toContain('Attendance');
  });

  it('shows Students directly below Branch', () => {
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names.indexOf('Students')).toBe(names.indexOf('Branch') + 1);
  });

  it('shows Students to someone who is not an admin', () => {
    // `studentRouter` carries no role gate — staff work with students every
    // day, and `applyScope` decides which ones. Hiding the entry would be a
    // client-side rule the server does not have.
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names).toContain('Students');
  });

  it('leaves no empty list item behind when Staff is hidden', () => {
    // Filtered out of the array rather than hidden with an `@if` inside a
    // rendered `<li>`, which would leave an empty item and a tab stop.
    const fixture = build();
    const rendered = (fixture.nativeElement as HTMLElement).querySelectorAll(
      'ul li',
    ).length;

    isAdmin.set(true);
    fixture.detectChanges();

    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll('ul li').length,
    ).toBe(rendered + 1);
  });

  it('keeps the same submenu open when the nav grows underneath it', () => {
    // The actual regression: open Forms *before* `GET /me` resolves, then let
    // it land. With positional keys the open key would now name Tables.
    const fixture = build();
    const sidebar = fixture.componentInstance;

    // Forms is hidden from the real nav, which now shows no submenus at all, but
    // only a submenu below Staff can be displaced when Staff appears.
    sidebar.navItems.find((nav) => nav.id === 'forms')!.hidden = false;

    sidebar.toggleSubmenu('main', 'forms');
    expect(sidebar.openSubmenu).toBe('main-forms');

    isAdmin.set(true);
    fixture.detectChanges();

    expect(sidebar.openSubmenu).toBe('main-forms');
    const stillOpen = sidebar.visibleNavItems.find(
      (nav) => `main-${nav.id}` === sidebar.openSubmenu,
    );
    expect(stillOpen?.name).toBe('Forms');
  });

  it('toggles a submenu closed on a second press', () => {
    const sidebar = build().componentInstance;

    sidebar.toggleSubmenu('main', 'tables');
    sidebar.toggleSubmenu('main', 'tables');

    expect(sidebar.openSubmenu).toBeNull();
  });

  it('keys the two nav groups apart', () => {
    // Both groups share `toggleSubmenu` and `setActiveMenuFromRoute`, which is
    // why `othersItems` carries ids too.
    const sidebar = build().componentInstance;

    sidebar.toggleSubmenu('others', 'charts');

    expect(sidebar.openSubmenu).toBe('others-charts');
  });

  it('gives every nav item a unique id', () => {
    // Keys are built from these; a duplicate would make two entries share one
    // open/closed state.
    const sidebar = build().componentInstance;
    const ids = [...sidebar.navItems, ...sidebar.othersItems].map((nav) => nav.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('renders none of the hidden TailAdmin demo entries, even for an admin', () => {
    // Those entries were the whole Others group, so its heading goes with them.
    isAdmin.set(true);
    const text = (build().nativeElement as HTMLElement).textContent;

    // Labels only render while expanded, so prove this is not passing on an
    // empty sidebar.
    expect(text).toContain('Staff');
    [
      'Forms',
      'Tables',
      'Pages',
      'Charts',
      'UI Elements',
      'Authentication',
      'Others',
      'Purchase Plan',
    ].forEach((hidden) => expect(text).not.toContain(hidden));
  });

  it('shows Dashboard as one link to the home route, with no Ecommerce submenu', () => {
    const sidebar = build().nativeElement as HTMLElement;

    expect(sidebar.querySelector('a.menu-item[href="/"]')?.textContent?.trim()).toBe('Dashboard');
    expect(sidebar.textContent).not.toContain('Ecommerce');
  });

  it('highlights Dashboard on the home route only', async () => {
    // `/` is a prefix of every URL, so a non-exact `routerLinkActive` would
    // leave Dashboard highlighted on every other screen.
    const fixture = build();
    const router = TestBed.inject(Router);
    const dashboard = (fixture.nativeElement as HTMLElement).querySelector('a.menu-item[href="/"]')!;

    await router.navigateByUrl('/');
    await fixture.whenStable();
    expect(dashboard.classList.contains('menu-item-active')).toBeTrue();

    await router.navigateByUrl('/students');
    await fixture.whenStable();
    expect(dashboard.classList.contains('menu-item-active')).toBeFalse();
  });

  it('keeps other entries highlighted on their child pages', async () => {
    // Why `exact` is only for `/` rather than for every entry.
    const fixture = build();
    const students = (fixture.nativeElement as HTMLElement).querySelector('a.menu-item[href="/students"]')!;

    await TestBed.inject(Router).navigateByUrl('/students/42');
    await fixture.whenStable();

    expect(students.classList.contains('menu-item-active')).toBeTrue();
  });

  it('shows the Tono wordmark instead of the template logo', () => {
    const home = (build().nativeElement as HTMLElement).querySelector('a[aria-label="Tono"]')!;

    expect(home.textContent?.trim()).toBe('Tono');
    expect(home.querySelector('img')).toBeNull();
  });

  it('reveals the rest of the wordmark with the sidebar instead of popping it in', () => {
    const fixture = build();
    const sidebar = fixture.nativeElement as HTMLElement;
    const service = TestBed.inject(SidebarService);
    const rest = sidebar.querySelector('[data-testid="wordmark-rest"]')!;
    const width = () => rest.getBoundingClientRect().width;
    const full = width();

    expect(full).toBeGreaterThan(0);
    // The `max-w-*` it opens to has to be wide enough not to clip the letters.
    expect(rest.scrollWidth).toBe(rest.clientWidth);

    service.setExpanded(false);
    fixture.detectChanges();
    settle(sidebar);
    expect(width()).toBe(0);

    service.setExpanded(true);
    fixture.detectChanges();
    // Still closed the instant after the click: the bug was the whole word
    // appearing here, in a sidebar that had not started to widen.
    expect(width()).toBeLessThan(1);

    settle(sidebar);
    expect(width()).toBeCloseTo(full, 1);
  });

  it('centres the wordmark on the sidebar, expanded and collapsed', () => {
    // Measured, because letter-spacing leaves blank space after the last letter
    // that a centred box would count as part of the text.
    const fixture = build();
    const sidebar = fixture.nativeElement as HTMLElement;
    const offCentre = () => {
      const aside = sidebar.querySelector('aside')!.getBoundingClientRect();
      const text = sidebar.querySelector('a[aria-label="Tono"] span')!;
      const box = text.getBoundingClientRect();
      const trailing = parseFloat(getComputedStyle(text).letterSpacing) || 0;

      return Math.abs(aside.left + aside.width / 2 - (box.left + (box.width - trailing) / 2));
    };

    expect(offCentre()).toBeLessThan(1);

    TestBed.inject(SidebarService).setExpanded(false);
    fixture.detectChanges();
    settle(sidebar);

    expect(offCentre()).toBeLessThan(1);
  });
});
