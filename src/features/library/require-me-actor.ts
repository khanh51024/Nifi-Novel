import "server-only"

import { redirect } from "next/navigation"

import { getActor, type Actor } from "@/server/auth/get-actor"

export async function requireMeActor(nextPath: string): Promise<Actor> {
  const actor = await getActor()
  if (!actor) {
    redirect(`/dang-nhap?next=${encodeURIComponent(nextPath)}`)
  }
  return actor
}
