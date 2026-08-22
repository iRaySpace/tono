# components/app-header

The bar across the top of every screen inside `AppLayoutComponent`. It arrived
from TailAdmin with three things that were not true: a `⌘K` search box that
searched nothing, a user called **Musharof Chowdhury**, and a "Sign out" that
was a `routerLink` to `/signin`.

This is the first `components-` doc rather than a `features-` one, and that is
the honest label: there is no route, no service, no type and no backend call
here. Every piece it needs already existed and was already tested
(`core/auth/session.store.ts`, `core/auth/auth.service.ts`). The work was
deleting fiction and reading what was already in the store.

Four things are not obvious from the code: why the **profile id** seeds the
avatar, why sign-out is a **service call** and the old link was worse than
nothing, why **search was deleted rather than wired up**, and why the initials
fallback is **inline** instead of the shared avatar component.

## The shape

```
shared/layout/app-header/            the bar; owns the sidebar toggle only
shared/components/header/
├── notification-dropdown/           still template demo content
└── user-dropdown/                   ← everything here
    ├── user-dropdown.component.ts   4 computeds, 1 latch, 1 action
    ├── user-dropdown.component.html
    └── user-dropdown.component.spec.ts   12 cases
```

The header component itself now holds `isApplicationMenuOpen` and
`handleToggle()` and nothing else. Identity lives one level down in
`UserDropdownComponent`, which is where it belongs — the header does not read
`SessionStore` at all.

Nothing is stored. Every value is a `computed` over `SessionStore` signals, so a
sign-out in another tab or a `/me` that resolves late lands here with no
subscription of our own. The component has no `ngOnInit`.

## The avatar is seeded by the profile id

`https://i.pravatar.cc/150?u={profile.id}`, falling back to the Supabase user
id when `me()` has not answered.

The obvious seed is the email — it is what Gravatar takes and what every
tutorial does. It was rejected twice over. It puts a user's address in an
outbound URL to a third party on every page load, and it makes the avatar change
identity the day someone's email is corrected. The profile id does neither, and
pravatar cannot tell the difference.

There is a real profile picture nowhere in this product yet. This is a
placeholder that is at least *consistently yours*.

## `me()` is legitimately null here

This is the part that shapes every derivation. `unreachable` and `unprovisioned`
are both states where a person is signed in, inside this layout, with
`GET /me` never having answered — a backend outage puts every user there. So:

```
fullName:  "first last"  →  email local part  →  "Account"
avatar:    profile.id    →  auth user id
initials:  from fullName(), so an email-derived name still yields a letter
```

One name, used twice. The trigger showed only the first name to begin with,
which meant a second computed (`shortName`) whose only job was to throw half the
answer away. Both places now render `fullName()`; the trigger caps it with
`max-w-[12rem] truncate` so a long name shortens itself instead of pushing the
theme toggle and notification bell around.

Four of the twelve tests are that chain rather than the happy path. A blank
circle with a blank name next to it reads as a broken app; "ada" and an `A`
read as a person.

The email shown is the **Supabase login address**, not `profile.email`. The
profile's is a contact field an admin types on someone else's behalf and is
nullable; the session's is the credential they actually used, and it is present
whenever this header renders.

## `avatarFailed` is a one-way latch, on purpose

Blocked by an extension, offline, refused by CSP — indistinguishable from this
side, and all three end the same way, so there is one flag set by the image's
own `(error)` rather than three states.

It never resets. If pravatar fails once, the initials stay for the life of the
layout even if `me()` later resolves with a different seed. The alternative is
an `effect` watching the seed to clear the flag, which is more machinery than a
fallback for an unavailable third-party image earns. If someone later notices
their initials never turn back into an avatar without a reload, this is why.

The initials are rendered **inline**, not through `AvatarTextComponent`. That
component hardcodes `h-10 w-10` in its own template and the trigger avatar is
`h-11 w-11`; overriding a same-specificity Tailwind utility through a
`className` input is decided by stylesheet order, not by the call site. Widening
a component three other screens use, for a branch that only runs when an image
404s, is the worse trade.

## Sign out had to become a service call

The old markup was `<a routerLink="/signin">`. It navigated and **left the
Supabase session completely intact**, so `guestGuard` read a valid session on
arrival and sent the person back to the dashboard. The control looked like it
worked, did nothing, and the bounce read as a routing bug.

It is now a `<button>` calling `AuthService.signOut()`, and it navigates on
**both** branches — `next` and `error` — exactly like `set-password.page.ts`
does. The point of the button is leaving; a failed network call must not keep
someone in a session they have already walked away from. `signingOut` guards the
double click, and `closeDropdown()` fires immediately because the panel sits
inside `dropdownRef` and the outside-click handler will not close it.

The component never touches `supabase.auth.*`. It has no reason to know Supabase
exists.

It is also the only red thing in the panel — `text-error-600`, with the icon and
the hover state following it — and the divider that used to sit above it is
gone. The colour is doing the separating now, which is the more honest signal:
the rule the TailAdmin markup was reaching for is not "links above, actions
below" but "one of these ends your session and the other does not". A hairline
above a grey row said the first; red says the second.

## The search box was deleted, not wired up

It focused an input on `⌘K` and did nothing else — there was no search endpoint
to call and no decision about what it would even search across (branches?
staff?). Keeping it as scaffolding meant keeping a global `keydown` listener and
a `⌘K` chip that promise a feature nobody has specified.

When search is real it will need its own spec, and the markup is a `git show`
away.

## Two placeholders left standing deliberately

- **Account Settings** still points at `/profile`, which is still the TailAdmin
  demo page — the one that shows "Musharof Chowdhury" to a real signed-in user.
  It is the placeholder for a profile page that is planned. Do not delete the
  link to tidy up the inconsistency; the missing page is the thing to fix.
- **`notification-dropdown`** next to it is untouched template content. It was
  out of scope, not overlooked.

## One trap

`DropdownComponent.handleClickOutside` decides whether a click closes the panel
by reading `.closest('.dropdown-toggle')` off the event target. That class is on
the trigger `<button>` here. Restyle the trigger and drop the class, and
clicking it to close will re-open it instead — the outside-click handler closes
the panel and the click handler immediately toggles it back.
