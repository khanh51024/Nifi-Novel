"use client"

import "@/components/i18n/register-dev"

import * as React from "react"
import { notFound } from "next/navigation"
import {
  BookmarkIcon,
  BookOpenIcon,
  HeartIcon,
  MoreHorizontalIcon,
  SearchIcon,
  Volume2Icon,
} from "lucide-react"

import { Banner } from "@/components/common/banner"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { ErrorState } from "@/components/common/error-state"
import { FileDrop } from "@/components/common/file-drop"
import { FormErrorSummary, FormField } from "@/components/common/form-field"
import { IconButton } from "@/components/common/icon-button"
import { InlineAlert } from "@/components/common/inline-alert"
import {
  LoadingState,
  type LoadingStage,
} from "@/components/common/loading-state"
import { ModerationNotice } from "@/components/common/moderation-notice"
import { notify } from "@/components/common/notify"
import { ProgressBar } from "@/components/common/progress-bar"
import { SearchInput } from "@/components/common/search-input"
import {
  ChapterSkeleton,
  CommentSkeleton,
  NovelCardSkeleton,
} from "@/components/common/skeletons"
import { StatusBadge } from "@/components/common/status-badge"
import { Textarea, TextInput } from "@/components/common/text-input"
import {
  type ThemePreference,
  useTheme,
} from "@/components/common/theme-provider"
import {
  formatDate,
  formatNumber,
  formatRelativeTime,
  t,
} from "@/components/i18n/t"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

const THEME_CHOICES: ThemePreference[] = ["light", "dark", "sepia", "system"]

