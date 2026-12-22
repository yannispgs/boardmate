import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Runs SQL as `postgres` inside the local stack's database container, for what
 * PostgREST cannot reach: Vault, `net`, `auth` internals. Test setup and
 * assertions only. Returns psql's unaligned, tuples-only output, trimmed.
 *
 * The SQL goes through stdin, so no shell quoting is involved.
 *
 * Cron caution: `security-incidents` runs every minute on the local stack and
 * acts on any unprocessed incident older than 45 s (bans the account, blocks
 * the IP). Suites mark the incidents they create as processed, and clean their
 * blocked IPs. After a crashed run left rows behind: `supabase db reset` (then
 * `docker restart supabase_kong_boardmate`).
 */
export function localSql(sql: string): string {
  // `docker` is resolved through the developer's own PATH by design — this
  // runs on a dev machine or a CI runner, never in the shipped app.
  return execFileSync(
    "docker", // NOSONAR
    [
      "exec",
      "-i",
      dbContainer(),
      "psql",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-t",
      "-A",
    ],
    { input: sql, encoding: "utf8" },
  ).trim();
}

let container: string | undefined;

/** `supabase_db_<project_id>`, the name the Supabase CLI gives it. */
export function dbContainer(): string {
  if (!container) {
    const config = readFileSync(
      join(process.cwd(), "supabase", "config.toml"),
      "utf8",
    );
    const projectId = /^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1];
    if (!projectId) {
      throw new Error("project_id not found in supabase/config.toml");
    }
    container = `supabase_db_${projectId}`;
  }

  return container;
}
