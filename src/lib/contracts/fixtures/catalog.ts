import type { ChapterPayload, Genre, NovelCard, NovelDetail, TocItem } from "../catalog";
import { splitParagraphs } from "@/lib/utils/paragraphs";

const publishedAt = "2026-12-01T09:00:00Z";

export const genreFixtures: Genre[] = [
  { slug: "tien-hiep", name: "Tiên hiệp", description: null, sortOrder: 1 },
  { slug: "huyen-huyen", name: "Huyền huyễn", description: null, sortOrder: 2 },
  { slug: "do-thi", name: "Đô thị", description: null, sortOrder: 3 },
  { slug: "kiem-hiep", name: "Kiếm hiệp", description: null, sortOrder: 4 },
  { slug: "ngon-tinh", name: "Ngôn tình", description: null, sortOrder: 5 },
  { slug: "khoa-huyen", name: "Khoa huyễn", description: null, sortOrder: 6 },
  { slug: "lich-su", name: "Lịch sử", description: null, sortOrder: 7 },
  { slug: "dong-nhan", name: "Đồng nhân", description: null, sortOrder: 8 },
  { slug: "fantasy", name: "Fantasy", description: null, sortOrder: 9 },
  { slug: "litrpg", name: "LitRPG", description: null, sortOrder: 10 },
  { slug: "romance", name: "Lãng mạn", description: null, sortOrder: 11 },
  { slug: "trinh-tham", name: "Trinh thám", description: null, sortOrder: 12 },
  { slug: "kinh-di", name: "Kinh dị", description: null, sortOrder: 13 },
  { slug: "hai-huoc", name: "Hài hước", description: null, sortOrder: 14 },
  { slug: "hoc-duong", name: "Học đường", description: null, sortOrder: 15 },
  { slug: "xuyen-khong", name: "Xuyên không", description: null, sortOrder: 16 },
];

const stories = [
  { slug: "ga-cuoi-troi", title: "Ga cuối trời", titleOriginal: "The Far Station", sourceLang: "en", genres: ["khoa-huyen", "fantasy"], chapterCount: 300, cover: "#1e3a5f" },
  { slug: "bich-van-ky", title: "Bích Vân ký", titleOriginal: "碧云记", sourceLang: "zh", genres: ["tien-hiep", "kiem-hiep"], chapterCount: 24, cover: "#345746" },
  { slug: "nhung-ngay-mua-ben-song", title: "Những ngày mưa bên sông", titleOriginal: null, sourceLang: "vi", genres: ["do-thi", "romance"], chapterCount: 12, cover: "#734c60" },
  { slug: "den-tat-o-hem-sau", title: "Đèn tắt ở hẻm sâu", titleOriginal: null, sourceLang: "vi", genres: ["trinh-tham", "kinh-di"], chapterCount: 9, cover: "#3a3038", isMature: true },
  { slug: "so-tay-ke-giu-mua", title: "Sổ tay kẻ giữ mưa", titleOriginal: "The Rainkeeper's Notebook", sourceLang: "en", genres: ["fantasy", "litrpg"], chapterCount: 18, cover: null },
  { slug: "thu-tu-vien-tinh", title: "Những lá thư gửi từ viễn tinh vào ngày cuối cùng của mùa đông khi cả thành phố đã quên mất đường về nhà", titleOriginal: "Letters from the Far Star", sourceLang: "en", genres: ["khoa-huyen", "romance"], chapterCount: 6, cover: "#654535" },
  { slug: "quan-tra-nghin-nam", title: "Quán trà nghìn năm", titleOriginal: "千年茶馆", sourceLang: "zh", genres: ["lich-su", "xuyen-khong"], chapterCount: 32, cover: "#65492c" },
  { slug: "vuon-nho-tren-mai", title: "Vườn nhỏ trên mái", titleOriginal: null, sourceLang: "vi", genres: ["hoc-duong", "hai-huoc"], chapterCount: 0, cover: "#375c56" },
] satisfies (Pick<NovelCard, "slug" | "title" | "titleOriginal" | "sourceLang" | "genres" | "chapterCount"> & {
  cover: string | null;
  isMature?: boolean;
})[];

