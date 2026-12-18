import { z } from "zod";

export const publicFeatureFlagsSchema = z.strictObject({
  maintenance: z.boolean(),
  giphy: z.boolean(),
});

export type PublicFeatureFlags = z.infer<typeof publicFeatureFlagsSchema>;
