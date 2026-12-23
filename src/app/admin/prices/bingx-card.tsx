import Link from "next/link";
import { Pill, buttonClass, type PillTone } from "@/components/vf/ui";
import type { JobRun } from "@/db/schema";
import type { BingxSyncData } from "@/lib/calc/bingx";
import { parseDecimal } from "@/lib/calc/decimal";
import { formatDateTimeWithDay, formatQty, formatVnd } from "@/lib/format";
import { BingxAdjustDialog, BingxSyncButton } from "./bingx-controls";

const WALLET_LABEL: Record<string, string> = {
  stdFutures: "Standard Futures",
  USDTMPerp: "USDT-M Perp",
  coinMPerp: "Coin-M Perp",
  copyTrading: "Copy trading",
  grid: "Grid",
};

export function BingxCard({
  data,
  lastRun,
}: {
  /** null = the opening balance has not been imported. */
  data: BingxSyncData | null;
  lastRun: JobRun | null;
}) {
  const last = data?.last;
  const status: { label: string; tone: PillTone } = !data
    ? { label: "Chưa nhập", tone: "idle" }
    : lastRun?.status === "error"
      ? { label: "Lỗi", tone: "err" }
      : !last
        ? { label: "Chưa đồng bộ", tone: "idle" }
        : last.diffs.length
          ? { label: `Lệch ${last.diffs.length} coin`, tone: "warn" }
          : last.warnings.length
            ? { label: "Có cảnh báo", tone: "warn" }
            : { label: "✓ Khớp số dư", tone: "ok" };
  const untracked =
    last?.untracked.reduce((s, u) => s + parseDecimal(u.usdt), 0n) ?? 0n;

  return (
    <article className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-semibold tracking-[0.04em] text-subtle uppercase">
            Tài khoản sàn
          </span>
          <h2 className="m-0 text-base font-bold">BingX</h2>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>
      <dl className="m-0 flex flex-col gap-1.5 text-[13px]">
        {[
          [
            "Đồng bộ cuối",
            last ? formatDateTimeWithDay(new Date(last.at)) : "—",
          ],
          ["Lịch", "07:00 hằng ngày"],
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
      {last?.diffs.map((d) => {
        const diff = parseDecimal(d.diff);
        return (
          <div
            key={d.asset}
            className="flex flex-wrap items-center justify-between gap-2 text-[13px]"
          >
            <span className="num">
              <strong>{d.asset}</strong> {diff > 0n ? "+" : ""}
              {formatQty(diff)}
              {d.valueVnd !== null && (
                <span className="text-subtle">
                  {" "}
                  · {formatVnd(BigInt(d.valueVnd))}
                </span>
              )}
            </span>
            <BingxAdjustDialog
              asset={d.asset}
              quantity={formatQty(diff)}
              incoming={diff > 0n}
            />
          </div>
        );
      })}
      {last && last.untracked.length > 0 && (
        <p className="m-0 rounded-lg bg-warn-bg p-3 text-[13px] text-warn-ink num">
          Có tài sản BingX chưa theo dõi: {formatQty(untracked)} USDT (
          {last.untracked
            .map(
              (u) =>
                `${WALLET_LABEL[u.type] ?? u.type} ${formatQty(parseDecimal(u.usdt))}`,
            )
            .join(", ")}
          )
        </p>
      )}
      {last && last.warnings.length > 0 && (
        <ul className="m-0 pl-5 text-[13px] text-warn-ink">
          {last.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {data ? (
        <BingxSyncButton />
      ) : (
        <Link
          href="/admin/transactions"
          className={buttonClass("outline", "w-full")}
        >
          Nhập từ BingX ở Giao dịch
        </Link>
      )}
    </article>
  );
}
