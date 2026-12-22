import { config } from "zod/v4/core";

// Run before hydration so Zod skips its eval-based JIT probe under CSP.
config({ jitless: true });
