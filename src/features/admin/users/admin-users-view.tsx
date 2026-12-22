"use client"

import "@/components/i18n/register-admin"

import * as React from "react"
import { UserCheckIcon, UsersIcon } from "lucide-react"

import { t } from "@/components/i18n/t"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AdminAuthorRequests } from "@/features/admin/users/admin-author-requests"
import { AdminUserList } from "@/features/admin/users/admin-user-list"

export function AdminUsersView({ currentUserId }: { currentUserId: string }) {
  const [activeTab, setActiveTab] = React.useState<"users" | "author-requests">(
    "users"
  )

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t("admin.users.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("admin.users.description")}
        </p>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (value === "users" || value === "author-requests") {
            setActiveTab(value)
          }
        }}
        className="space-y-4"
      >
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto p-1 sm:w-fit">
          <TabsTrigger
            value="users"
            className="min-h-9 px-3 py-1.5"
          >
            <UsersIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.users.tabUsers")}</span>
          </TabsTrigger>
          <TabsTrigger
            value="author-requests"
            className="min-h-9 px-3 py-1.5"
          >
            <UserCheckIcon aria-hidden="true" className="size-4" />
            <span>{t("admin.users.tabAuthorRequests")}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <AdminUserList currentUserId={currentUserId} />
        </TabsContent>

        <TabsContent value="author-requests" className="space-y-4">
          <AdminAuthorRequests />
        </TabsContent>
      </Tabs>
    </section>
  )
}
