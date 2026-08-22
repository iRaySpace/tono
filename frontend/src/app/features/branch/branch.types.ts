/**
 * The branch wire contract, mirroring `backend/src/modules/branch/` field for
 * field. Names stay `snake_case` end to end: they *are* the contract, and a
 * camelCase mapping layer would be a second source of truth for no gain.
 *
 * A branch is not an address book entry. `profile_branches` makes it the
 * scoping unit for staff, so a row here decides what other people can see —
 * which is why every write is admin-only on the backend.
 */

/** One branch, as every endpoint returns it (`branch.types.ts` on the server). */
export interface Branch {
  id: string;
  organization_id: string;
  branch_name: string;
  phone_no: string | null;
  email: string | null;
  line_1: string;
  line_2: string | null;
  city_town: string;
  province: string;
  zip_code: string | null;
  country: string;
  created_at: string;
  updated_at: string;
}

/**
 * The body of `POST /branches`, mirroring `createBranchSchema`.
 *
 * That schema is `.strict()`: an unknown key is a 400, not a silently dropped
 * field. So this type is the exact set of keys that may be sent — nothing here
 * is decorative.
 *
 * **`country` is absent on purpose.** The server fills it from
 * `organization.default_country`, and this app cannot read that value: `GET /me`
 * returns a narrowed organization without it (`core/me/me.types.ts`). Guessing
 * would be actively harmful — `dialingCode()` matches a lowercased *full country
 * name* against a 16-entry map, so "PH" where the org holds "Philippines" misses,
 * returns `null`, and makes the server reject an otherwise valid local phone
 * number. Omitting the key is strictly better than sending a wrong one.
 *
 * `organization_id` is absent for a different reason: it comes off the bearer
 * token. A tenant id in a request body is the classic multi-tenant leak.
 */
export interface CreateBranchInput {
  branch_name: string;
  line_1: string;
  city_town: string;
  province: string;
  /**
   * Sent exactly as typed. The server normalizes to E.164 so that stored
   * numbers have one canonical form; a second normalizer here would mean two
   * answers to the same question.
   */
  phone_no?: string;
  email?: string;
  line_2?: string;
  zip_code?: string;
}

/**
 * The body of `PATCH /branches/:id` — `createBranchSchema.partial().strict()`
 * plus "at least one key", so an empty body is a 400 rather than a no-op.
 *
 * `null` is meaningful and distinct from absence: the server's `!== undefined`
 * checks read an omitted key as "leave it alone" and an explicit `null` as
 * "clear this column". Only the nullable columns accept it.
 */
export interface UpdateBranchInput {
  branch_name?: string;
  line_1?: string;
  city_town?: string;
  province?: string;
  phone_no?: string | null;
  email?: string | null;
  line_2?: string | null;
  zip_code?: string | null;
}

/**
 * `GET /branches` query, mirroring `branchQuerySchema`.
 *
 * `q` searches `branch_name` and `city_town` only, and the schema types it as
 * `z.string().min(1)` — so an empty search box must omit the parameter rather
 * than send `q=`. `BranchService.list` is what enforces that.
 */
export interface BranchQuery {
  page: number;
  limit: number;
  q?: string;
}
