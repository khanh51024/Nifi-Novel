import "server-only";

import type { AiProvider } from "./types";

const cooldownMs = 5 * 60_000;
type State = { failures: number; openUntil?: number; probing?: boolean };
type Outcome = "success" | "failure" | "neutral";

export class CircuitBreaker {
  private readonly states = new Map<AiProvider, State>();

  constructor(private readonly now = Date.now) {}

  isCoolingDown(provider: AiProvider): boolean {
    return (this.states.get(provider)?.openUntil ?? -Infinity) > this.now();
  }

  acquire(provider: AiProvider, threshold: number): ((outcome: Outcome) => void) | undefined {
    const state = this.states.get(provider) ?? { failures: 0 };
    if (state.openUntil !== undefined) {
      if (this.isCoolingDown(provider) || state.probing) return undefined;
      state.probing = true;
    }
    this.states.set(provider, state);

    return (outcome) => {
      // Completions from calls started before opening the breaker cannot change its new state.
      if (this.states.get(provider) !== state) return;
      state.probing = false;
      if (outcome === "success") {
        if (state.openUntil !== undefined) this.states.delete(provider);
        else state.failures = 0;
      }
      if (outcome === "failure" && (state.openUntil !== undefined || ++state.failures >= threshold)) {
        this.states.set(provider, { failures: 0, openUntil: this.now() + cooldownMs });
      }
    };
  }
}
