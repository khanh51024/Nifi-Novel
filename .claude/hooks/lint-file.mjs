#!/usr/bin/env node
// PostToolUse: chạy ESLint cho đúng file TS/JS vừa sửa. Chỉ báo khi có lỗi (exit 2 => Claude thấy và sửa).
// Giữ output ngắn để tiết kiệm token.
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, relative, isAbsolute } from "node:path";

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const file = input?.tool_input?.file_path;
if (!file || !/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file)) process.exit(0);
const rel = relative(root, isAbsolute(file) ? file : join(root, file)).replaceAll("\\", "/");
if (rel.startsWith("..") || /^(node_modules|\.next|\.claude|docs)\//.test(rel)) process.exit(0);

const eslint = join(root, "node_modules", "eslint", "bin", "eslint.js");
if (!existsSync(eslint) || !existsSync(join(root, rel))) process.exit(0);

const r = spawnSync(process.execPath, [eslint, "--cache", "--cache-location", "node_modules/.cache/eslint/", "--no-warn-ignored", "--max-warnings=0", rel], {
  cwd: root,
  encoding: "utf8",
  timeout: 60_000,
});
if (r.status === 0 || r.status === null) process.exit(0);
const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(0, 30).join("\n");
process.stderr.write(`[lint] ESLint báo lỗi trong ${rel} — hãy sửa:\n${out}\n`);
process.exit(2);
