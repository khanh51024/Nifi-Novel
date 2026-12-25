import type { Metadata } from "next"
import { headers } from "next/headers"
import {
  Be_Vietnam_Pro,
  JetBrains_Mono,
  Lora,
  Noto_Sans_SC,
  Noto_Serif_SC,
} from "next/font/google"

import { AppToaster } from "@/components/common/app-toaster"
import { WebVitals } from "@/components/common/web-vitals"
import { QueryProvider } from "@/components/common/query-provider"
import { ThemeProvider } from "@/components/common/theme-provider"
import { t } from "@/components/i18n/t"
import { SiteFooter } from "@/components/layout/site-footer"
import { SiteHeader } from "@/components/layout/site-header"
import { SkipLink } from "@/components/layout/skip-link"
import { TooltipProvider } from "@/components/ui/tooltip"
import { OfflineBootstrap } from "@/features/offline/offline-bootstrap"
import { THEME_INIT_SCRIPT } from "@/lib/security/inline-scripts"
import "./globals.css"

const uiSans = Be_Vietnam_Pro({
  variable: "--font-ui-sans",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
})

const readingSerif = Lora({
  variable: "--font-reading-serif",
  subsets: ["latin", "vietnamese"],
  display: "swap",
})

const codeMono = JetBrains_Mono({
  variable: "--font-code-mono",
  subsets: ["latin", "vietnamese"],
  display: "swap",
})

const cjkSans = Noto_Sans_SC({
  variable: "--font-cjk-sans",
  weight: ["400", "500", "700"],
  preload: false,
  display: "swap",
})

const cjkSerif = Noto_Serif_SC({
  variable: "--font-cjk-serif",
  weight: ["400", "600", "700"],
  preload: false,
  display: "swap",
})

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  ),
  title: {
    default: t("app.name"),
    template: `%s | ${t("app.name")}`,
  },
  description: t("app.tagline"),
}

// The whole document needs the request nonce, including the scripts in its shell.
export const instant = false

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined

  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`${uiSans.variable} ${readingSerif.variable} ${codeMono.variable} ${cjkSans.variable} ${cjkSerif.variable} h-full antialiased`}
    >
      <head>
        {/* Static inline script to apply saved theme before first paint (no user/AI input). */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-background text-foreground font-sans">
        <ThemeProvider>
          <TooltipProvider>
            <SkipLink />
            <SiteHeader />
            <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
              <QueryProvider>{children}</QueryProvider>
            </main>
            <SiteFooter />
            <AppToaster />
            <OfflineBootstrap />
            {process.env.VERCEL === "1" ? <WebVitals /> : null}
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
