/**
 * Creates (or repairs) a platform admin — us: support and oversight across
 * tenants, belonging to no organization.
 *
 * This is a script rather than a row in `supabase/seed.sql` because a
 * `profiles` row needs a matching `auth.users` row, and hand-writing one in SQL
 * means reproducing Supabase's internal password format. The admin API does it
 * properly, and the same script then works against a hosted project, which a
 * seed file applied by `supabase db reset` never does.
 *
 * Idempotent: re-running against an existing email reuses the auth user, resets
 * the password when one is given, and moves the profile to `platform_admin`.
 *
 *   npm run seed:platform-admin -- --email you@example.com
 *   npm run seed:platform-admin -- --email you@example.com --password 'hunter2'
 *
 * Falls back to PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD, and invents a
 * password when neither names one — it is printed once and not recoverable
 * afterwards.
 */
import { randomBytes } from 'node:crypto';
import { db } from '../src/db/supabase.js';
import { closePool, pool } from '../src/db/pool.js';
import { ROLES } from '../src/common/roles.js';

type Args = {
  email: string;
  password: string;
  passwordWasGiven: boolean;
  firstName: string;
  lastName: string;
};

function parseArgs(argv: string[]): Args {
  const flags = new Map<string, string>();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token?.startsWith('--')) continue;

    const [name, inlineValue] = token.slice(2).split('=', 2);
    if (!name) continue;

    // Both `--email x` and `--email=x`, because npm's `--` passthrough makes
    // the second form the one people reach for.
    const value = inlineValue ?? argv[++i];
    if (value !== undefined) flags.set(name, value);
  }

  const email = (flags.get('email') ?? process.env.PLATFORM_ADMIN_EMAIL ?? '').trim();

  if (!email) {
    throw new Error(
      'An email is required: npm run seed:platform-admin -- --email you@example.com',
    );
  }

  const givenPassword = flags.get('password') ?? process.env.PLATFORM_ADMIN_PASSWORD;

  return {
    email: email.toLowerCase(),
    password: givenPassword || randomBytes(18).toString('base64url'),
    passwordWasGiven: Boolean(givenPassword),
    firstName: flags.get('first-name') ?? 'Platform',
    lastName: flags.get('last-name') ?? 'Admin',
  };
}

/**
 * `auth.users` is read over the direct connection rather than paged through
 * `listUsers`, which has no email filter — on a project with real accounts that
 * is a full scan to answer a one-row question.
 */
async function findAuthUserId(email: string): Promise<string | null> {
  const { rows } = await pool.query<{ id: string }>(
    'select id from auth.users where lower(email) = $1',
    [email],
  );

  return rows[0]?.id ?? null;
}

async function createAuthUser(email: string, password: string): Promise<string> {
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    // No inbox to click through locally, and a platform admin is not a signup
    // flow we want to exercise.
    email_confirm: true,
  });

  if (error || !data.user) {
    throw new Error(`Could not create auth user ${email}: ${error?.message}`);
  }

  return data.user.id;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  const existingUserId = await findAuthUserId(args.email);
  const userId = existingUserId ?? (await createAuthUser(args.email, args.password));

  if (existingUserId && args.passwordWasGiven) {
    const { error } = await db.auth.admin.updateUserById(existingUserId, {
      password: args.password,
    });

    if (error) throw new Error(`Could not reset the password: ${error.message}`);
  }

  // `profiles_org_matches_role` rejects a platform admin that still carries an
  // organization, so the two columns have to move in the same statement — which
  // is why this is an upsert of the whole row rather than a role update.
  const { error: profileError } = await db.from('profiles').upsert(
    {
      id: userId,
      organization_id: null,
      first_name: args.firstName,
      last_name: args.lastName,
      email: args.email,
      role: ROLES.PLATFORM_ADMIN,
      status: 'active',
    },
    { onConflict: 'id' },
  );

  if (profileError) {
    throw new Error(
      `Could not write the platform admin profile: ${profileError.message}`,
    );
  }

  console.log(`platform admin ${existingUserId ? 'updated' : 'created'}`);
  console.log(`  id:       ${userId}`);
  console.log(`  email:    ${args.email}`);

  if (!existingUserId || args.passwordWasGiven) {
    console.log(`  password: ${args.password}`);
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closePool();
}
