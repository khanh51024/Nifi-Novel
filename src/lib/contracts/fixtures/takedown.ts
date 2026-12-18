import { z } from "zod";
import { modTakedownQuerySchema } from "../../schemas/takedown";
import { authorRequestSchema, modTakedownPageSchema, modTakedownSchema, myAuthorRequestSchema } from "../takedown";
import { communityFixtureId, communityFixtureTime, communityUserFixtures, paginateFixture } from "./community";
import { studioNovelFixtures } from "./studio";

export const modTakedownFixtures = ["open", "resolved", "dismissed", "open", "open"].map((status, index) => {
  const novel = index === 0 ? null : studioNovelFixtures[index];
  return modTakedownSchema.parse({
    id: communityFixtureId(3300 + index),
    name: `Người yêu cầu ${index + 1}`,
    email: `claimant${index + 1}@example.invalid`,
    url: `https://example.invalid/truyen/${novel?.slug ?? "chua-xac-dinh"}`,
    novel,
    description: "Tôi đề nghị kiểm tra quyền đăng tải tác phẩm tại đường dẫn đã cung cấp.",
    status,
    createdAt: communityFixtureTime(150 - index),
    handledAt: status === "open" ? null : communityFixtureTime(155),
    handledBy: status === "open" ? null : communityUserFixtures[2],
    note: status === "resolved" ? "Đã xác minh quyền tác giả." : status === "dismissed" ? "Chưa đủ căn cứ." : null,
    queueId: novel ? communityFixtureId(3350 + index) : null,
  });
});

export const authorRequestFixtures = ["pending", "approved", "rejected", "pending", "pending"].map((status, index) =>
  authorRequestSchema.parse({
    id: communityFixtureId(3400 + index),
    status,
    message: "Tôi muốn đăng các truyện ngắn do mình sáng tác và tham gia cộng đồng.",
    reason: status === "rejected" ? "Cần bổ sung thông tin về tác phẩm." : null,
    createdAt: communityFixtureTime(150 - index),
    decidedAt: status === "pending" ? null : communityFixtureTime(155),
  }),
);
export const myAuthorRequestFixture = myAuthorRequestSchema.parse(authorRequestFixtures[0]);

export function mockTakedowns(input: z.input<typeof modTakedownQuerySchema> = {}) {
  const query = modTakedownQuerySchema.parse(input);
  const items = modTakedownFixtures.filter(({ status }) => query.status === undefined || status === query.status);
  return modTakedownPageSchema.parse(paginateFixture(items, query));
}
