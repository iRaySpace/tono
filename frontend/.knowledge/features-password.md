# features/password

Where an account gets a credential. Two screens — `/set-password` and
`/forgot-password` — plus one member added to `SessionState`, which is where
almost all of the work actually is.

It exists because the staff invite shipped a one-way door.
`inviteUserByEmail` writes an `auth.users` row with **no password**. The person
clicks the emailed link, Supabase turns the fragment into a session, `GET /me`
answers with the profile the admin already wrote, `SessionStore` settles on
`ready`, and `appGuard` puts them on the dashboard. They never chose a
credential, and when that session expired they could not sign in — and
`/forgot-password`, linked from the sign-in form since sign-in shipped, was a
404.

Five things here are not obvious from the code: there is **no `/accept-invite`
route** and that is the design, the gate asks **"were you invited"** rather than
"do you have a password" — and the difference was a real bug — the
flow is read from a **query param and never the fragment**, the success path
**must** call `refreshMe()`, and the whole feature turns on **one line in a
union type**.

## The gate is a session state, not a guard

`SessionState` gained `needs_password`. That is the feature; everything else is
a form.

`destinationFor` switches exhaustively on that type, so adding the member broke
the compile until the destination was written — and once it was, `appGuard` and
`guestGuard` forwarded correctly with **no edit at all**. Only `authGuard`
changed, and only to add the state to its admit-list, because `/set-password`
sits behind it.

The alternative — a `passwordGuard` reading the flag beside the state machine —
would have been a second opinion about where someone belongs, which is exactly
what `destinations.ts`' header comment exists to prevent.

**Precedence is the part worth re-reading.** `withPasswordState` overrides only
`ready` and `unprovisioned`. It leaves three alone:

| State | Why it wins |
| --- | --- |
| `unverified` | proving you own the address comes before choosing a password for it |
| `revoked` | offering a deactivated person a password screen promises something the backend will not honour |
| `unreachable` | it means we learned nothing; guessing from it is the mistake `stateFromMeFailure` documents at length |

Both `withPasswordState` and `passwordSetOf` are pure and exported for the same
reason `isAdminRole` is: constructing `SessionStore` injects `SUPABASE` and
starts listening to auth events, and these six branches are what decide whether
this feature ever hurts somebody.

## There is no `/accept-invite`, and that is better

The invite call passes no `redirectTo`, so the link's destination is the
project's Site URL — `/` — carrying nothing of ours. Adding a landing route
would have meant a backend change; the state does the job instead.

It also does a job a landing route could not. A landing route catches the one
visit that follows the link. The state catches someone who closed the tab
before setting a password and came back three days later, and someone who signs
in on a second device, and someone who deep-links to `/staff`. Same forwarding
every time.

The cost is recorded in `SPEC.md` §2: one Site URL cannot serve dev and prod at
once. Additional Redirect URLs do not help, because they allowlist an explicit
`redirectTo` and there isn't one. Recovery is unaffected — it is
client-initiated, so it carries its own.

## The question is "were you invited", not "do you have a password"

Supabase exposes no "has a password" field. `identities[0].provider` is `email`
for an invited user too, and `last_sign_in_at` is stamped by the invite link
itself. The first version of this feature inferred the answer instead: it wrote
`user_metadata.password_set` and read its **absence** as "ask".

That was wrong twice, and the second way is the one that got noticed.

- It asked every account that predated the flag.
- **It asked accounts that had just proved they had a password.**
  `AuthService.signIn` stamps the flag fire-and-forget; Supabase fires
  `SIGNED_IN` with the session it already issued, so `SessionStore` resolved
  from a user whose `user_metadata` was still empty. An admin signing in with
  the correct password was sent to `/set-password`. Awaiting the stamp would
  have hidden it behind a network round-trip on every sign-in rather than
  fixing it — the inference was the problem, not its timing.

`needsPasswordOf` now leads with a **positive** signal: `user.invited_at`, which
`admin.inviteUserByEmail` stamps and nothing else does. No `invited_at`, no
question — which is the honest reading, because the staff invite is the only way
this app knows of for an account to exist without a password. `password_set`
still runs second, to stop asking an invited person who has already been through
the screen.

`user_metadata` is writable by whoever owns the session, so neither half is a
security boundary. Anyone can set the flag on themselves from a console, and
that is fine: it decides which *screen* someone sees, never what they may do.
Every authorization decision is still the backend's, on `role` and `branch_ids`.
Forging it buys a dashboard you already had access to and a password you still
do not have.

The flag is written in exactly one place that matters — `updatePassword` — plus
one repair: `signIn` stamps it for an **invited** account whose original write
failed, since signing in with a password proves there is one. `signUp` writes
nothing; it used to, and that line became dead the moment `invited_at` led the
check.

