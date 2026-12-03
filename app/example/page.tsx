import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, BookOpen, CalendarDays, Check, ChevronDown } from "lucide-react";
import styles from "./example.module.css";

export const metadata: Metadata = {
  title: "퇴근 후 책모임 · 예시 모임 | 그룹 플래너",
  description: "세 사람이 같은 독서 목표에 참여하고 각자의 목표량과 활동 기록을 관리하는 예시를 둘러보세요.",
};

const members = {
  sua: { name: "수아", avatar: "fox", target: 60 },
  taeoh: { name: "태오", avatar: "bear", target: 90 },
  yujin: { name: "유진", avatar: "rabbit", target: 45 },
};

type ReadingRecord = {
  date: string;
  member: keyof typeof members;
  pages: number;
  note: string;
};

// Illustrative check-ins for one completed week, newest first.
const records: ReadingRecord[] = [
  { date: "2026-11-29", member: "sua", pages: 16, note: "마지막 장까지 다 읽었다. 모임에서 나눌 문장도 골라 뒀다." },
  { date: "2026-11-28", member: "yujin", pages: 20, note: "동네 도서관 창가에서 지난번에 멈춘 장을 마저 읽었다." },
  { date: "2026-11-27", member: "taeoh", pages: 15, note: "퇴근길에 한 장 더. 다음 장은 주말에 천천히 읽어야지." },
  { date: "2026-11-26", member: "sua", pages: 20, note: "어제 접어 둔 페이지부터 이어 읽었다." },
  { date: "2026-11-25", member: "taeoh", pages: 24, note: "점심시간에 읽다가 인상 깊은 문장을 옮겨 적었다." },
  { date: "2026-11-24", member: "yujin", pages: 25, note: "약속 전에 시간이 남아 카페에서 두 장을 읽었다." },
  { date: "2026-11-23", member: "sua", pages: 24, note: "이번 주에 읽을 책을 정하고 첫 장을 펼쳤다." },
  { date: "2026-11-23", member: "taeoh", pages: 30, note: "출근길과 퇴근길에 나눠 읽었다." },
];

const dateLabel = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  weekday: "short",
  timeZone: "Asia/Seoul",
});

function RecordList({ entries }: { entries: ReadingRecord[] }) {
  return (
    <ul className={styles.records}>
      {entries.map(({ date, member, pages, note }) => (
        <li key={`${date}-${member}`}>
          <div className={styles.recordLine}>
            <strong>{members[member].name} <span>{pages}쪽</span></strong>
            <time dateTime={date}>{dateLabel.format(new Date(date))}</time>
          </div>
          <p>{note}</p>
        </li>
      ))}
    </ul>
  );
}

export default function ExampleGroupPage() {
  const progress = Object.entries(members).map(([id, member]) => ({
    ...member,
    pages: records.filter(record => record.member === id).reduce((sum, record) => sum + record.pages, 0),
  }));
  const completed = progress.filter(member => member.pages >= member.target).length;

  return (
    <main className={styles.page}>
      <Link href="/" className={styles.back}><ArrowLeft size={16} aria-hidden="true" /> 그룹 플래너 홈</Link>
      <header className={styles.intro}>
        <p className={styles.eyebrow}>예시 모임</p>
        <h1>퇴근 후 책모임</h1>
        <p>세 친구가 각자 정한 분량만큼 책을 읽고 남긴 한 주의 기록입니다. 이름과 활동은 예시로 구성했습니다.</p>
      </header>

      <div className={styles.columns}>
        <section className={styles.panel} aria-labelledby="reading-goal">
          <div className={styles.goalHeading}>
            <span className={styles.bookIcon}><BookOpen size={27} aria-hidden="true" /></span>
            <div>
              <p className={styles.caption}>주간 공동 목표</p>
              <h2 id="reading-goal">매주 책 읽기</h2>
            </div>
          </div>
          <p className={styles.period}><CalendarDays size={15} aria-hidden="true" />2026년 11월 23일 – 11월 29일</p>
          <div className={styles.memberHeading}>
            <h3>참여자 진행도</h3>
            <span>{progress.length}명 중 {completed}명 달성</span>
          </div>
          <ul className={styles.participants}>
            {progress.map(({ name, avatar, pages, target }) => (
              <li key={name}>
                <Image src={`/avatar-${avatar}-original.webp`} alt="" width={44} height={44} sizes="44px" className={styles.avatar} />
                <div className={styles.participantData}>
                  <div className={styles.memberLine}>
                    <strong>{name}</strong>
                    {pages >= target && <span className={styles.done}><Check size={13} aria-hidden="true" />달성</span>}
                    <span className={styles.count}><b>{pages}</b> / {target}쪽 <span className={styles.percent}>({Math.round(pages / target * 100)}%)</span></span>
                  </div>
                  <progress aria-label={`${name}의 주간 독서 목표`} value={pages} max={target} className={pages >= target ? styles.full : styles.partial} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.panel} aria-labelledby="group-records">
          <div className={styles.recordHeading}>
            <h2 id="group-records">활동 기록</h2>
            <span>{records.length}건</span>
          </div>
          <RecordList entries={records.slice(0, 3)} />
          <details className={styles.earlier}>
            <summary>이전 기록 {records.length - 3}건 <ChevronDown size={16} aria-hidden="true" /></summary>
            <RecordList entries={records.slice(3)} />
          </details>
        </section>
      </div>
    </main>
  );
}
