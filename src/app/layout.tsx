import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={schibsted.variable}>
      <body>{children}</body>
    </html>
  );
}
