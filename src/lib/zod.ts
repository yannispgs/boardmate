import { z } from "zod";

// Zod compiles object schemas with `new Function` when it may, and finds out
// whether it may by trying once — which the Content-Security-Policy reports
// (and would block) as `eval` on every page. Its interpreted path is fast
// enough for the app's small objects, so the browser code skips the attempt.
// Modules reached from the browser import `z` from here, so the setting is in
// place before their schemas are built (Zod reads it then).
z.config({ jitless: true });

export { z };
