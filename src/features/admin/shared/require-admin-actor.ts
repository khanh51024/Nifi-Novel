import "server-only"

import { redirect } from "next/navigation"

import { getActor, type Actor } from "@/server/auth/get-actor"

export type AdminAccessResult =
  | { status: "unauthenticated" }
  | { status: "forbidden"; actor: Actor }
  | { status: "mfa_required"; actor: Actor }
  | { status: "ok"; actor: Actor }

export async function getAdminAccess(): Promise<AdminAccessResult> {
  const actor = await getActor()
  if (!actor) {
    return { status: "unauthenticated" }
  }

  if (!actor.roles.includes("admin")) {
    return { status: "forbidden", actor }
  }

  if (actor.aal !== "aal2") {
    return { status: "mfa_required", actor }
  }

  return { status: "ok", actor }
}

export async function requireAdminActor(
  nextPath: string
): Promise<{ status: "ok"; actor: Actor } | { status: "forbidden"; actor: Actor }> {
  const access = await getAdminAccess()
  if (access.status === "unauthenticated") {
    redirect(`/dang-nhap?next=${encodeURIComponent(nextPath)}`)
  }
  if (access.status === "mfa_required") {
    redirect(`/xac-minh-mfa?next=${encodeURIComponent(nextPath)}`)
  }
  return access
}
