import "server-only"

import { redirect } from "next/navigation"

import { getActor, type Actor } from "@/server/auth/get-actor"

export type ModAccessResult =
  | { status: "unauthenticated" }
  | { status: "forbidden"; actor: Actor }
  | { status: "mfa_required"; actor: Actor }
  | { status: "ok"; actor: Actor; isAdmin: boolean }

export async function getModAccess(): Promise<ModAccessResult> {
  const actor = await getActor()
  if (!actor) {
    return { status: "unauthenticated" }
  }

  const isStaff =
    actor.roles.includes("moderator") || actor.roles.includes("admin")
  if (!isStaff) {
    return { status: "forbidden", actor }
  }

  if (actor.aal !== "aal2") {
    return { status: "mfa_required", actor }
  }

  return {
    status: "ok",
    actor,
    isAdmin: actor.roles.includes("admin"),
  }
}

export async function requireModActor(
  nextPath: string
): Promise<
  | { status: "ok"; actor: Actor; isAdmin: boolean }
  | { status: "forbidden"; actor: Actor }
> {
  const access = await getModAccess()
  if (access.status === "unauthenticated") {
    redirect(`/dang-nhap?next=${encodeURIComponent(nextPath)}`)
  }
  if (access.status === "mfa_required") {
    redirect(`/xac-minh-mfa?next=${encodeURIComponent(nextPath)}`)
  }
  return access
}