function sampleCover(color: string): string {
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="${color}"/><rect x="16" y="16" width="168" height="268" fill="none" stroke="#e7cd9d"/><circle cx="100" cy="115" r="42" fill="#e7cd9d"/><path d="M16 244 72 147l48 64 26-27 38 60Z" fill="#152333"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(markup)}`;
}

export const novelCardFixtures: NovelCard[] = stories.map(({ cover, ...story }, index) => ({
  ...story,
  id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  coverUrl: cover ? sampleCover(cover) : null,
  status: index === 2 ? "completed" : index === 4 ? "hiatus" : "ongoing",
  favoriteCount: (stories.length - index) * 13,
  ratingAvg: index === 7 ? null : 4 + index / 10,
  isMature: story.isMature ?? false,
  hasVietnamese: story.sourceLang === "vi" || index === 0,
  updatedAt: `2026-12-0${index + 1}T09:00:00Z`,
}));

const openingTitles = ["Tín hiệu trong sương", "Tấm vé cuối cùng", "Bản đồ trên kính"];

export const tocFixtures = new Map<string, TocItem[]>(novelCardFixtures.map((novel, index) => [
  novel.slug,
  Array.from({ length: novel.chapterCount }, (_, chapterIndex) => ({
    id: `20000000-0000-4001-8000-${String((index + 1) * 1000 + chapterIndex + 1).padStart(12, "0")}`,
    number: chapterIndex + 1,
    label: null,
    volume: index === 0 ? Math.floor(chapterIndex / 100) + 1 : null,
    title: (index === 0 ? openingTitles[chapterIndex] : undefined) ?? `Chương ${chapterIndex + 1}`,
    publishedAt: novel.updatedAt,
  })),
]));

const authorNames = ["Mira Vale", "Lâm Vân", "Hà Tường", "Lam Dạ", "Iris Field", "Mira Vale", "Tô Bình", "Mai Chi"];

export const novelDetailFixtures: NovelDetail[] = novelCardFixtures.map((novel, index) => ({
  ...novel,
  genres: genreFixtures.filter(({ slug }) => novel.genres.includes(slug)).map(({ slug, name }) => ({ slug, name })),
  description: index === 0
    ? "Một nhân viên nhà ga nhận được tín hiệu từ chuyến tàu đã biến mất nhiều năm trước."
    : `${novel.title} mở đầu bằng một cuộc gặp làm đổi hướng câu chuyện.`,
  authorName: authorNames[index],
  uploader: { id: "5b1c2d3e-4f50-4a61-8b72-9c83d4e5f601", username: "nguoidang", displayName: "Người đăng mẫu" },
  ratingCount: novel.ratingAvg === null ? 0 : 10 * (index + 1),
  viewCount: (index + 1) * 120,
  publishedAt,
  latestChapter: tocFixtures.get(novel.slug)?.at(-1) ?? null,
  firstChapter: tocFixtures.get(novel.slug)?.[0] ?? null,
}));

const openingContents = [
  "The platform lights blinked twice.\n\nA voice on the radio called her by name.\n\nShe opened the station log.",
  "The last ticket bore no destination.\n\nIt was still warm.",
  "The map moved whenever it rained.\n\nA new line crossed the river.",
];
const sampleContent = {
  vi: "Mưa gõ nhẹ trên mái nhà.\n\nNgoài hiên, ngọn đèn vẫn sáng.",
  en: "Rain tapped on the roof.\n\nThe lantern outside was still burning.",
  zh: "雨轻轻敲着屋顶。\n\n门外的灯还亮着。",
};

export const chapterFixtures: ChapterPayload[] = novelCardFixtures.flatMap(
  ({ id, slug, title, coverUrl, sourceLang, isMature }, index) => {
    const toc = tocFixtures.get(slug) ?? [];
    return toc.map((entry, chapterIndex) => {
      const content = (index === 0 ? openingContents[chapterIndex] : undefined) ?? sampleContent[sourceLang];
      const paragraphs = splitParagraphs(content);
      let translation: ChapterPayload["translation"] = null;
      if (index === 0 && chapterIndex === 0) {
        translation = {
          id: "20000000-0000-4002-8000-000000000001",
          title: openingTitles[0],
          paragraphs: {
            0: "Đèn sân ga chớp hai lần.",
            1: "Một giọng nói từ bộ đàm gọi tên cô.",
            2: "Cô mở sổ trực ga.",
          },
          status: "done",
          totalParagraphs: paragraphs.length,
          isSourceOutdated: false,
          isStale: false,
        };
      }
      if (index === 0 && chapterIndex === 2) {
        translation = {
          id: "20000000-0000-4002-8000-000000000003",
          title: null,
          paragraphs: { 0: "Tấm bản đồ dịch chuyển mỗi khi trời mưa." },
          status: "processing",
          totalParagraphs: paragraphs.length,
          isSourceOutdated: false,
          isStale: false,
        };
      }
      return {
        novel: { id, slug, title, coverUrl, sourceLang, isMature },
        chapter: { ...entry, novelId: id, charCount: [...content].length, paragraphs },
        translation,
        isIndexable: true,
        prevNumber: toc[chapterIndex - 1]?.number ?? null,
        nextNumber: toc[chapterIndex + 1]?.number ?? null,
      };
    });
  },
);