export default function DevComponentsPage() {
  if (process.env.NODE_ENV === "production") {
    notFound()
  }

  const { theme, setTheme } = useTheme()
  const [isMobile, setIsMobile] = React.useState(false)
  const [isButtonLoading, setIsButtonLoading] = React.useState(false)
  const [showErrorDemo, setShowErrorDemo] = React.useState(false)
  const [novelTitle, setNovelTitle] = React.useState("")
  const [bio, setBio] = React.useState(() => t("dev.sample.fieldBioInitial"))
  const [debouncedSearch, setDebouncedSearch] = React.useState("")
  const [genre, setGenre] = React.useState("xianxia")
  const [isMature, setIsMature] = React.useState(false)
  const [agreedTerms, setAgreedTerms] = React.useState(true)
  const [readingMode, setReadingMode] = React.useState("translated")
  const [fontSize, setFontSize] = React.useState([18])
  const [uploadedFile, setUploadedFile] = React.useState<File | null>(null)
  const [loadingStage, setLoadingStage] = React.useState<LoadingStage>("skeleton")

  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)")
    const sync = () => setIsMobile(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])

  const titleError =
    showErrorDemo || (novelTitle.length > 0 && novelTitle.trim().length < 1)
      ? t("dev.sample.fieldTitleError")
      : undefined

  const formErrors = titleError
    ? [{ id: "demo-novel-title", message: titleError }]
    : []

  const sampleTimestamp = "2026-12-08T06:00:00.000Z"

  return (
    <div className="space-y-8 pb-12">
      <Banner
        variant="info"
        title={t("dev.sample.bannerTitle")}
        message={t("dev.sample.bannerMessage")}
        dismissible
      />

      <div className="mx-auto max-w-6xl space-y-8 px-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">P1-06</Badge>
            <Badge variant="outline">WCAG 2.2 AA</Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {t("dev.title")}
          </h1>
          <p className="text-sm text-muted-foreground sm:text-base">
            {t("dev.subtitle")}
          </p>
        </div>

        {/* 1. Theme & Typography */}
        <Card>
          <CardHeader>
            <CardTitle>{t("dev.sections.themeAndFonts")}</CardTitle>
            <CardDescription>{t("app.tagline")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap gap-2">
              {THEME_CHOICES.map((option) => (
                <Button
                  key={option}
                  type="button"
                  variant={theme === option ? "primary" : "outline"}
                  size="sm"
                  aria-pressed={theme === option}
                  onClick={() => setTheme(option)}
                >
                  {t(`theme.${option}`)}
                </Button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-lg border border-border bg-background p-3 text-xs">
                <div className="font-medium text-foreground">
                  {t("dev.sample.swatchLabels.background")}
                </div>
                <div className="text-muted-foreground">bg-background</div>
              </div>
              <div className="rounded-lg border border-border bg-card p-3 text-xs">
                <div className="font-medium text-card-foreground">
                  {t("dev.sample.swatchLabels.card")}
                </div>
                <div className="text-muted-foreground">bg-card</div>
              </div>
              <div className="rounded-lg bg-primary p-3 text-xs text-primary-foreground">
                <div className="font-medium">
                  {t("dev.sample.swatchLabels.primary")}
                </div>
                <div className="opacity-90">bg-primary</div>
              </div>
              <div className="rounded-lg bg-secondary p-3 text-xs text-secondary-foreground">
                <div className="font-medium">
                  {t("dev.sample.swatchLabels.secondary")}
                </div>
                <div className="opacity-90">bg-secondary</div>
              </div>
              <div className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                <div className="font-medium text-foreground">
                  {t("dev.sample.swatchLabels.muted")}
                </div>
                <div>bg-muted</div>
              </div>
              <div className="rounded-lg bg-destructive p-3 text-xs text-destructive-foreground">
                <div className="font-medium">
                  {t("dev.sample.swatchLabels.destructive")}
                </div>
                <div className="opacity-90">bg-destructive</div>
              </div>
            </div>

            <Separator />

            <div className="space-y-4">
              <p className="text-base font-semibold text-foreground">
                {t("dev.sample.viHeading")}
              </p>
              <p className="font-serif text-lg leading-relaxed text-foreground">
                {t("dev.sample.viBody")}
              </p>
              <p
                lang="zh"
                className="font-serif text-lg leading-relaxed text-foreground"
              >
                {t("dev.sample.zhBody")}
              </p>
              <p className="rounded-md bg-muted px-3 py-2 font-mono text-xs text-foreground">
                {t("dev.sample.monoCode")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("dev.sample.formatDemoLabel")}{" "}
                <span className="font-medium text-foreground">
                  {formatNumber(1250)}
                </span>{" "}
                ·{" "}
                <span className="font-medium text-foreground">
                  {formatDate(sampleTimestamp)}
                </span>{" "}
                ·{" "}
                <span className="font-medium text-foreground">
                  {formatRelativeTime(
                    new Date(sampleTimestamp).getTime() - 5 * 60 * 1000,
                    new Date(sampleTimestamp).getTime()
                  )}
                </span>
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 2. Actions */}
        <Card>
          <CardHeader>
            <CardTitle>{t("dev.sections.actions")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary">{t("dev.sample.buttonPrimary")}</Button>
              <Button variant="secondary">
                {t("dev.sample.buttonSecondary")}
              </Button>
              <Button variant="outline">{t("dev.sample.buttonOutline")}</Button>
              <Button variant="ghost">{t("dev.sample.buttonGhost")}</Button>
              <Button variant="destructive">
                {t("dev.sample.buttonDestructive")}
              </Button>
              <Button variant="link">{t("dev.sample.buttonLink")}</Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="xs">XS</Button>
              <Button size="sm">SM</Button>
              <Button size="md">MD</Button>
              <Button size="lg">LG</Button>
              <Button
                variant="primary"
                loading={isButtonLoading}
                onClick={() => {
                  setIsButtonLoading(true)
                  setTimeout(() => setIsButtonLoading(false), 1200)
                }}
              >
                {t("dev.sample.toggleLoadingDemo")}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <IconButton
                icon={<BookmarkIcon className="size-4" />}
                label={t("dev.sample.iconBookmarkLabel")}
                shortcut="B"
                variant="outline"
              />
              <IconButton
                icon={<Volume2Icon className="size-4" />}
                label={t("dev.sample.iconPlayLabel")}
                shortcut="Space"
                variant="secondary"
              />
              <IconButton
                icon={<SearchIcon className="size-4" />}
                label={t("dev.sample.iconSearchLabel")}
                shortcut="Ctrl+K"
                variant="ghost"
              />
            </div>
          </CardContent>
        </Card>

        {/* 3. Inputs */}
        <Card>
          <CardHeader>
            <CardTitle>{t("dev.sections.inputs")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowErrorDemo((prev) => !prev)}
              >
                {t("dev.sample.toggleErrorDemo")}
              </Button>
            </div>

            <FormErrorSummary errors={formErrors} />

            <div className="grid gap-6 md:grid-cols-2">
              <FormField
                label={t("dev.sample.fieldTitleLabel")}
                htmlFor="demo-novel-title"
                required
                hint={t("dev.sample.fieldTitleHint")}
                error={titleError}
                counter={{ current: novelTitle.length, max: 300 }}
              >
                <TextInput
                  value={novelTitle}
                  onChange={(event) => setNovelTitle(event.target.value)}
                  maxLength={300}
                  autoComplete="off"
                  placeholder={t("dev.sample.fieldTitlePlaceholder")}
                />
              </FormField>

              <FormField
                label={t("dev.sample.fieldBioLabel")}
                htmlFor="demo-novel-bio"
                requirementHint="optional"
                hint={t("dev.sample.fieldBioHint")}
                counter={{ current: bio.length, max: 120 }}
              >
                <Textarea
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  maxLength={120}
                  placeholder={t("dev.sample.fieldBioPlaceholder")}
                />
              </FormField>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="demo-search">{t("common.search.label")}</Label>
                <SearchInput
                  id="demo-search"
                  onSearch={(query) => setDebouncedSearch(query)}
                />
                <p className="text-xs text-muted-foreground">
                  {t("dev.sample.searchResultLabel", {
                    query: debouncedSearch || t("dev.sample.searchEmptyResult"),
                  })}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="demo-genre-select">
                  {t("dev.sample.selectGenreLabel")}
                </Label>
                <Select value={genre} onValueChange={setGenre}>
                  <SelectTrigger id="demo-genre-select" className="w-full">
                    <SelectValue
                      placeholder={t("dev.sample.selectGenrePlaceholder")}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="xianxia">
                      {t("dev.sample.genres.xianxia")}
                    </SelectItem>
                    <SelectItem value="fantasy">
                      {t("dev.sample.genres.fantasy")}
                    </SelectItem>
                    <SelectItem value="urban">
                      {t("dev.sample.genres.urban")}
                    </SelectItem>
                    <SelectItem value="scifi">
                      {t("dev.sample.genres.scifi")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                  <Label htmlFor="demo-mature-switch" className="cursor-pointer">
                    {t("dev.sample.switchLabel")}
                  </Label>
                  <Switch
                    id="demo-mature-switch"
                    checked={isMature}
                    onCheckedChange={setIsMature}
                  />
                </div>

                <div className="flex items-start gap-2.5">
                  <Checkbox
                    id="demo-terms-check"
                    checked={agreedTerms}
                    onCheckedChange={(checked) =>
                      setAgreedTerms(Boolean(checked))
                    }
                  />
                  <Label
                    htmlFor="demo-terms-check"
                    className="cursor-pointer text-sm leading-snug"
                  >
                    {t("dev.sample.checkboxLabel")}
                  </Label>
                </div>

                <div className="space-y-3 pt-1">
                  <Label id="demo-font-size-label">
                    {t("dev.sample.sliderLabel", { size: fontSize[0] })}
                  </Label>
                  <Slider
                    value={fontSize}
                    onValueChange={setFontSize}
                    min={14}
                    max={32}
                    step={1}
                    aria-labelledby="demo-font-size-label"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>{t("dev.sample.radioLabel")}</Label>
                <RadioGroup
                  value={readingMode}
                  onValueChange={setReadingMode}
                  className="space-y-2 rounded-lg border border-border p-3"
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="translated" id="mode-translated" />
                    <Label htmlFor="mode-translated" className="cursor-pointer">
                      {t("dev.sample.radioOptions.translated")}
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="original" id="mode-original" />
                    <Label htmlFor="mode-original" className="cursor-pointer">
                      {t("dev.sample.radioOptions.original")}
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="bilingual" id="mode-bilingual" />
                    <Label htmlFor="mode-bilingual" className="cursor-pointer">
                      {t("dev.sample.radioOptions.bilingual")}
                    </Label>
                  </div>
                </RadioGroup>
              </div>
            </div>

            <FormField label={t("dev.sample.fileDropLabel")} htmlFor="demo-file">
              <FileDrop
                accept=".txt,text/plain"
                maxSize={5 * 1024 * 1024}
                value={uploadedFile}
                onFileSelect={setUploadedFile}
              />
            </FormField>
          </CardContent>
        </Card>

        {/* 4. Notifications */}
        <Card>
          <CardHeader>
            <CardTitle>{t("dev.sections.notifications")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => notify.success(t("dev.sample.toastMessages.success"))}
              >
                {t("dev.sample.toastButtons.success")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => notify.info(t("dev.sample.toastMessages.info"))}
              >
                {t("dev.sample.toastButtons.info")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => notify.warning(t("dev.sample.toastMessages.warning"))}
              >
                {t("dev.sample.toastButtons.warning")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  notify.error(t("dev.sample.toastMessages.error"), {
                    action: {
                      label: t("common.actions.retry"),
                      onClick: () =>
                        notify.info(t("dev.sample.retryFeedbackToast")),
                    },
                  })
                }
              >
                {t("dev.sample.toastButtons.error")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  notify.fromProblem(
                    { code: "INTERNAL", requestId: "7f3a-21" },
                    () => notify.info(t("dev.sample.retryFeedbackToast"))
                  )
                }
              >
                {t("dev.sample.toastButtons.problem")}
              </Button>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <InlineAlert
                variant="info"
                title={t("dev.sample.inlineAiTitle")}
                description={t("dev.sample.inlineAiDesc")}
              />
              <InlineAlert
                variant="warning"
                title={t("dev.sample.inlineMatureTitle")}
                description={t("dev.sample.inlineMatureDesc")}
                dismissible
              />
            </div>

            <div className="space-y-3">
              <ModerationNotice
                code="NOVEL_DRAFT"
                onAction={() =>
                  notify.info(t("dev.sample.moderationFeedbackToast"))
                }
              />
              <ModerationNotice
                code="NOVEL_REJECTED"
                reason={t("dev.sample.moderationRejectReason")}
                canAppeal
                onAction={() =>
                  notify.info(t("dev.sample.moderationFeedbackToast"))
                }
                onAppeal={() =>
                  notify.info(t("dev.sample.moderationFeedbackToast"))
                }
              />
            </div>
          </CardContent>
        </Card>

        {/* 5. Overlays */}
        <Card>
          <CardHeader>
            <CardTitle>{t("dev.sections.overlays")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">{t("dev.sample.dialogTrigger")}</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t("dev.sample.dialogTitle")}</DialogTitle>
                  <DialogDescription>
                    {t("dev.sample.dialogDesc")}
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter showCloseButton />
              </DialogContent>
            </Dialog>

            <ConfirmDialog
              trigger={
                <Button variant="destructive">
                  {t("dev.sample.confirmTrigger")}
                </Button>
              }
              title={t("dev.sample.confirmTitle")}
              description={t("dev.sample.confirmDesc")}
              confirmLabel={t("dev.sample.confirmButton")}
              destructive
              onConfirm={() => notify.success(t("dev.sample.confirmFeedbackToast"))}
            />

            <ConfirmDialog
              trigger={
                <Button variant="outline">
                  {t("dev.sample.dangerConfirmTrigger")}
                </Button>
              }
              title={t("dev.sample.dangerConfirmTitle")}
              description={t("dev.sample.dangerConfirmDesc")}
              confirmLabel={t("dev.sample.dangerConfirmButton")}
              requireTyping={t("dev.sample.dangerConfirmExpected")}
              destructive
              onConfirm={() => notify.success(t("dev.sample.confirmFeedbackToast"))}
            />

            <Sheet>
              <SheetTrigger asChild>
                <Button variant="secondary">{t("dev.sample.sheetTrigger")}</Button>
              </SheetTrigger>
              <SheetContent side={isMobile ? "bottom" : "right"}>
                <SheetHeader>
                  <SheetTitle>{t("dev.sample.sheetTitle")}</SheetTitle>
                  <SheetDescription>{t("dev.sample.sheetDesc")}</SheetDescription>
                </SheetHeader>
              </SheetContent>
            </Sheet>

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline">{t("dev.sample.popoverTrigger")}</Button>
              </PopoverTrigger>
              <PopoverContent className="text-sm">
                {t("dev.sample.popoverBody")}
              </PopoverContent>
            </Popover>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <MoreHorizontalIcon aria-hidden="true" className="size-4" />
                  <span>{t("dev.sample.dropdownTrigger")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem>
                  {t("dev.sample.dropdownItems.edit")}
                </DropdownMenuItem>
                <DropdownMenuItem>
                  {t("dev.sample.dropdownItems.copy")}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive">
                  {t("dev.sample.dropdownItems.report")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost">
                  {t("dev.sample.tooltipSampleTrigger")}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("dev.sample.tooltipSampleTitle")}</TooltipContent>
            </Tooltip>
          </CardContent>
        </Card>

        {/* 6. States & Display */}
        <Card>
          <CardHeader>
            <CardTitle>{t("dev.sections.statesAndDisplay")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status="draft" />
              <StatusBadge status="pending" />
              <StatusBadge status="approved" />
              <StatusBadge status="rejected" />
              <StatusBadge status="hidden" />
            </div>

            <div className="flex items-center gap-3">
              <Avatar>
                <AvatarFallback>NN</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <ProgressBar value={68} label={t("dev.sample.progressLabel")} />
              </div>
            </div>

            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTrigger value="overview">
                  {t("dev.sample.tabs.overview")}
                </TabsTrigger>
                <TabsTrigger value="chapters">
                  {t("dev.sample.tabs.chapters")}
                </TabsTrigger>
                <TabsTrigger value="comments">
                  {t("dev.sample.tabs.comments")}
                </TabsTrigger>
              </TabsList>
              <TabsContent
                value="overview"
                className="rounded-lg border border-border p-4 text-sm text-muted-foreground"
              >
                {t("dev.sample.tabsOverview")}
              </TabsContent>
              <TabsContent
                value="chapters"
                className="rounded-lg border border-border p-4 text-sm text-muted-foreground"
              >
                {t("dev.sample.tabsChapters")}
              </TabsContent>
              <TabsContent
                value="comments"
                className="rounded-lg border border-border p-4 text-sm text-muted-foreground"
              >
                {t("dev.sample.tabsComments")}
              </TabsContent>
            </Tabs>

            <div className="space-y-3 rounded-lg border border-border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">
                  {t("dev.sample.loadingStageLabel")}
                </span>
                {(["instant", "spinner", "skeleton"] as const).map((stage) => (
                  <Button
                    key={stage}
                    type="button"
                    size="xs"
                    variant={loadingStage === stage ? "primary" : "outline"}
                    onClick={() => setLoadingStage(stage)}
                  >
                    {t(`dev.sample.loadingStages.${stage}`)}
                  </Button>
                ))}
              </div>
              <LoadingState
                stage={loadingStage}
                skeleton={
                  <div className="grid gap-4 md:grid-cols-2">
                    <NovelCardSkeleton />
                    <CommentSkeleton />
                  </div>
                }
              />
              {loadingStage === "skeleton" ? <ChapterSkeleton /> : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <EmptyState
                icon={<HeartIcon className="size-5" />}
                title={t("dev.sample.emptyTitle")}
                description={t("dev.sample.emptyDesc")}
                action={
                  <Button type="button" size="sm" variant="primary">
                    <BookOpenIcon aria-hidden="true" className="size-4" />
                    <span>{t("common.actions.exploreNovels")}</span>
                  </Button>
                }
              />
              <ErrorState
                code="AI_UNAVAILABLE"
                requestId="7f3a-21"
                onRetry={() => notify.info(t("dev.sample.retryFeedbackToast"))}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
