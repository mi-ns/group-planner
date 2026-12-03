import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const siteHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const title = "그룹 플래너 | 함께 계획하고, 각자의 활동을 기록해요";
const description = "친구들과 공동 목표를 세우고 각자의 활동과 성취를 기록하고 공유하세요. 목표 관리, 달력, AI 리포트를 한 곳에서.";

export const metadata: Metadata = {
  ...(siteHost ? { metadataBase: new URL(`https://${siteHost}`) } : {}),
  title,
  description,
  openGraph: { title, description, siteName: "그룹 플래너", locale: "ko_KR", type: "website" },
  twitter: { card: "summary_large_image", title, description, images: [{ url: "/opengraph-image", alt: "함께 계획하고, 각자의 활동을 기록해요. 동물 친구들과 달력 일러스트" }] },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="antialiased">{children}<Analytics /></body>
    </html>
  );
}
