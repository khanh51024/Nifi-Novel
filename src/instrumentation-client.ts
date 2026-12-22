import { z } from "zod";

// Run before hydration so Zod skips its eval-based JIT probe under CSP.
z.config({ jitless: true });
