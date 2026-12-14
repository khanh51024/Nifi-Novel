import "server-only";

import type { AiProvider } from "./types";

const cooldownMs = 5 * 60_000;
type State = { failures: number; openUntil?: number; probing?: boolean };
type Outcome = "success" | "failure" | "neutral";
type ModelKey = `${AiProvider}:${string}`;

export class CircuitBreaker {
  private readonly states = new Map<ModelKey, State>();

  constructor(private readonly now = Date.now) {}

  isCoolingDown(key: ModelKey): boolean {
    return (this.states.get(key)?.openUntil ?? -Infinity) > this.now();
  }

  acquire(key: ModelKey, threshold: number): ((outcome: Outcome) => void) | undefined {
    const state = this.states.get(key) ?? { failures: 0 };
    if (state.openUntil !== undefined) {
      if (this.isCoolingDown(key) || state.probing) return undefined;
      state.probing = true;
    }
    this.states.set(key, state);

    return (outcome) => {
      // Completions from calls started before opening the breaker cannot change its new state.
      if (this.states.get(key) !== state) return;
      state.probing = false;
      if (outcome === "success") {
        if (state.openUntil !== undefined) this.states.delete(key);
        else state.failures = 0;
      }
      if (outcome === "failure" && (state.openUntil !== undefined || ++state.failures >= threshold)) {
        this.states.set(key, { failures: 0, openUntil: this.now() + cooldownMs });
      }
    };
  }
}
