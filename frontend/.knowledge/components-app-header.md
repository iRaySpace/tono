# components/app-header

**Purpose:** The top bar of every signed-in screen inside `AppLayoutComponent`. Renders the real identity from `SessionStore` (name, email, avatar), the sidebar toggle, and the only links to Account Settings and sign-out.

## Files
- `src/app/shared/layout/app-header/app-header.component.ts` — the bar; owns `isApplicationMenuOpen` + `handleToggle()` only
- `src/app/shared/layout/app-header/app-header.component.html` — bar markup; does not read `SessionStore`
- `src/app/shared/components/header/user-dropdown/user-dropdown.component.ts` — 4 computeds, 1 latch, 1 action
- `src/app/shared/components/header/user-dropdown/user-dropdown.component.html` — trigger + panel
- `src/app/shared/components/header/user-dropdown/user-dropdown.component.spec.ts` — 12 cases; 4 cover the null-`me()` chain
- `src/app/shared/components/header/notification-dropdown/notification-dropdown.component.ts` — untouched TailAdmin demo content

## Entry points
- `UserDropdownComponent` — identity + sign-out; rendered by `app-header.component.html`
- `fullName()` / `initials()` / `avatarUrl()` / `loginEmail()` — computeds over `SessionStore`; no `ngOnInit`, nothing stored
- `signOut()` — calls `AuthService.signOut()`, navigates to `/signin` on both branches

## Dependencies
- Internal: `core/auth/session.store.ts` (`session()`, `me()`), `core/auth/auth.service.ts` (`signOut()`), `shared/components/ui/dropdown`
- External: `i.pravatar.cc` for the placeholder avatar image

## How it connects
- `AppLayoutComponent` renders the header on every route inside it
- The header owns the sidebar toggle; identity lives one level down in `UserDropdownComponent`
- `Account Settings` in this dropdown is the **sole** route to `/account-settings` — the sidebar's `User Profile` entry was removed
- Sign-out goes through `AuthService`; the component never touches `supabase.auth.*`

## Gotchas
- Avatar is seeded by `profile.id` (fallback: Supabase user id), never email — keeps the address out of a third-party URL and survives an address change.
- `me()` is legitimately `null` here: `unreachable` and `unprovisioned` both render this layout. Name falls back `first last` → email local part → `Account`; initials derive from `fullName()` so an email-derived name still yields a letter.
- The email shown is the **Supabase login address**, not `profile.email` — the latter is a nullable contact field an admin types.
- `avatarFailed` is a one-way latch set by the image's own `(error)`. It never resets, so initials persist for the life of the layout even if `me()` later resolves. Deliberate: an `effect` watching the seed costs more than a third-party image fallback earns.
- Initials render **inline**, not via `AvatarTextComponent` — that component hardcodes `h-10 w-10` and the trigger is `h-11 w-11`; a same-specificity Tailwind override is decided by stylesheet order.
- Sign-out used to be `<a routerLink="/signin">`, which left the Supabase session intact and let `guestGuard` bounce the person back to the dashboard. It must stay a service call.
- Sign-out is the only `text-error-600` item and the divider above it was removed — colour carries the "this ends your session" signal.
- `DropdownComponent.handleClickOutside` reads `.closest('.dropdown-toggle')` off the event target. Restyle the trigger and drop that class, and clicking to close re-opens the panel instead.
- The `⌘K` search box was deleted, not wired — no search endpoint and no decision on what it would search. Markup is a `git show` away.
- `notification-dropdown` is template demo content left standing on purpose, out of scope.

## Related
- [features-account-settings.md](./features-account-settings.md) — the screen this dropdown is the only entry to; copies the avatar logic
