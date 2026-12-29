"use client"

import "@/components/i18n/register-studio"

import * as React from "react"
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query"
import {
  BookTextIcon,
  FileSpreadsheetIcon,
  PencilIcon,
  PlusIcon,
  ScaleIcon,
  Trash2Icon,
} from "lucide-react"

import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { InlineAlert } from "@/components/common/inline-alert"
import { LoadingState } from "@/components/common/loading-state"
import { notify } from "@/components/common/notify"
import { SearchInput } from "@/components/common/search-input"
import { useCjkFonts } from "@/components/fonts/use-cjk-fonts"
import { formatNumber, t } from "@/components/i18n/t"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CsvImportDialog } from "@/features/studio/glossary/csv-import-dialog"
import {
  StudioApiError,
  studioRequest,
} from "@/features/studio/glossary/studio-api"
import { StudioNovelBannerHeader } from "@/features/studio/glossary/studio-guard"
import {
  applyTermDecision,
  type DecidedTerm,
} from "@/features/studio/glossary/term-cache"
import { TermDecisionDialog } from "@/features/studio/glossary/term-decision-dialog"
import { TermFormDialog } from "@/features/studio/glossary/term-form-dialog"
import type { Paginated } from "@/lib/contracts"
import {
  novelGlossarySchema,
  termStatusSchema,
  termTypeSchema,
  type GlossaryTerm,
  type GlossaryTermCreated,
  type NovelGlossary,
  type TermProposeInput,
  type TermStatus,
  type TermType,
} from "@/lib/contracts/glossary"

export interface GlossaryWorkspaceProps {
  novel: {
    id: string
    slug: string
    title: string
    sourceLang: "en" | "zh" | "vi"
  }
  initialGlossary: NovelGlossary
  initialTerms: Paginated<GlossaryTerm> | null
  initialError?: { code: string; message: string } | null
  needsMfaBanner: boolean
  mfaHref: string
}

const STATUS_BADGE_STYLES: Record<TermStatus, string> = {
  proposed: "border-warning-border bg-warning-bg text-warning-text",
  approved: "border-success-border bg-success-bg text-success-text",
  rejected:
    "border-destructive-border bg-destructive-bg text-destructive-text",
  superseded: "border-border bg-muted text-muted-foreground",
}

const TERM_STATUS_OPTIONS = termStatusSchema.options
const TERM_TYPE_OPTIONS = termTypeSchema.options

