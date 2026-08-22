import { WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionStore } from '../../../core/auth/session.store';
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
        provideRouter([]),
        { provide: SessionStore, useValue: { isAdmin } },
      ],
    });

    const fixture = TestBed.createComponent(AppSidebarComponent);
    fixture.detectChanges();
    return fixture;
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

  it('shows Staff to an admin, directly below Branch', () => {
    isAdmin.set(true);
    const names = build().componentInstance.visibleNavItems.map((nav) => nav.name);

    expect(names.indexOf('Staff')).toBe(names.indexOf('Branch') + 1);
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
});
