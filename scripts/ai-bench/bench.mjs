// P3-06: đo dịch qua API local (gateway thật). Không đọc khóa AI — server tự nạp từ .env.local.
// Dùng: node scripts/ai-bench/bench.mjs <baseUrl> <slug:number> [...]
// In mỗi chương một dòng JSON: thời gian tới đoạn đầu, tổng thời gian, số lượt POST, số đoạn, lỗi.
const [base, ...targets] = process.argv.slice(2);
if (!base || targets.length === 0) {
  console.error("usage: node bench.mjs <baseUrl> <slug:number> [...]");
  process.exit(2);
}
const origin = { Origin: base };
let cookie = "";
const headers = (extra = {}) => ({ ...origin, ...(cookie ? { cookie } : {}), ...extra });

const signIn = await fetch(`${base}/api/v1/auth/sign-in`, {
  method: "POST",
  headers: headers({ "content-type": "application/json" }),
  body: JSON.stringify({ email: "seed-reader@example.test", password: "NifiSeed-local-2026!" }),
});
cookie = (signIn.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
if (!signIn.ok || !cookie) throw new Error(`sign-in failed: ${signIn.status}`);

async function readEvents(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer));
}

for (const target of targets) {
  const [slug, number] = target.split(":");
  const chapter = await (await fetch(`${base}/api/v1/novels/${slug}/chapters/${number}`, { headers: headers() })).json();
  const chapterId = chapter.chapter?.id;
  if (!chapterId) throw new Error(`chapter not found: ${target}`);

  const started = performance.now();
  const result = { target, firstParagraphMs: null, totalMs: null, posts: 0, paragraphs: 0, partials: 0, status: null, error: null };
  let translationId = null;
  while (result.posts < 12) {
    result.posts++;
    const response = await fetch(`${base}/api/v1/chapters/${chapterId}/translations`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ translationId, force: false }),
    });
    if (!response.ok) {
      result.error = `${response.status} ${(await response.json().catch(() => ({}))).code ?? ""}`.trim();
      break;
    }
    let next = null;
    await readEvents(response, (event) => {
      if (event.translationId) translationId = event.translationId;
      if (event.type === "paragraph") {
        result.paragraphs++;
        result.firstParagraphMs ??= Math.round(performance.now() - started);
      } else if (event.type === "partial") {
        result.partials++;
        next = "continue";
      } else if (event.type === "done") {
        next = "done";
      } else if (event.type === "error") {
        result.error = event.code;
        next = "error";
      }
    });
    if (next !== "continue") {
      result.status = next ?? "ended";
      break;
    }
  }
  result.totalMs = Math.round(performance.now() - started);
  console.log(JSON.stringify(result));
}
