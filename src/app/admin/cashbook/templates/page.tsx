import type { Metadata } from "next";
import { Card, PageHeader, Pill } from "@/components/vf/ui";
import { formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  loadCashRows,
  loadCategories,
  loadQuickEntry,
} from "@/server/cashbook";
import { requireUser } from "@/server/session";
import { loadTemplates } from "@/server/templates";
import { CashbookTabs } from "../tabs";
import { TemplateActions } from "./template-controls";

export const metadata: Metadata = { title: "Mẫu ghi chép" };

export default async function TemplatesPage() {
  const user = await requireUser();
  const [templates, data, rows, categories] = await Promise.all([
    loadTemplates(user.id),
    loadQuickEntry(user.id),
    loadCashRows(user.id),
    loadCategories(user.id),
  ]);
  const usable = new Map(data.templates.map((t) => [t.id, t.fill]));
  const wallet = new Map(rows.wallets.map((w) => [w.id, w.name]));
  const account = new Map(data.accounts.map((a) => [a.id, a.name]));
  const category = new Map(categories.map((c) => [c.id, c]));
  const iconOf = new Map(data.categories.map((c) => [c.id, c.icon]));

  return (
    <>
      <PageHeader
        title="Thu chi"
        description="Những khoản hay ghi: chạm một mẫu trong form Ghi chép để điền sẵn"
      />
      <CashbookTabs active="/admin/cashbook/templates" />

      {templates.length === 0 ? (
        <Card className="text-sm text-subtle">
          Chưa có mẫu nào. Trong form Ghi chép, điền như bình thường rồi bấm “☆
          Lưu làm mẫu”.
        </Card>
      ) : (
        <section aria-label="Danh sách mẫu" className="flex flex-col gap-3">
          {templates.map((t, i) => {
            const fill = usable.get(t.id);
            const transfer = t.type === "transfer";
            const income = t.type === "income";
            const c = t.categoryId ? category.get(t.categoryId) : undefined;
            const detail = transfer
              ? `${t.walletId ? wallet.get(t.walletId) : account.get(t.fromAccountId!)} → ${t.toWalletId ? wallet.get(t.toWalletId) : account.get(t.toAccountId!)}`
              : `${c?.name ?? ""} · ${wallet.get(t.walletId!) ?? ""}`;
            return (
              <article
                key={t.id}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border border-line bg-surface px-[22px] py-4",
                  !fill && "opacity-70",
                )}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h2 className="m-0 flex min-w-0 items-center gap-2 text-base font-semibold">
                    <span aria-hidden="true">
                      {transfer ? "⇄" : (iconOf.get(t.categoryId!) ?? "•")}
                    </span>
                    <span className="truncate">{t.name}</span>
                    {!fill && <Pill tone="err">Không dùng được</Pill>}
                  </h2>
                  <span className="text-[13px] text-subtle">
                    {detail}
                    {t.note && ` · ${t.note}`}
                  </span>
                  {!fill && (
                    <span className="text-[13px] text-loss">
                      Ví, tài khoản hoặc hạng mục của mẫu đã lưu trữ/ẩn. Xoá rồi
                      lưu lại mẫu mới.
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span
                    className={cn(
                      "text-base font-bold num",
                      transfer
                        ? "text-ink"
                        : income
                          ? "text-gain"
                          : "text-loss",
                    )}
                  >
                    {t.amount === null
                      ? "Nhập khi dùng"
                      : transfer
                        ? formatInt(t.amount)
                        : `${income ? "▲ +" : "▼ −"}${formatInt(t.amount)}`}
                  </span>
                  <TemplateActions
                    id={t.id}
                    name={t.name}
                    fill={fill ?? null}
                    today={data.today}
                    first={i === 0}
                    last={i === templates.length - 1}
                  />
                </div>
              </article>
            );
          })}
        </section>
      )}
    </>
  );
}
