import "server-only";

import { createHash } from "node:crypto";

const zero = BigInt(0);
const one = BigInt(1);
const fnvOffset = BigInt("0xcbf29ce484222325");
const fnvPrime = BigInt("0x100000001b3");
const mixFirst = BigInt("0xbf58476d1ce4e5b9");
const mixSecond = BigInt("0x94d049bb133111eb");
const shiftFirst = BigInt(30);
const shiftSecond = BigInt(27);
const shiftFinal = BigInt(31);

function fnv64(token: string): bigint {
  let hash = fnvOffset;
  for (const byte of Buffer.from(token, "utf8")) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * fnvPrime);
  }
  return hash;
}

export function simhash(content: string): bigint {
  const counts = new Map<string, number>();
  const normalized = content.toLowerCase().normalize("NFC");
  const count = (token: string) => counts.set(token, (counts.get(token) ?? 0) + 1);

  // Han runs use character bigrams; Latin words in mixed-language text retain word boundaries.
  for (const [token] of normalized.matchAll(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu)) {
    if (!/^\p{Script=Han}/u.test(token)) {
      count(token);
      continue;
    }
    const characters = [...token];
    if (characters.length === 1) count(token);
    for (let index = 1; index < characters.length; index++) {
      count(characters[index - 1] + characters[index]);
    }
  }

  const weights = new Int32Array(64);
  for (const [token, frequency] of counts) {
    // FNV-1a is stable; the finalizer disperses correlated bits from similar short tokens.
    let hash = fnv64(token);
    hash = BigInt.asUintN(64, (hash ^ (hash >> shiftFirst)) * mixFirst);
    hash = BigInt.asUintN(64, (hash ^ (hash >> shiftSecond)) * mixSecond);
    hash ^= hash >> shiftFinal;
    for (let bit = 0; bit < 64; bit++, hash >>= one) {
      weights[bit] += (hash & one) === one ? frequency : -frequency;
    }
  }

  let fingerprint = zero;
  for (let bit = 63; bit >= 0; bit--) {
    fingerprint = (fingerprint << one) | (weights[bit] > 0 ? one : zero);
  }
  return fingerprint;
}

export function chapterFingerprint(content: string) {
  return {
    content_hash: createHash("sha256").update(content, "utf8").digest("hex"),
    simhash: BigInt.asIntN(64, simhash(content)).toString(),
  };
}
