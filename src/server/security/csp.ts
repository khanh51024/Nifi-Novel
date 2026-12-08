import "server-only";

import { randomBytes } from "node:crypto";
import { contentSecurityPolicy } from "./headers";

export function createNoncePolicy() {
  const nonce = randomBytes(16).toString("base64");
  return { nonce, policy: contentSecurityPolicy(nonce) };
}
