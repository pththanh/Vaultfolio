import { Pill, type PillTone } from "@/components/vf/ui";
import type { JobRun } from "@/db/schema";
import { parseDecimal } from "@/lib/calc/decimal";
import type { DnseSyncData } from "@/lib/calc/dnse";
import { formatDateTimeWithDay, formatQty } from "@/lib/format";
import { DnseSyncButton } from "./dnse-controls";

export function DnseCard({
  last,
  lastRun,
}: {
  last: DnseSyncData["last"] | null;
  lastRun: JobRun | null;
}) {
  const status: { label: string; tone: PillTone } =
    lastRun?.status === "error"
      ? { label: "Lỗi", tone: "err" }
      : !last
        ? { label: "Chưa đồng bộ", tone: "idle" }
        : last.diffs.length
          ? { label: `Lệch ${last.diffs.length} mã`, tone: "warn" }
          : last.warnings.length
            ? { label: "Có cảnh báo", tone: "warn" }
            : { label: "✓ Khớp số lượng", tone: "ok" };

  return (
    <article className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-semibold tracking-[0.04em] text-subtle uppercase">
            Tài khoản chứng khoán
          </span>
          <h2 className="m-0 text-base font-bold">DNSE</h2>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>
      <dl className="m-0 flex flex-col gap-1.5 text-[13px]">
        {[
          [
            "Đồng bộ cuối",
            last ? formatDateTimeWithDay(new Date(last.at)) : "—",
          ],
          ["Lịch", "15:30, thứ Hai – thứ Sáu"],
          ["Giao dịch mới", last ? String(last.newTx) : "—"],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <dt className="text-subtle">{k}</dt>
            <dd className="m-0 text-right font-semibold num">{v}</dd>
          </div>
        ))}
      </dl>
      {lastRun?.status === "error" && (
        <p className="m-0 text-[13px] text-err-ink">{lastRun.error}</p>
      )}
      {last && last.diffs.length > 0 && (
        <div className="flex flex-col gap-1 rounded-lg bg-warn-bg p-3 text-[13px] text-warn-ink num">
          <span>
            DNSE so với sổ (có thể do cổ tức cổ phiếu, quyền mua — hãy ghi tay):
          </span>
          {last.diffs.map((d) => {
            const diff = parseDecimal(d.diff);
            return (
              <span key={d.symbol}>
                <strong>{d.symbol}</strong> {diff > 0n ? "+" : ""}
                {formatQty(diff)} cp
              </span>
            );
          })}
        </div>
      )}
      {last && last.warnings.length > 0 && (
        <ul className="m-0 pl-5 text-[13px] text-warn-ink">
          {last.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <DnseSyncButton />
    </article>
  );
}
