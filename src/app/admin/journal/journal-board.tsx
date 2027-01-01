"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardTitle, PageHeader, buttonClass } from "@/components/vf/ui";
import {
  MOODS,
  journalStats,
  recentNotes,
  yearGrid,
  type JournalDay,
} from "@/lib/calc/journal";
import { formatDate, formatLongDate, todayVN } from "@/lib/format";
import { PeriodNav } from "../cashbook/month-nav";
import { JournalDialog } from "./journal-dialog";
import { MOOD_LABEL, MoodDot } from "./mood-dot";

const RECENT = 5;
const COLUMNS = Array.from({ length: 31 }, (_, i) => i + 1);

export function JournalBoard({
  year,
  prev,
  next,
  today,
  entries,
  todayEntry,
}: {
  year: number;
  prev: number | null;
  next: number | null;
  today: string;
  entries: JournalDay[];
  todayEntry: JournalDay | null;
}) {
  const [openDate, setOpenDate] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // On narrow screens the grid scrolls sideways: start with today in view.
  useEffect(() => {
    const box = scroller.current;
    const cell = box?.querySelector<HTMLElement>("[data-today]");
    if (!box || !cell) return;
    const b = box.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    box.scrollLeft += c.left - b.left - (b.width - c.width) / 2;
  }, [year]);

  const byDate = new Map(entries.map((e) => [e.date, e]));
  if (todayEntry) byDate.set(todayEntry.date, todayEntry);
  const stats = journalStats(entries);
  const recent = recentNotes(entries, RECENT);
  const href = (y: number | null) => y && `/admin/journal?year=${y}`;

  return (
    <>
      <PageHeader
        title="Nhật ký"
        description="Mỗi ngày một chấm: hôm nay bạn thấy thế nào, và vì sao"
        actions={
          <button
            type="button"
            // Not the `today` prop: the page may have been open since yesterday.
            onClick={() => setOpenDate(todayVN())}
            className={buttonClass("primary")}
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
            </svg>
            Hôm nay của bạn
          </button>
        }
      />

      <Card className="flex flex-col gap-[18px] max-sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PeriodNav
            label={String(year)}
            prev={href(prev) || null}
            next={href(next) || null}
            unit="Năm"
          />
          <dl className="m-0 flex flex-wrap gap-2">
            {MOODS.map((m) => (
              <Chip key={m} label={MOOD_LABEL[m]} value={stats[m]}>
                <MoodDot mood={m} size={10} />
              </Chip>
            ))}
            <Chip label="Ghi chú" value={stats.notes}>
              <MoodDot note size={10} />
            </Chip>
          </dl>
        </div>

        <div ref={scroller} className="overflow-x-auto pb-1">
          <div
            role="group"
            aria-label={`Lịch cảm xúc năm ${year}, bấm vào một ngày để viết nhật ký`}
            className="flex w-max flex-col gap-0.5"
          >
            <div aria-hidden="true" className="flex items-center">
              <span className="w-10 flex-none" />
              {COLUMNS.map((d) => (
                <span
                  key={d}
                  className="w-[30px] flex-none text-center text-[11px] text-subtle num"
                >
                  {d === 1 || d % 5 === 0 || d === 31 ? d : ""}
                </span>
              ))}
            </div>
            {yearGrid(year, today).map(({ month, days }) => (
              <div key={month} className="flex items-center">
                <span className="sticky left-0 z-10 flex h-[30px] w-10 flex-none items-center bg-surface text-[13px] font-semibold text-subtle">
                  T{month}
                </span>
                {days.map(({ date, future }) => {
                  const e = byDate.get(date);
                  const state = future
                    ? "chưa tới"
                    : `${e?.mood ? MOOD_LABEL[e.mood] : "chưa ghi"}${e?.note ? ", có ghi chú" : ""}`;
                  return (
                    <button
                      key={date}
                      type="button"
                      disabled={future}
                      data-today={date === today || undefined}
                      aria-current={date === today ? "date" : undefined}
                      aria-label={`${formatLongDate(date)}: ${state}`}
                      title={future ? undefined : formatLongDate(date)}
                      onClick={() => setOpenDate(date)}
                      className="inline-flex size-[30px] flex-none items-center justify-center rounded-full outline-none not-disabled:hover:bg-chip focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <MoodDot
                        mood={e?.mood}
                        note={!!e?.note}
                        future={future}
                        size={18}
                        ring={
                          date === openDate
                            ? "open"
                            : date === today
                              ? "today"
                              : undefined
                        }
                      />
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-3.5 text-[13px]">
          <ul className="m-0 flex list-none flex-wrap gap-x-[18px] gap-y-2 p-0 text-ink-2">
            {MOODS.map((m) => (
              <Legend key={m} label={MOOD_LABEL[m]}>
                <MoodDot mood={m} size={12} />
              </Legend>
            ))}
            <Legend label="Chưa ghi">
              <MoodDot size={12} />
            </Legend>
            <Legend label="Có ghi chú">
              <MoodDot mood="happy" note size={12} />
            </Legend>
            <Legend label="Hôm nay">
              <MoodDot size={12} ring="today" />
            </Legend>
          </ul>
          <span className="text-subtle num">
            Hôm nay, {formatDate(today)} · đã ghi {stats.days} ngày
            {year !== Number(today.slice(0, 4)) && ` trong ${year}`}
          </span>
        </div>
      </Card>

      <Card className="flex flex-col gap-1 max-sm:p-4">
        <CardTitle className="mb-2">Ghi chú gần đây</CardTitle>
        {recent.map((e) => (
          <button
            key={e.date}
            type="button"
            onClick={() => setOpenDate(e.date)}
            className="flex min-h-11 w-full items-start gap-4 border-t border-line-soft px-2 py-3 text-left hover:bg-well max-sm:gap-3"
          >
            <MoodDot mood={e.mood} note size={12} className="mt-1" />
            <span className="flex w-[104px] flex-none flex-col gap-0.5">
              <span className="text-sm font-semibold num">
                {formatDate(e.date)}
              </span>
              <span className="text-xs text-subtle">
                {formatLongDate(e.date).split(",")[0]}
              </span>
            </span>
            <span className="line-clamp-3 min-w-0 flex-1 text-sm leading-normal break-words whitespace-pre-line text-ink-2">
              {e.note}
            </span>
            <span className="flex-none text-[13px] font-semibold text-brand max-sm:hidden">
              Mở
            </span>
          </button>
        ))}
        {recent.length === 0 && (
          <p className="m-0 px-2 py-3 text-sm text-subtle">
            Chưa có ghi chú nào trong năm này.
          </p>
        )}
      </Card>

      <JournalDialog
        date={openDate}
        entry={(openDate && byDate.get(openDate)) || null}
        onClose={() => setOpenDate(null)}
      />
    </>
  );
}

function Chip({
  label,
  value,
  children,
}: {
  label: string;
  value: number;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 rounded-full bg-canvas px-3 py-1.5 text-[13px]">
      {children}
      <dt className="text-ink-2">{label}</dt>
      <dd className="m-0 font-bold num">{value}</dd>
    </div>
  );
}

function Legend({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <li className="inline-flex items-center gap-2">
      {children}
      {label}
    </li>
  );
}
