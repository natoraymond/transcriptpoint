import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import SiteFooter from "./components/site-footer";
import SessionTimeoutManager from "./components/session-timeout-manager";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TranscriptPoint | Your Academic Records, Simplified",
  description: "Request and track your academic transcript through TranscriptPoint’s simple online portal for students and alumni.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <SessionTimeoutManager />
        <div id="site-content" suppressHydrationWarning>{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}