There is also no deploy-time population any more. The earlier design asked
anyone holding a live session when this shipped; gating on `invited_at` means
nobody who signed themselves up is ever asked, at any point.

## `updateUser` fires an event that changes nothing

`SessionStore.apply` short-circuits when `identityOf()` is unchanged, and
`identityOf` is `${user.id}:${email_confirmed_at}`. Setting a password fires
`USER_UPDATED` with both unchanged, so the store keeps answering
`needs_password` and the person is bounced straight back to the form they just
finished.

`/set-password` calls `refreshMe()` on success, which passes `force: true`. The
other fix — widening the identity key to include the flag — would make every
unrelated metadata write re-run `GET /me`.

That call is also why the success view renders instead of navigating: the state
flips underneath it, and an effect-driven redirect would race its own success
message. The Continue button navigates, and it navigates via
`destinationFor(router, state())` rather than `/` — an account with no
organization is `unprovisioned` and belongs on `/onboarding`.

## The screen names the account, and offers to leave it

An invite link signs you in as whoever the admin typed into the roster. That is
a different situation from every other auth screen in this app, where the person
chose the address themselves — so `/set-password` renders "Signed in as …" on
**both** arrivals, with a "Not you? Log out" beside it. The recovery copy used
to be the only place the address appeared, inlined in a sentence; it moved into
its own strip because on the invite path it is the more important fact on the
page.

Sign-out navigates to `/signin` on **both** branches, success and failure, like
`/verify-email`'s does: the point of the button is leaving, and a failed network
call must not strand someone on a form for an account they have already
disowned.

It disappears once the password is set. By then "is this you?" is answered, and
the only useful control is the one that moves forward.

## The flow comes from a query param, never the fragment

`detectSessionInUrl: true` consumes and strips the URL fragment while the
Supabase client is being **constructed** — before any component exists. Code
that read `type=invite` out of `location.hash` would work when the dev server
was slow and fail when it was not.

So recovery passes `?flow=recovery` in its own `redirectTo`, and the invite —
which cannot carry a parameter — is the parameterless default. An unrecognised
value reads as an invite for the same reason.

## Where each error goes

`weak_password` and `same_password` render on the password field; everything
else goes in the banner.

`weak_password` is rendered **verbatim**. Supabase's policy lives in the
dashboard and can be stricter than the client's `minLength(8)`, which is
deliberately just the sign-up rule reused rather than a new policy invented
here. Rewording the server's message would state a rule the server does not
enforce.

A 401 gets its own treatment: "This link has expired. Request a new one." plus
a link to `/forgot-password`. Invite and recovery links are single-use and
time-limited, and an invite that sat in an inbox for a week is the normal way
to reach it — copy naming a remedy with no route to it is half a fix.

## `/forgot-password` must not answer differently

One confirmation for every address, known or unknown. Supabase already answers
success either way; rendering anything different would turn the form into an
account-existence oracle. The same rule keeps `signUp`'s banner and
`invalid_credentials`' copy vague, and it has its own test comparing the
rendered text for two addresses.

The rate limit is the only visible failure, and the button cools down for 60
seconds **after a failure too** — the most likely failure here *is* the rate
limit, and letting someone hammer the button only makes it worse. Same
reasoning as `/verify-email`'s resend.

## Departures from `SPEC.md`

- **No `components/password-form/`.** The spec sketched a shared form
  component; `/forgot-password` takes an email and `/set-password` takes two
  passwords, so there is nothing to share. The form lives in each page.
- **`same_password` and the expired-link copy landed in T1**, not in their own
  task — they are six lines in `toFailure`, and writing the tests for
  `updatePassword` reached them anyway.

## Open

- **Nothing here has run against a live backend or a real invite email.**
  Both checkpoints in `tasks/todo.md` are unticked. That includes every claim
  above about what the invite link actually does.
- **The Supabase Site URL has to be repointed to test an invite locally**, and
  put back afterwards. Nothing in the app can detect that it was left wrong.
- **Supabase's own password policy is unread.** If the dashboard requires more
  than 8 characters, the client and the server disagree until someone checks.
  The server's message reaches the person regardless, so this degrades to a
  second attempt rather than a dead end.
- `/set-password` is reachable but undiscoverable for someone who already has a
  password. A change-password entry point belongs on `/profile`, which is still
  the TailAdmin demo page.
- An invited person who sets a password, and whose flag write then fails, is
  asked again on their next visit. `signIn` repairs it, so this self-corrects
  after one sign-in. Nothing else does.

## Related

- `SPEC.md` — the contract this was built against; §2 records the Site URL
  decision and §11 the backend escape hatch
- `.knowledge/features-staff.md` — the invite that opened this hole
- `.knowledge/features-sign-in.md`, `.knowledge/features-onboarding.md` — the
  session-state and redirect patterns this reuses
