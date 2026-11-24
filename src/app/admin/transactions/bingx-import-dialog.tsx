"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, inputClass, selectClass } from "@/components/vf/form";
import { buttonClass } from "@/components/vf/ui";
import { parseDecimal } from "@/lib/calc/decimal";
import { formatDate, formatInt, formatQty } from "@/lib/format";
import type { BingxPreview, BingxPreviewRow } from "@/server/bingx/sync";
import { importBingxAction, previewBingxAction } from "./actions";

/** Import without a CoinGecko id; it can be set later in Cài đặt. */
const NO_REF = "__none";

interface Edit {
  include: boolean;
  /** "" = not chosen yet. */
  ref: string;
  /** null = follow the market value. */
  cost: string | null;
}

const initial = (r: BingxPreviewRow): Edit => ({
  include: !r.dust,
  ref:
    r.ref ??
    (r.candidates.length === 0
      ? NO_REF
      : r.candidates.length === 1
        ? r.candidates[0].id
        : ""),
  cost: null,
});

const costOf = (r: BingxPreviewRow, e: Edit): string => {
  if (e.cost !== null) return e.cost;
  const value =
    r.ref !== null
      ? r.value
      : (r.candidates.find((c) => c.id === e.ref)?.value ?? null);
  return value === null ? "" : formatInt(BigInt(value));
};

export function BingxImportDialog() {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<BingxPreview | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      const res = await previewBingxAction();
      if ("error" in res) {
        toast.error(res.error, { duration: 8_000 });
        setOpen(false);
        return;
      }
      setPreview(res.preview);
      setEdits(
        Object.fromEntries(res.preview.rows.map((r) => [r.asset, initial(r)])),
      );
    });
  const rows = preview?.rows ?? [];
  const patch = (asset: string, p: Partial<Edit>) =>
    setEdits((s) => ({ ...s, [asset]: { ...s[asset], ...p } }));
  const selected = rows.filter((r) => edits[r.asset]?.include);
  const complete = selected.every(
    (r) => edits[r.asset].ref && costOf(r, edits[r.asset]) !== "",
  );

  const confirm = () =>
    start(async () => {
      const res = await importBingxAction({
        rows: rows.map((r) => {
          const e = edits[r.asset];
          return {
            asset: r.asset,
            quantity: r.quantity,
            include: e.include,
            ref: e.ref === NO_REF || !e.ref ? null : e.ref,
            cost: costOf(r, e),
          };
        }),
      });
      if (res.error) {
        toast.error(res.error, { duration: 8_000 });
        return;
      }
      toast.success(res.message);
      setOpen(false);
    });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPreview(null);
          setOpen(true);
          load();
        }}
        className={buttonClass("outline")}
      >
        Nhập từ BingX
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              Nhập số dư đầu kỳ từ BingX
            </DialogTitle>
            <DialogDescription>
              Ví Spot, Funding và Futures USDT, gồm cả phần đang khoá trong lệnh chờ. Từ lúc
              nhập, lệnh và nạp/rút được đồng bộ hằng ngày. Chưa có gì được lưu
              cho tới khi bạn xác nhận.
            </DialogDescription>
          </DialogHeader>
          {!preview && (
            <p className="m-0 text-sm text-subtle">Đang đọc số dư BingX…</p>
          )}
          {preview && (
            <div className="flex flex-col gap-4">
              <p className="m-0 text-sm text-subtle">
                Ngày chốt:{" "}
                <span className="num">{formatDate(preview.date)}</span>
              </p>
              {preview.untracked.length > 0 && (
                <p className="m-0 rounded-lg bg-warn-bg p-3 text-[13px] text-warn-ink num">
                  Không được nhập:{" "}
                  {preview.untracked
                    .map(
                      (u) =>
                        `${u.type} ${formatQty(parseDecimal(u.usdt))} USDT`,
                    )
                    .join(", ")}
                </p>
              )}
              {rows.map((r) => {
                const e = edits[r.asset];
                if (!e) return null;
                return (
                  <fieldset
                    key={r.asset}
                    className="m-0 flex flex-col gap-2 rounded-lg border border-line p-3"
                  >
                    <label className="flex min-h-11 items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={e.include}
                        onChange={(ev) =>
                          patch(r.asset, { include: ev.target.checked })
                        }
                        className="size-5"
                      />
                      <strong>{r.asset}</strong>
                      <span className="num">
                        {formatQty(parseDecimal(r.quantity))}
                      </span>
                      {r.dust && (
                        <span className="text-subtle">dưới 10.000 ₫</span>
                      )}
                    </label>
                    {r.elsewhere !== "0" && (
                      <p className="m-0 text-[13px] text-warn-ink num">
                        Sổ đã có {formatQty(parseDecimal(r.elsewhere))}{" "}
                        {r.asset} ở tài khoản khác. Bỏ chọn nếu là cùng số coin
                        này.
                      </p>
                    )}
                    {e.include && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {r.ref === null && (
                          <Field label="Coin trên CoinGecko">
                            <select
                              value={e.ref}
                              onChange={(ev) =>
                                patch(r.asset, { ref: ev.target.value })
                              }
                              className={selectClass}
                            >
                              <option value="">Chọn…</option>
                              {r.candidates.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.id})
                                </option>
                              ))}
                              <option value={NO_REF}>
                                Gắn sau trong Cài đặt
                              </option>
                            </select>
                          </Field>
                        )}
                        <Field label="Tổng vốn (₫)">
                          <input
                            inputMode="numeric"
                            value={costOf(r, e)}
                            onChange={(ev) =>
                              patch(r.asset, { cost: ev.target.value })
                            }
                            className={`${inputClass} num`}
                          />
                        </Field>
                      </div>
                    )}
                  </fieldset>
                );
              })}
              <button
                type="button"
                disabled={pending || !complete}
                onClick={confirm}
                className={buttonClass("primary")}
              >
                {pending
                  ? "Đang nhập…"
                  : !complete
                    ? "Chọn coin và nhập vốn cho các mục ở trên"
                    : `Nhập ${selected.length} coin`}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
