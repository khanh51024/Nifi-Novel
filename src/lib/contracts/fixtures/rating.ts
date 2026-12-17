import { z } from "zod";
import { ratingListQuerySchema } from "@/lib/schemas/rating";
import { ratingPageSchema, ratingSchema } from "../rating";
import {
  communityFixtureId, communityFixtureTime, communityNovelFixture, communityUserFixtures, paginateFixture,
} from "./community";

const reviews = [
  "Mở đầu rất cuốn, mình thích bối cảnh nhà ga.",
  "Chương hai hơi chậm nhưng đáng đọc tiếp.",
  null,
  "Đoạn cuối làm mình muốn đọc lại từ đầu.",
  "Bản dịch giữ được giọng riêng của các nhân vật.",
  null,
  "Mình thích cách các manh mối được hé lộ.",
  "Hy vọng sẽ sớm có chương mới.",
];

export const ratingFixtures = reviews.map((review, index) => ratingSchema.parse({
  id: communityFixtureId(501 + index),
  novelId: communityNovelFixture.id,
  user: {
    ...communityUserFixtures[1 + index % 2],
    id: communityFixtureId(110 + index),
    username: `ban_doc_${index + 1}`,
  },
  score: 3 + index % 3,
  review,
  moderationStatus: "approved",
  isMine: false,
  createdAt: communityFixtureTime(index),
  updatedAt: communityFixtureTime(index),
})).reverse();

export const myRatingFixture = ratingSchema.parse({
  id: communityFixtureId(509),
  novelId: communityNovelFixture.id,
  user: communityUserFixtures[0],
  score: 4,
  review: "Mình muốn biết ai gửi tấm vé.",
  moderationStatus: "pending",
  isMine: true,
  createdAt: communityFixtureTime(8),
  updatedAt: communityFixtureTime(8),
});

export function mockRatings(input: z.input<typeof ratingListQuerySchema> = {}) {
  const query = ratingListQuerySchema.parse(input);
  return ratingPageSchema.parse({ ...paginateFixture(ratingFixtures, query), mine: myRatingFixture });
}
