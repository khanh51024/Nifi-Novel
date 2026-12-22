import { z } from "zod";
import { adminStatsQuerySchema, adminUserQuerySchema, authorRequestQuerySchema, configUpdateInputSchema } from "../../schemas/admin";
import {
  adminAuthorRequestPageSchema, adminAuthorRequestSchema, adminConfigSchema, adminStatsSchema,
  adminUserPageSchema, adminUserSchema, bannedTermSchema,
  opsAlertsSchema,
} from "../admin";
import { communityFixtureId, communityFixtureTime, paginateFixture } from "./community";
import { authorRequestFixtures } from "./takedown";

const names = ["An", "Bình", "Chi", "Dương", "Giang", "Hà", "Hải", "Hạnh", "Huy", "Khánh", "Lan", "Minh", "Nam", "Quỳnh", "Thảo"];
export const adminUserFixtures = names.map((displayName, index) => {
  const username = `bandoc${index + 1}`;
  return adminUserSchema.parse({
    id: communityFixtureId(3500 + index),
    username, displayName,
    avatarUrl: null,
    email: `${username}@example.invalid`,
    createdAt: communityFixtureTime(30 - index),
    roles: index < 2 ? ["reader", "admin"] : index < 4 ? ["reader", "moderator"]
      : index < 8 ? ["reader", "author"] : ["reader"],
    trustLevel: index % 4,
    bannedUntil: index === 14 ? "infinity" : null,
    mutedUntil: index === 13 ? communityFixtureTime(300) : null,
    novelCount: index < 8 ? index : 0,
  });
});

export const adminAuthorRequestFixtures = authorRequestFixtures.map((request, index) =>
  adminAuthorRequestSchema.parse({ ...request, user: adminUserFixtures[index + 8] }),
);

const configExamples = [
  { key: "ai.providers.translate", value: ["gemini", "openrouter"], isPublic: false },
  { key: "ai.daily_budget_chars", value: 20_000_000, isPublic: false },
  { key: "quota.translate_chars.reader", value: 300_000, isPublic: true },
  { key: "feature.maintenance", value: false, isPublic: true },
  { key: "moderation.report_threshold", value: 3, isPublic: false },
];
export const adminConfigFixture = adminConfigSchema.parse({
  entries: configExamples.map((entry) => ({ ...configUpdateInputSchema.parse(entry), updatedAt: communityFixtureTime(60) })),
});

export const bannedTermFixtures = ["spam-mau", "quang-cao-mau", "link-rac-mau", "luu-y-01", "luu-y-02",
  "luu-y-03", "tu-khoa-khoa-01", "tu-khoa-khoa-02"].map((term, index) => bannedTermSchema.parse({
  id: index + 1, term, level: index < 3 || index >= 6 ? "block" : "review", matchType: "word",
  createdAt: communityFixtureTime(index),
}));

const statsStart = Date.UTC(2026, 10, 1);
const millisPerDay = 86_400_000;
const defaultRange = { from: "2026-11-01", to: "2026-11-30" };

export function mockAdminStats(input: z.input<typeof adminStatsQuerySchema> = defaultRange) {
  const range = adminStatsQuerySchema.parse(input);
  const days = Array.from({ length: (Date.parse(range.to) - Date.parse(range.from)) / millisPerDay + 1 }, (_, index) => {
    const date = new Date(Date.parse(range.from) + index * millisPerDay).toISOString().slice(0, 10);
    const day = (Date.parse(date) - statsStart) / millisPerDay;
    const active = day >= 0 && day < 30;
    return {
      date,
      novels: active ? day % 5 : 0,
      chapters: active ? day + 10 : 0,
      translations: active ? day * 2 : 0,
      aiCalls: active ? day * 3 + 5 : 0,
      aiChars: active ? day * 2000 : 0,
    };
  });
  return adminStatsSchema.parse({ range, days, queue: { pending: 13, manual: 4 }, db: { sizeBytes: 24_000_000, limitBytes: 500_000_000 } });
}

export const adminStatsFixture = mockAdminStats();

const openedAt = communityFixtureTime(60);
const alertDefaults = {
  severity: "warning",
  firstSeen: openedAt,
  lastSeen: openedAt,
  count: 1,
  acknowledgedAt: null,
  acknowledgedBy: null,
};
export const opsAlertsFixture = opsAlertsSchema.parse({
  items: [
    {
      ...alertDefaults,
      id: communityFixtureId(3600),
      kind: "manual_queue_backlog",
      details: { pendingCount: 58, limit: 50 },
    },
    {
      ...alertDefaults,
      id: communityFixtureId(3602),
      kind: "role_changed",
      details: {
        auditId: "42",
        action: "INSERT",
        role: "author",
        userId: adminUserFixtures[1].id,
        actorId: adminUserFixtures[0].id,
        changedAt: openedAt,
      },
    },
    {
      ...alertDefaults,
      id: communityFixtureId(3601),
      kind: "db_capacity",
      details: { sizeBytes: 410_000_000, limitBytes: 500_000_000 },
      acknowledgedAt: communityFixtureTime(65),
      acknowledgedBy: adminUserFixtures[0].id,
    },
  ],
});

export function mockAdminUsers(input: z.input<typeof adminUserQuerySchema> = {}) {
  const query = adminUserQuerySchema.parse(input);
  const search = query.q?.toLowerCase();
  const items = adminUserFixtures.filter(({ username, email, roles }) =>
    (query.role === undefined || roles.includes(query.role))
    && (search === undefined || username.toLowerCase().includes(search) || email.toLowerCase().includes(search)));
  return adminUserPageSchema.parse(paginateFixture(items, query));
}

export function mockAuthorRequests(input: z.input<typeof authorRequestQuerySchema> = {}) {
  const query = authorRequestQuerySchema.parse(input);
  const items = adminAuthorRequestFixtures.filter(({ status }) => status === query.status);
  return adminAuthorRequestPageSchema.parse(paginateFixture(items, query));
}
