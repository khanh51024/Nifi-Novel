import type { QueryClient, QueryKey } from "@tanstack/react-query"

/**
 * Tải lại danh sách sau khi ghi. Phải hủy lượt đang tải trước: nếu đó là lượt tải đầu tiên
 * (vừa đổi từ khóa/bộ lọc), invalidateQueries sẽ dùng lại nó và giữ dữ liệu đọc từ trước khi ghi.
 */
export async function refreshAfterWrite(
  queryClient: QueryClient,
  queryKey: QueryKey,
  patchCache?: () => void
): Promise<void> {
  await queryClient.cancelQueries({ queryKey })
  patchCache?.()
  await queryClient.invalidateQueries({ queryKey })
}
