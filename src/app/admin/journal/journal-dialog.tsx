"use client";

import { useRef, useState, type RefObject } from "react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, textareaClass } from "@/components/vf/form";
import { buttonClass } from "@/components/vf/ui";
import { useRun } from "@/components/vf/use-run";
import {
  MAX_JOURNAL_NOTE,
  MOODS,
  type JournalDay,
  type Mood,
} from "@/lib/calc/journal";
import { formatDate, formatLongDate, todayVN } from "@/lib/format";
import { cn } from "@/lib/utils";
import { deleteJournalAction, saveJournalAction } from "./actions";
import { MOOD_LABEL, MoodDot } from "./mood-dot";

/** One day of the journal; closing without saving drops the changes. */
export function JournalDialog({
  date,
  entry,
  onClose,
}: {
  /** null = closed. */
  date: string | null;
  entry: JournalDay | null;
  onClose: () => void;
}) {
  const noteRef = useRef<HTMLTextAreaElement>(null);
  return (
    <Dialog open={date !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        initialFocus={noteRef}
        className="top-auto bottom-0 left-0 max-h-[92dvh] max-w-full translate-x-0 translate-y-0 overflow-y-auto rounded-b-none p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] max-sm:top-auto max-sm:bottom-[var(--vv-bottom,0px)] max-sm:max-h-[calc(var(--vv-height,100dvh)*0.94)] sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-[520px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-b-xl sm:p-6"
      >
        {date && (
          <DayForm
            key={date}
            date={date}
            entry={entry}
            noteRef={noteRef}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DayForm({
  date,
  entry,
  noteRef,
  onClose,
}: {
  date: string;
  entry: JournalDay | null;
  noteRef: RefObject<HTMLTextAreaElement | null>;
  onClose: () => void;
}) {
  const [mood, setMood] = useState<Mood | null>(entry?.mood ?? null);
  const [note, setNote] = useState(entry?.note ?? "");
  const [run, pending] = useRun();
  const empty = !mood && !note.trim();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveJournalAction({ date, mood: mood ?? "", note }), onClose);
      }}
      className="flex min-w-0 flex-col gap-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <DialogDescription className="text-[13px] font-medium text-subtle">
            {formatLongDate(date).split(",")[0]}
          </DialogDescription>
          <div className="flex items-center gap-2.5">
            <DialogTitle className="text-[22px] font-bold num">
              {formatDate(date)}
            </DialogTitle>
            {date === todayVN() && (
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-ink">
                Hôm nay
              </span>
            )}
          </div>
        </div>
        <DialogClose
          aria-label="Đóng"
          className="inline-flex size-11 flex-none items-center justify-center rounded-lg bg-canvas text-ink hover:bg-chip"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </DialogClose>
      </div>

      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-2.5 p-0 text-sm font-semibold">
          Bạn thấy thế nào?
        </legend>
        <div className="grid grid-cols-3 gap-2.5">
          {MOODS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mood === m}
              onClick={() => setMood(mood === m ? null : m)}
              className={cn(
                "flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-xl px-1 py-2.5 text-sm font-semibold ring-inset",
                mood === m
                  ? "bg-canvas ring-2 ring-ink"
                  : "bg-surface ring-1 ring-field hover:bg-well",
              )}
            >
              <MoodDot mood={m} size={22} />
              {MOOD_LABEL[m]}
            </button>
          ))}
        </div>
      </fieldset>

      <Field label="Viết vài dòng" className="gap-2 text-sm text-ink">
        <textarea
          ref={noteRef}
          rows={6}
          maxLength={MAX_JOURNAL_NOTE}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Điều gì khiến bạn vui, buồn hay bận lòng hôm nay? Viết ra cho nhẹ lòng."
          className={cn(textareaClass, "leading-relaxed sm:text-[15px]")}
        />
      </Field>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4">
        {entry && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => deleteJournalAction(date), onClose)}
            className={buttonClass("ghost", "px-3 text-err-ink")}
          >
            Xoá
          </button>
        )}
        <div className="ml-auto flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className={buttonClass("outline")}
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={pending || (empty && !entry)}
            className={buttonClass("primary")}
          >
            Lưu
          </button>
        </div>
      </div>

      <p className="m-0 flex gap-2 text-xs leading-normal text-subtle">
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 flex-none"
        >
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
        Nhật ký là dữ liệu riêng tư, chỉ bạn xem được.
      </p>
    </form>
  );
}
