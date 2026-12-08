#!/usr/bin/env node
// SessionStart: đưa phần đầu STATUS.md vào ngữ cảnh (ngắn gọn) để phiên mới biết đang ở đâu.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const f = join(root, "docs", "agent-plans", "STATUS.md");
if (!existsSync(f)) process.exit(0);
const lines = readFileSync(f, "utf8").split("\n");
const end = lines.findIndex((l) => l.startsWith("<!-- END-SUMMARY -->"));
const head = lines.slice(0, end > 0 ? end : 40).join("\n");
process.stdout.write(`# Trạng thái dự án (docs/agent-plans/STATUS.md)\n${head}\n`);
