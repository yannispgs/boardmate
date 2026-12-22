import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface LocalSupabaseEnv {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

let cached: LocalSupabaseEnv | null = null;

/**
 * Connection details for the LOCAL Supabase stack (`supabase start`) — never a
 * hosted project. Prefers explicit env vars (set by CI); otherwise falls back
 * to `supabase status` so the suite "just works" locally after `supabase start`.
 */
export function localSupabaseEnv(): LocalSupabaseEnv {
  if (cached) {
    return cached;
  }

  const url = process.env.SUPABASE_URL ?? process.env.API_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;
  if (url && anonKey && serviceRoleKey) {
    cached = { url, anonKey, serviceRoleKey };
    return cached;
  }

  let raw: string;
  try {
    // `supabase` is resolved through the developer's own PATH by design — this
    // runs on a dev machine or a CI runner, never in the shipped app.
    raw = execSync("supabase status -o env", { encoding: "utf8" }); // NOSONAR
  } catch {
    throw new Error(
      "Local Supabase is not running. Run `supabase start` before the " +
        "integration suite (`yarn test:integration`).",
    );
  }
  const get = (key: string) =>
    new RegExp(String.raw`^${key}="?([^"\n]+)"?`, "m").exec(raw)?.[1];
  const parsed = {
    url: get("API_URL"),
    anonKey: get("ANON_KEY"),
    serviceRoleKey: get("SERVICE_ROLE_KEY"),
  };
  if (!parsed.url || !parsed.anonKey || !parsed.serviceRoleKey) {
    throw new Error(
      "Could not parse connection details from `supabase status -o env`.",
    );
  }
  cached = parsed as LocalSupabaseEnv;
  return cached;
}

/**
 * The local stack's own key, `supabase/signing_keys.json` — the one Supabase
 * Auth trusts locally and in CI. Generated per machine by `yarn supabase:key`
 * and never committed, so read at runtime rather than imported: a static
 * import would break type-check and build wherever the file is absent.
 * Playwright loads this file too (as CommonJS); both it and Vitest provide
 * `__dirname`.
 */
function readLocalSigningKey(): string {
  const path = resolve(__dirname, "../../supabase/signing_keys.json");
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(
      `No local Supabase signing key at ${path}. Run \`yarn supabase:key\` ` +
        "(before `supabase start`) to create it.",
      { cause: error },
    );
  }
  const [key] = JSON.parse(raw) as unknown[];
  if (!key) {
    throw new Error(
      `${path} holds no key. Run \`yarn supabase:key\` to set it up.`,
    );
  }
  return JSON.stringify(key);
}

/**
 * The private JWK `/api/mcp` signs its internal token with — `MCP_SIGNING_KEY`
 * when set, else the local stack's own key (`supabase/signing_keys.json`). Set
 * into `MCP_SIGNING_KEY` when absent, so `verifyToken` signs in the tests as it
 * does on Vercel.
 */
export const signingKey: string =
  process.env.MCP_SIGNING_KEY ?? readLocalSigningKey();
process.env.MCP_SIGNING_KEY ??= signingKey;

/**
 * The secret the app's server presents to the login gate's RPCs — the local
 * stack's seeded test value, not a real secret. Set when absent so server code
 * called by the tests deposits passes as it does on Vercel.
 */
process.env.LOGIN_PASS_SECRET ??= "local-login-pass-secret";
