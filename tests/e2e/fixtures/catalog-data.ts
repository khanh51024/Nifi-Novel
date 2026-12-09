// TODO(P2-01/P2-02): đổi sang dữ liệu seed thật khi P2-01/P2-02 merge (ví dụ p110-winter cho truyện 18+).
export const CATALOG_E2E_DATA = {
  featuredNovel: {
    id: "20000000-0000-4000-8000-000000000001",
    slug: "ga-cuoi-troi",
    title: "Ga cuối trời",
    titleOriginal: "The Far Station",
    searchKeyword: "ga cuoi",
    genreName: "Khoa huyễn",
    genreSlug: "khoa-huyen",
    authorName: "Mira Vale",
    chapterCount: 300,
    firstChapter: {
      id: "20000000-0000-4001-8000-000000001001",
      number: 1,
      title: "Tín hiệu trong sương",
    },
  },
  genrePage: {
    slug: "tien-hiep",
    name: "Tiên hiệp",
    sampleNovelTitle: "Bích Vân ký",
    missingSlug: "khong-ton-tai",
  },
  novelLifecycle: {
    oldRedirectSlug: "nha-ga-cuoi-troi",
    goneSlug: "chuyen-tau-da-go",
    matureSlug: "den-tat-o-hem-sau",
    matureTitle: "Đèn tắt ở hẻm sâu",
    missingSlug: "khong-co-truyen-nay",
  },
  emptySearchQuery: "khongcochuoikhopnao",
} as const