export function GlossaryWorkspace({
  novel,
  initialGlossary,
  initialTerms,
  initialError = null,
  needsMfaBanner,
  mfaHref,
}: GlossaryWorkspaceProps) {
  useCjkFonts(novel.sourceLang === "zh")
  const queryClient = useQueryClient()

  const [glossary, setGlossary] = React.useState<NovelGlossary>(initialGlossary)
  const [ssrError, setSsrError] = React.useState<{
    code: string
    message: string
  } | null>(initialError)
  const [statusFilter, setStatusFilter] = React.useState<"all" | TermStatus>("all")
  const [typeFilter, setTypeFilter] = React.useState<"all" | TermType>("all")
  const [searchQuery, setSearchQuery] = React.useState("")

  const [formOpen, setFormOpen] = React.useState(false)
  const [editingTerm, setEditingTerm] = React.useState<GlossaryTerm | null>(null)
  const [csvOpen, setCsvOpen] = React.useState(false)
  const [decisionTarget, setDecisionTarget] = React.useState<GlossaryTerm | null>(
    null
  )
  const [deleteTarget, setDeleteTarget] = React.useState<GlossaryTerm | null>(null)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const lastDialogTriggerRef = React.useRef<HTMLElement | null>(null)

  const canUseSeededInitial =
    Boolean(glossary.glossaryId) &&
    glossary.glossaryId === initialGlossary.glossaryId &&
    statusFilter === "all" &&
    initialTerms !== null

  const termsQuery = useInfiniteQuery({
    queryKey: ["studio-glossary-terms", glossary.glossaryId, statusFilter],
    enabled: Boolean(glossary.glossaryId) && novel.sourceLang !== "vi" && !ssrError,
    initialPageParam: null as string | null,
    initialData: canUseSeededInitial
      ? {
          pages: [initialTerms],
          pageParams: [null],
        }
      : undefined,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "20" })
      if (statusFilter !== "all") {
        params.set("status", statusFilter)
      }
      if (pageParam) {
        params.set("cursor", pageParam)
      }
      return studioRequest<Paginated<GlossaryTerm>>(
        `/api/v1/glossaries/${encodeURIComponent(glossary.glossaryId!)}/terms?${params.toString()}`,
        { fallbackError: t("common.states.errorTitle") }
      )
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  })

  const refreshGlossaryMeta = React.useCallback(
    async (fallbackGlossaryId?: string) => {
      try {
        const raw = await studioRequest<unknown>(
          `/api/v1/novels/${encodeURIComponent(novel.slug)}/glossary`
        )
        const parsed = novelGlossarySchema.parse(raw)
        setGlossary(parsed)
      } catch {
        if (fallbackGlossaryId) {
          setGlossary((prev) => ({
            ...prev,
            glossaryId: fallbackGlossaryId,
          }))
        }
      }
    },
    [novel.slug]
  )

  const invalidateGlossaryData = React.useCallback(
    async ({
      fallbackGlossaryId,
      incrementVersionBy = 0,
      forceRefreshMeta = false,
      refetchType = "active",
    }: {
      fallbackGlossaryId?: string
      incrementVersionBy?: number
      forceRefreshMeta?: boolean
      refetchType?: "active" | "none"
    } = {}) => {
      if (forceRefreshMeta || (!glossary.glossaryId && fallbackGlossaryId)) {
        await refreshGlossaryMeta(fallbackGlossaryId)
      } else if (incrementVersionBy > 0) {
        setGlossary((prev) => ({
          ...prev,
          version: (prev.version ?? 0) + incrementVersionBy,
        }))
      }
      // Không chờ tải lại: thao tác đã lưu xong, hộp thoại phải đóng ngay cả khi
      // danh sách bị giới hạn tần suất và đang tự thử lại.
      void queryClient.invalidateQueries({
        queryKey: ["studio-glossary-terms"],
        refetchType,
      })
    },
    [glossary.glossaryId, queryClient, refreshGlossaryMeta]
  )

  const applyDecisionToCache = (decided: DecidedTerm) => {
    queryClient.setQueriesData<InfiniteData<Paginated<GlossaryTerm>>>(
      { queryKey: ["studio-glossary-terms"] },
      (old) =>
        old && {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: applyTermDecision(page.items, decided),
          })),
        }
    )
  }

  const handleSavedTerm = async (
    created: GlossaryTermCreated,
    input: TermProposeInput
  ) => {
    if (created.status === "approved") {
      applyDecisionToCache({
        id: created.id,
        sourceTerm: input.sourceTerm,
        replacesTermId: input.replacesTermId ?? null,
        status: "approved",
      })
    }
    await invalidateGlossaryData({
      fallbackGlossaryId: created.glossaryId,
      incrementVersionBy: created.status === "approved" ? 1 : 0,
      forceRefreshMeta: !glossary.glossaryId,
    })
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return
    const deleting = deleteTarget
    setIsDeleting(true)
    const previousQueries = queryClient.getQueriesData<
      InfiniteData<Paginated<GlossaryTerm>>
    >({ queryKey: ["studio-glossary-terms"] })

    queryClient.setQueriesData<InfiniteData<Paginated<GlossaryTerm>>>(
      { queryKey: ["studio-glossary-terms"] },
      (old) => {
        if (!old) return old
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.filter((item) => item.id !== deleting.id),
          })),
        }
      }
    )

    try {
      await studioRequest<void>(
        `/api/v1/terms/${encodeURIComponent(deleting.id)}`,
        {
          method: "DELETE",
          fallbackError: t("errors.UNKNOWN"),
        }
      )
      notify.success(
        t("studio.glossary.deleteConfirm.successToast", {
          source: deleting.sourceTerm,
        })
      )
      setDeleteTarget(null)
      await invalidateGlossaryData({
        incrementVersionBy: deleting.status === "approved" ? 1 : 0,
        refetchType: "none",
      })
    } catch (error) {
      for (const [key, data] of previousQueries) {
        queryClient.setQueryData(key, data)
      }
      if (error instanceof StudioApiError) {
        notify.fromProblem(error.problem)
      } else {
        notify.error(t("errors.UNKNOWN"))
      }
    } finally {
      setIsDeleting(false)
    }
  }

  const allLoadedTerms = React.useMemo(
    () => termsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [termsQuery.data]
  )

  const termById = React.useMemo(() => {
    const map = new Map<string, GlossaryTerm>()
    for (const item of allLoadedTerms) {
      map.set(item.id, item)
    }
    return map
  }, [allLoadedTerms])

  const filteredTerms = React.useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase()
    return allLoadedTerms.filter((item) => {
      if (typeFilter !== "all" && item.termType !== typeFilter) {
        return false
      }
      if (!normalizedSearch) {
        return true
      }
      const haystack = [
        item.sourceTerm,
        item.targetTerm,
        ...item.aliases,
        item.note ?? "",
      ]
        .join("\n")
        .toLowerCase()
      return haystack.includes(normalizedSearch)
    })
  }, [allLoadedTerms, searchQuery, typeFilter])

  const replacedTermForDecision = decisionTarget?.replacesTermId
    ? (termById.get(decisionTarget.replacesTermId) ?? null)
    : null

  if (novel.sourceLang === "vi") {
    return (
      <div className="space-y-6">
        <StudioNovelBannerHeader
          novelTitle={novel.title}
          novelSlug={novel.slug}
          pageTitle={t("studio.glossary.pageTitle")}
          needsMfaBanner={needsMfaBanner}
          mfaHref={mfaHref}
        />
        <EmptyState
          icon={<BookTextIcon className="size-6" />}
          title={t("studio.glossary.viNovelTitle")}
          description={t("studio.glossary.viNovelDesc")}
        />
      </div>
    )
  }

  const hasActiveLocalFilter =
    typeFilter !== "all" || searchQuery.trim().length > 0

  return (
    <div className="space-y-6">
      <StudioNovelBannerHeader
        novelTitle={novel.title}
        novelSlug={novel.slug}
        pageTitle={t("studio.glossary.pageTitle")}
        needsMfaBanner={needsMfaBanner}
        mfaHref={mfaHref}
        rightSlot={
          <>
            <Badge variant="outline">
              {glossary.version !== null
                ? t("studio.glossary.versionBadge", {
                    version: formatNumber(glossary.version),
                  })
                : t("studio.glossary.uninitializedBadge")}
            </Badge>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={(event) => {
                lastDialogTriggerRef.current = event.currentTarget
                setCsvOpen(true)
              }}
            >
              <FileSpreadsheetIcon aria-hidden="true" className="size-3.5" />
              <span>{t("studio.glossary.importCsvButton")}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={(event) => {
                lastDialogTriggerRef.current = event.currentTarget
                setEditingTerm(null)
                setFormOpen(true)
              }}
            >
              <PlusIcon aria-hidden="true" className="size-3.5" />
              <span>{t("studio.glossary.addButton")}</span>
            </Button>
          </>
        }
      />

      <InlineAlert
        variant="info"
        title={t("studio.glossary.retranslateReminderTitle")}
        description={t("studio.glossary.retranslateReminderDesc")}
      />

      {ssrError ? (
        <ErrorState
          code={ssrError.code}
          message={ssrError.message}
          onRetry={() => {
            setSsrError(null)
            void invalidateGlossaryData({ forceRefreshMeta: true })
          }}
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              value={searchQuery}
              onValueChange={setSearchQuery}
              debounceMs={0}
              minChars={1}
              label={t("studio.glossary.searchLabel")}
              placeholder={t("studio.glossary.searchPlaceholder")}
              className="w-full sm:max-w-xs"
            />

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as "all" | TermStatus)
                }
              >
                <SelectTrigger
                  aria-label={t("studio.glossary.statusFilterLabel")}
                  className="w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t("studio.glossary.allStatuses")}
                  </SelectItem>
                  {TERM_STATUS_OPTIONS.map((statusOption) => (
                    <SelectItem key={statusOption} value={statusOption}>
                      {t(`studio.glossary.statuses.${statusOption}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={typeFilter}
                onValueChange={(value) =>
                  setTypeFilter(value as "all" | TermType)
                }
              >
                <SelectTrigger
                  aria-label={t("studio.glossary.typeFilterLabel")}
                  className="w-40"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t("studio.glossary.allTypes")}
                  </SelectItem>
                  {TERM_TYPE_OPTIONS.map((typeOption) => (
                    <SelectItem key={typeOption} value={typeOption}>
                      {t(`studio.glossary.types.${typeOption}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {!glossary.glossaryId ? (
            <EmptyState
              icon={<BookTextIcon className="size-6" />}
              title={t("studio.glossary.emptyTitle")}
              description={t("studio.glossary.emptyDesc")}
              action={
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={(event) => {
                    lastDialogTriggerRef.current = event.currentTarget
                    setEditingTerm(null)
                    setFormOpen(true)
                  }}
                >
                  <PlusIcon aria-hidden="true" className="size-3.5" />
                  <span>{t("studio.glossary.addButton")}</span>
                </Button>
              }
            />
          ) : termsQuery.isPending ? (
            <LoadingState stage="spinner" label={t("common.actions.loading")} />
          ) : termsQuery.isError ? (
            <ErrorState
              code={
                termsQuery.error instanceof StudioApiError
                  ? termsQuery.error.problem.code
                  : "INTERNAL"
              }
              message={termsQuery.error.message}
              onRetry={() => void termsQuery.refetch()}
            />
          ) : (
            <div className="space-y-3">
              <div
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
              >
                <span>
                  {t("studio.glossary.loadedSummary", {
                    shown: formatNumber(filteredTerms.length),
                    loaded: formatNumber(allLoadedTerms.length),
                  })}
                </span>
                {termsQuery.hasNextPage && hasActiveLocalFilter ? (
                  <span>
                    {t("studio.glossary.searchLoadedHint", {
                      loaded: formatNumber(allLoadedTerms.length),
                    })}
                  </span>
                ) : null}
              </div>

              {filteredTerms.length === 0 ? (
                <EmptyState
                  icon={<BookTextIcon className="size-6" />}
                  title={
                    hasActiveLocalFilter || statusFilter !== "all"
                      ? t("studio.glossary.emptyFilterTitle")
                      : t("studio.glossary.emptyTitle")
                  }
                  description={
                    hasActiveLocalFilter || statusFilter !== "all"
                      ? t("studio.glossary.emptyFilterDesc")
                      : t("studio.glossary.emptyDesc")
                  }
                  action={
                    hasActiveLocalFilter || statusFilter !== "all" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setStatusFilter("all")
                          setTypeFilter("all")
                          setSearchQuery("")
                        }}
                      >
                        {t("common.actions.clearFilters")}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                  <table className="w-full min-w-[54rem] border-collapse text-left text-sm">
                    <caption className="sr-only">
                      {t("studio.glossary.tableCaption")}
                    </caption>
                    <thead className="border-b border-border bg-muted/50 text-xs font-semibold text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-3 py-2.5">
                          {t("studio.glossary.columns.source")}
                        </th>
                        <th scope="col" className="px-3 py-2.5">
                          {t("studio.glossary.columns.target")}
                        </th>
                        <th scope="col" className="px-3 py-2.5">
                          {t("studio.glossary.columns.type")}
                        </th>
                        <th scope="col" className="px-3 py-2.5">
                          {t("studio.glossary.columns.aliases")}
                        </th>
                        <th scope="col" className="px-3 py-2.5">
                          {t("studio.glossary.columns.priority")}
                        </th>
                        <th scope="col" className="px-3 py-2.5">
                          {t("studio.glossary.columns.status")}
                        </th>
                        <th scope="col" className="px-3 py-2.5">
                          {t("studio.glossary.columns.meta")}
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right">
                          {t("studio.glossary.columns.actions")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredTerms.map((term) => {
                        const replaced = term.replacesTermId
                          ? termById.get(term.replacesTermId)
                          : undefined
                        return (
                          <tr key={term.id} className="align-top hover:bg-muted/30">
                            <td className="px-3 py-3 font-medium text-foreground">
                              <span lang={novel.sourceLang}>{term.sourceTerm}</span>
                              {term.replacesTermId ? (
                                <p className="mt-1 text-xs font-normal text-muted-foreground">
                                  {replaced
                                    ? t("studio.glossary.replacesNamedNote", {
                                        source: replaced.sourceTerm,
                                        target: replaced.targetTerm,
                                      })
                                    : t("studio.glossary.replacesGenericNote")}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-3 py-3 font-medium text-foreground">
                              <span lang="vi">{term.targetTerm}</span>
                            </td>
                            <td className="px-3 py-3 text-xs text-muted-foreground">
                              {t(`studio.glossary.types.${term.termType}`)}
                            </td>
                            <td className="px-3 py-3 text-xs text-muted-foreground">
                              {term.aliases.length > 0
                                ? term.aliases.join(" | ")
                                : "—"}
                            </td>
                            <td className="px-3 py-3 font-mono text-xs text-foreground">
                              {formatNumber(term.priority)}
                            </td>
                            <td className="px-3 py-3">
                              <Badge
                                variant="outline"
                                className={STATUS_BADGE_STYLES[term.status]}
                              >
                                {t(`studio.glossary.statuses.${term.status}`)}
                              </Badge>
                            </td>
                            <td className="max-w-52 px-3 py-3 text-xs text-muted-foreground">
                              <p className="font-medium text-foreground/90">
                                {term.proposedBy?.displayName ??
                                  t("studio.glossary.systemAuthor")}
                              </p>
                              {term.note ? (
                                <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap">
                                  {term.note}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {term.status === "proposed" ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={(event) => {
                                      lastDialogTriggerRef.current =
                                        event.currentTarget
                                      setDecisionTarget(term)
                                    }}
                                  >
                                    <ScaleIcon
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                    <span>{t("studio.glossary.actions.review")}</span>
                                  </Button>
                                ) : null}

                                {term.status === "approved" ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={(event) => {
                                      lastDialogTriggerRef.current =
                                        event.currentTarget
                                      setEditingTerm(term)
                                      setFormOpen(true)
                                    }}
                                  >
                                    <PencilIcon
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                    <span>{t("studio.glossary.actions.edit")}</span>
                                  </Button>
                                ) : null}

                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setDeleteTarget(term)}
                                  className="text-destructive-text hover:bg-destructive-bg/60 hover:text-destructive-text"
                                >
                                  <Trash2Icon
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                  <span>{t("studio.glossary.actions.delete")}</span>
                                </Button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {termsQuery.hasNextPage ? (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    loading={termsQuery.isFetchingNextPage}
                    onClick={() => void termsQuery.fetchNextPage()}
                  >
                    {t("studio.glossary.loadMore")}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      <TermFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        glossaryId={glossary.glossaryId}
        novelId={novel.id}
        editingTerm={editingTerm}
        onSaved={handleSavedTerm}
        returnFocusToRef={lastDialogTriggerRef}
      />

      <TermDecisionDialog
        term={decisionTarget}
        replacedTerm={replacedTermForDecision}
        sourceLang={novel.sourceLang}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDecisionTarget(null)
        }}
        onDecided={(decision) => {
          if (decisionTarget) {
            applyDecisionToCache({ ...decisionTarget, status: decision })
          }
          return invalidateGlossaryData({
            incrementVersionBy: decision === "approved" ? 1 : 0,
          })
        }}
        returnFocusToRef={lastDialogTriggerRef}
      />

      <CsvImportDialog
        open={csvOpen}
        onOpenChange={setCsvOpen}
        glossaryId={glossary.glossaryId}
        onImported={(result) =>
          invalidateGlossaryData({
            incrementVersionBy: result.inserted,
          })
        }
        returnFocusToRef={lastDialogTriggerRef}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isDeleting) setDeleteTarget(null)
        }}
        title={t("studio.glossary.deleteConfirm.title")}
        description={
          deleteTarget
            ? `${deleteTarget.sourceTerm} → ${deleteTarget.targetTerm}. ${t(
                "studio.glossary.deleteConfirm.description"
              )}`
            : t("studio.glossary.deleteConfirm.description")
        }
        confirmLabel={t("studio.glossary.deleteConfirm.confirmLabel")}
        destructive
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
