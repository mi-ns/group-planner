import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "페이지를 찾을 수 없어요 | 그룹 플래너",
};

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <section className="empty-card w-full max-w-lg">
        <span className="empty-kicker">404</span>
        <h1 className="my-3 text-2xl font-bold text-foreground">페이지를 찾을 수 없어요</h1>
        <p>주소를 확인하거나 홈으로 돌아가 주세요.</p>
        <Link className="primary-button" href="/">그룹 플래너 홈으로</Link>
      </section>
    </main>
  );
}
