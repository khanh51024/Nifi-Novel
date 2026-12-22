import { expect, it } from "vitest";
import { publicVitalsUrl } from "@/lib/utils/web-vitals-url";

it.each([
  ["https://nifi.example/truyen/a/chuong-2?p=5#p-5", "https://nifi.example/truyen/a/chuong-2"],
  ["https://nifi.example/tim-kiem?q=bi+mat", "https://nifi.example/tim-kiem"],
  ["https://nifi.example/", "https://nifi.example/"],
  ["https://nifi.example/menh-de", "https://nifi.example/menh-de"],
])("sends %s as %s", (raw, expected) => expect(publicVitalsUrl(raw)).toBe(expected));

it.each([
  "https://nifi.example/me/lich-su", "https://nifi.example/studio", "https://nifi.example/admin/nguoi-dung",
  "https://nifi.example/mod", "https://nifi.example/dat-lai-mat-khau?token_hash=x", "https://nifi.example/xac-minh-mfa", "sai",
])("never reports %s", (raw) => expect(publicVitalsUrl(raw)).toBeNull());
