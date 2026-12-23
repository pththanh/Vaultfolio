import { formatInt } from "@/lib/format";

/** The columns of entry_templates that fill the form. */
export interface TemplateRow {
  type: string;
  amount: bigint | null;
  walletId: string | null;
  fromAccountId: string | null;
  toWalletId: string | null;
  toAccountId: string | null;
  categoryId: string | null;
  eventId: string | null;
  fee: bigint | null;
  note: string | null;
  excludeFromReport: boolean;
}

/** Quick-entry form values a template sets; amounts as typed ("35.000"). */
export type TemplateFill =
  | {
      type: "expense" | "income";
      amount: string;
      walletId: string;
      categoryId: string;
      eventId: string;
      note: string;
      excludeFromReport: boolean;
    }
  | {
      type: "transfer";
      amount: string;
      from: string;
      to: string;
      fee: string;
      note: string;
    };

/** Ids the form can offer right now: active wallets, usable categories, current events. */
export interface Usable {
  wallets: ReadonlySet<string>;
  accounts: ReadonlySet<string>;
  categories: ReadonlySet<string>;
  events: ReadonlySet<string>;
}

const typed = (v: bigint | null) => (v === null ? "" : formatInt(v));

/** Form values of a template, or null when it points at something no longer offered. */
export function templateFill(r: TemplateRow, ok: Usable): TemplateFill | null {
  const has = (set: ReadonlySet<string>, id: string | null) =>
    id === null || set.has(id);
  if (
    !has(ok.wallets, r.walletId) ||
    !has(ok.wallets, r.toWalletId) ||
    !has(ok.accounts, r.fromAccountId) ||
    !has(ok.accounts, r.toAccountId) ||
    !has(ok.categories, r.categoryId)
  )
    return null;
  const note = r.note ?? "";
  if (r.type === "transfer")
    return {
      type: "transfer",
      amount: typed(r.amount),
      from: r.walletId ? `wallet:${r.walletId}` : `account:${r.fromAccountId}`,
      to: r.toWalletId ? `wallet:${r.toWalletId}` : `account:${r.toAccountId}`,
      fee: typed(r.fee),
      note,
    };
  if (
    (r.type !== "expense" && r.type !== "income") ||
    !r.walletId ||
    !r.categoryId
  )
    return null;
  return {
    type: r.type,
    amount: typed(r.amount),
    walletId: r.walletId,
    categoryId: r.categoryId,
    eventId: r.eventId && ok.events.has(r.eventId) ? r.eventId : "",
    note,
    excludeFromReport: r.excludeFromReport,
  };
}
