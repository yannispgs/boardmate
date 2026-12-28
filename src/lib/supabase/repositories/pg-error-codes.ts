// Postgres error codes surfaced by PostgREST, shared by the adapters that map
// them to typed domain errors.

/** A right missing for the row: a row-level policy refused the write. */
export const NOT_ALLOWED = "42501";

/** Unique constraint / index violation. */
export const UNIQUE_VIOLATION = "23505";

/** Foreign-key violation (e.g. on-delete-restrict). */
export const FK_VIOLATION = "23503";

// Application codes raised by the « Mon compte » SQL functions.

/** Revoking the session that makes the call. */
export const CURRENT_SESSION = "BMCUR";

/** Unknown id, or one that belongs to someone else. */
export const ACCOUNT_ITEM_NOT_FOUND = "BMNOF";

/** Saving a role that changed since it was read (Administration › Accès). */
export const ROLE_CHANGED = "BMROL";

// Application codes raised by the owner's SQL functions (Administration ›
// Connexions).

/** Blocking the owner's own account. */
export const OWNER_ACCOUNT_BLOCK = "BMOWB";

/** Blocking an IP one of Boardmate's servers uses (Administration › Incidents). */
export const SERVER_IP_BLOCK = "BMSRV";

/** Blocking an IP the owner is signed in from (Administration › Incidents). */
export const OWN_IP_BLOCK = "BMOWI";
