import type { Mood } from "@/lib/calc/journal";
import { cn } from "@/lib/utils";

export const MOOD_LABEL: Record<Mood, string> = {
  happy: "Vui",
  normal: "Bình thường",
  sad: "Buồn",
};

const COLOR: Record<Mood, string> = {
  happy: "bg-mood-happy",
  normal: "bg-mood-normal",
  sad: "bg-mood-sad",
};

const RING = {
  today: "ring-2 ring-brand ring-offset-2 ring-offset-surface",
  open: "ring-2 ring-ink ring-offset-2 ring-offset-surface",
};

/** Decorative: always pair it with text or an aria-label. */
export function MoodDot({
  mood,
  note,
  future,
  size,
  ring,
  className,
}: {
  mood?: Mood | null;
  note?: boolean;
  future?: boolean;
  size: number;
  ring?: keyof typeof RING;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={cn(
        "inline-flex flex-none items-center justify-center rounded-full",
        future ? "bg-chip" : mood ? COLOR[mood] : "bg-line",
        ring && RING[ring],
        className,
      )}
    >
      {note && <span className="size-1.5 rounded-full bg-white" />}
    </span>
  );
}
