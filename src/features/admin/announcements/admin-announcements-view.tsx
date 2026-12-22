"use client"

import "@/components/i18n/register-admin"

import { t } from "@/components/i18n/t"
import { AdminAnnouncementList } from "@/features/admin/announcements/admin-announcement-list"
import { AdminFeaturedNovels } from "@/features/admin/announcements/admin-featured-novels"

export function AdminAnnouncementsView() {
  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("admin.announcements.pageTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("admin.announcements.pageDescription")}
        </p>
      </div>

      <AdminAnnouncementList />

      <AdminFeaturedNovels />
    </div>
  )
}
