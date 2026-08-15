/**
 * Slug derivation, moved out of `slugify()` / `next_available_slug()` in SQL.
 *
 * Slugs are user-visible identifiers, so they are always derived server-side
 * from the school's name. Accepting one from the request would make squatting
 * them free.
 *
 * Everything here is pure: the candidate list comes from the caller. The
 * repository does the one query, this decides the answer, and the unique index
 * on `organizations.slug` is still what settles a race.
 */

/** Handles that would collide with our own routes or subdomains. */
const RESERVED_SLUGS = new Set([
  'api',
  'www',
  'admin',
  'app',
  'auth',
  'dashboard',
  'help',
  'internal',
  'login',
  'mail',
  'platform',
  'signup',
  'static',
  'status',
  'support',
]);

/** A name of nothing but punctuation slugifies to an empty string. */
const FALLBACK_BASE = 'school';

export function slugify(text: string | null | undefined): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

/** The base every candidate for `name` is built from. */
export function slugBase(name: string): string {
  return slugify(name) || FALLBACK_BASE;
}

/**
 * The first free slug for `name`: the slugified name, or that name with a
 * numeric suffix.
 *
 * `taken` is whatever the caller found already in use — only slugs sharing the
 * base matter, so the query behind it stays a single prefix match. Advisory
 * only: two schools registering the same name in the same instant both compute
 * the same candidate, and the unique index rejects one of them.
 */
export function nextAvailableSlug(name: string, taken: Iterable<string>): string {
  const base = slugBase(name);
  const used = new Set(taken);

  let slug = base;
  let attempt = 1;

  while (isReservedSlug(slug) || used.has(slug)) {
    attempt += 1;
    slug = `${base}-${attempt}`;
  }

  return slug;
}
