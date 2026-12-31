import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { LOOK_COOKIE, lookFrom } from "@/server/look";
import "./globals.css";

const schibsted = localFont({
  src: "./fonts/schibsted-grotesk-latin-wght-normal.woff2",
  variable: "--font-schibsted",
  weight: "400 900",
});

export const metadata: Metadata = {
  title: { default: "Trackitari", template: "%s, Trackitari" },
  description: "Every hour you work gets billed, and every bill gets paid.",
};

export const viewport: Viewport = { themeColor: "#0b3a44" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const look = lookFrom((await cookies()).get(LOOK_COOKIE)?.value);
  return (
    <html lang="en" className={schibsted.variable} data-look={look === "device" ? undefined : look}>
      <body>{children}</body>
    </html>
  );
}
