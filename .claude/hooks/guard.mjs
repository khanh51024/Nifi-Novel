#!/usr/bin/env node
// PreToolUse guard: chặn lệnh nguy hiểm và truy cập file bí mật.
// Exit 2 + stderr => Claude Code chặn tool call và đưa lý do lại cho model.
import { readFileSync } from "node:fs";

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0); // không đọc được input thì không cản trở
}
const tool = input.tool_name ?? "";
const ti = input.tool_input ?? {};

const block = (why) => {
  process.stderr.write(`[guard] Bị chặn: ${why}. Xem docs/agent-plans/10-safety.md. Nếu thật sự cần, hãy hỏi người dùng tự chạy.\n`);
  process.exit(2);
};

// File bí mật (cho phép .env.example)
const SECRET_PATH = [
  /(^|[\\/])\.env(?!\.example$)(\.[\w.-]+)?$/i,
  /(^|[\\/])docs[\\/]key\.txt$/i,
  /\.(pem|key|p12|pfx)$/i,
  /(^|[\\/])\.codex[\\/]auth\.json$/i,
  /(^|[\\/])credentials(\.json)?$/i,
  /(^|[\\/])service[-_]?account.*\.json$/i,
];
const isSecretPath = (p) => typeof p === "string" && SECRET_PATH.some((re) => re.test(p.trim()));

if (["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].includes(tool)) {
  const p = ti.file_path ?? ti.notebook_path;
  if (isSecretPath(p)) block(`truy cập file bí mật (${p})`);
  process.exit(0);
}
if (tool === "Grep" || tool === "Glob") {
  if (isSecretPath(ti.path)) block(`tìm trong file bí mật (${ti.path})`);
  process.exit(0);
}
if (tool !== "Bash") process.exit(0);

const cmd = String(ti.command ?? "");
const RULES = [
  [/\bgit\s+push\b[^|;&]*(\s--force(?!-with-lease)\b|\s-f\b|\s--mirror\b|\s--delete\b|\s:\S)/, "git push --force/--delete"],
  [/\bgit\s+reset\s+--hard\b/, "git reset --hard (mất thay đổi)"],
  [/\bgit\s+clean\s+-[a-z]*f/i, "git clean -f (xóa file chưa track)"],
  [/\bgit\s+checkout\s+(--\s+)?\.(\s|$)/, "git checkout . (bỏ thay đổi)"],
  [/\bgit\s+restore\s+(--staged\s+)?\.(\s|$)/, "git restore . (bỏ thay đổi)"],
  [/\bgit\s+branch\s+-D\b/, "git branch -D"],
  [/\bgit\s+filter-(branch|repo)\b/, "viết lại lịch sử git"],
  [/\brm\s+-[a-z]*r[a-z]*\s+(-[a-z]+\s+)*(\/|~|\$HOME|\.\.?\/?(\s|$)|\*|[A-Za-z]:[\\/]?(\s|$))/i, "rm -r ở thư mục gốc/home/toàn bộ"],
  [/\b(del|rd|rmdir)\s+\/s\b/i, "xóa đệ quy kiểu Windows"],
  [/\bRemove-Item\b.*-Recurse/i, "Remove-Item -Recurse"],
  [/\bsupabase\s+(db\s+push|link|projects\s+delete|secrets\s+set)\b/, "thao tác Supabase remote"],
  [/\bsupabase\s+db\s+reset\b.*--(linked|db-url)/, "reset DB remote"],
  [/\bvercel\b.*(--prod|\bdeploy\b|\benv\s+(add|rm|pull)\b)/, "deploy/env Vercel"],
  [/\b(npm|pnpm|yarn)\s+publish\b/, "publish package"],
  [/\b(curl|wget|iwr|Invoke-WebRequest)\b[^|]*\|\s*(ba|z)?sh\b/i, "pipe script từ mạng vào shell"],
  [/--dangerously-bypass-approvals-and-sandbox|danger-full-access|--dangerously-skip-permissions|--yolo\b/, "tắt sandbox/approval của agent"],
  [/(^|[;&|]\s*)(printenv|env|set|Get-ChildItem\s+env:)\s*($|[;&|>])/i, "in toàn bộ biến môi trường"],
  [/\b(cat|type|head|tail|less|more|bat|Get-Content|gc|cp|copy|scp|base64|xxd|strings)\b[^;&|]*(\.env(?!\.example)\b|key\.txt|\.pem\b|auth\.json)/i, "đọc/sao chép file bí mật"],
  [/\bpsql\b(?![^;&|]*(localhost|127\.0\.0\.1|54322))[^;&|]*(-h|--host|postgres(ql)?:\/\/)/i, "psql tới DB không phải local"],
  [/\b(drop\s+(database|schema\s+public))\b/i, "DROP DATABASE/SCHEMA public"],
  [/\b(shutdown|format\s+[a-z]:|mkfs|diskpart)\b/i, "lệnh hệ thống nguy hiểm"],
];
for (const [re, why] of RULES) if (re.test(cmd)) block(why);
process.exit(0);
