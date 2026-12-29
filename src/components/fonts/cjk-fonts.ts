import { Noto_Sans_SC, Noto_Serif_SC } from "next/font/google"

export const cjkSans = Noto_Sans_SC({
  variable: "--font-cjk-sans",
  preload: false,
  display: "swap",
})

export const cjkSerif = Noto_Serif_SC({
  variable: "--font-cjk-serif",
  preload: false,
  display: "swap",
})
