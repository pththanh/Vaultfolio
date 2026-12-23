import "server-only";
import { and, asc, eq, max, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { entryTemplates, type EntryTemplate } from "@/db/schema";
import { CATEGORY_KINDS } from "@/lib/calc/cashbook/types";
import {
  endpoint,
  getOwnedCategory,
  getOwnedEvent,
  getOwnedWallet,
  note,
  optionalAmount,
  optionalId,
  type Tx,
} from "./cashbook";
import { getOwnedAccount, LedgerError } from "./ledger";

const name = z
  .string({ error: "Đặt tên cho mẫu" })
  .trim()
  .min(1, "Đặt tên cho mẫu")
  .max(60, "Tên mẫu tối đa 60 ký tự");

export const templateFormSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal(CATEGORY_KINDS),
    name,
    amount: optionalAmount,
    walletId: z.string().min(1, "Chọn ví"),
    categoryId: z.string().min(1, "Chọn hạng mục"),
    eventId: optionalId,
    note,
    excludeFromReport: z
      .literal("on")
      .optional()
      .transform((v) => v === "on"),
  }),
  z.object({
    type: z.literal("transfer"),
    name,
    amount: optionalAmount,
    from: endpoint,
    to: endpoint,
    fee: optionalAmount,
    note,
  }),
]);
export type TemplateForm = z.infer<typeof templateFormSchema>;

export function loadTemplates(userId: string): Promise<EntryTemplate[]> {
  return db
    .select()
    .from(entryTemplates)
    .where(eq(entryTemplates.userId, userId))
    .orderBy(asc(entryTemplates.sortOrder), asc(entryTemplates.createdAt));
}

async function getOwnedTemplate(
  tx: Tx,
  userId: string,
  id: string,
): Promise<EntryTemplate> {
  const row = z.uuid().safeParse(id).success
    ? await tx.query.entryTemplates.findFirst({
        where: and(
          eq(entryTemplates.id, id),
          eq(entryTemplates.userId, userId),
        ),
      })
    : undefined;
  if (!row) throw new LedgerError("Mẫu không tồn tại");
  return row;
}

async function assertFreeName(
  tx: Tx,
  userId: string,
  value: string,
  except?: string,
) {
  const taken = await tx.query.entryTemplates.findFirst({
    where: and(
      eq(entryTemplates.userId, userId),
      eq(entryTemplates.name, value),
      except ? ne(entryTemplates.id, except) : undefined,
    ),
  });
  if (taken) throw new LedgerError(`Đã có mẫu tên "${value}"`);
}

async function activeWallet(tx: Tx, userId: string, id: string) {
  const w = await getOwnedWallet(tx, userId, id);
  if (w.archivedAt) throw new LedgerError(`Ví "${w.name}" đã lưu trữ`);
}

/** Same rules as an entry, minus the date. */
async function templateValues(tx: Tx, userId: string, form: TemplateForm) {
  if (form.type !== "transfer") {
    await activeWallet(tx, userId, form.walletId);
    const c = await getOwnedCategory(tx, userId, form.categoryId);
    if (c.kind !== form.type)
      throw new LedgerError("Hạng mục không khớp loại thu/chi");
    if (c.archivedAt) throw new LedgerError(`Hạng mục "${c.name}" đang ẩn`);
    if (form.eventId) await getOwnedEvent(tx, userId, form.eventId);
    return {
      walletId: form.walletId,
      categoryId: form.categoryId,
      eventId: form.eventId ?? null,
      excludeFromReport: form.excludeFromReport,
    };
  }
  const { from, to } = form;
  if (from.kind === "account" && to.kind === "account")
    throw new LedgerError("Một đầu chuyển khoản phải là ví");
  if (from.kind === to.kind && from.id === to.id)
    throw new LedgerError("Ví nguồn và ví đích phải khác nhau");
  for (const end of [from, to]) {
    if (end.kind === "wallet") await activeWallet(tx, userId, end.id);
    else {
      const account = z.uuid().safeParse(end.id).success
        ? await getOwnedAccount(tx, userId, end.id)
        : null;
      if (!account) throw new LedgerError("Tài khoản không tồn tại");
      if (account.type === "bank")
        throw new LedgerError(
          "Gửi tiết kiệm: chọn nguồn tiền ở màn hình Tiết kiệm",
        );
    }
  }
  return {
    walletId: from.kind === "wallet" ? from.id : null,
    fromAccountId: from.kind === "account" ? from.id : null,
    toWalletId: to.kind === "wallet" ? to.id : null,
    toAccountId: to.kind === "account" ? to.id : null,
    // A fee is only booked when money leaves a wallet.
    fee: from.kind === "wallet" ? form.fee : null,
  };
}

export async function saveTemplate(
  userId: string,
  form: TemplateForm,
): Promise<void> {
  await db.transaction(async (tx) => {
    await assertFreeName(tx, userId, form.name);
    const values = await templateValues(tx, userId, form);
    const [{ last }] = await tx
      .select({ last: max(entryTemplates.sortOrder) })
      .from(entryTemplates)
      .where(eq(entryTemplates.userId, userId));
    await tx.insert(entryTemplates).values({
      userId,
      name: form.name,
      type: form.type,
      amount: form.amount,
      note: form.note || null,
      sortOrder: (last ?? -1) + 1,
      ...values,
    });
  });
}

export async function renameTemplate(
  userId: string,
  id: string,
  raw: string,
): Promise<void> {
  const value = name.parse(raw);
  await db.transaction(async (tx) => {
    await getOwnedTemplate(tx, userId, id);
    await assertFreeName(tx, userId, value, id);
    await tx
      .update(entryTemplates)
      .set({ name: value })
      .where(eq(entryTemplates.id, id));
  });
}

export async function moveTemplate(
  userId: string,
  id: string,
  by: -1 | 1,
): Promise<void> {
  await db.transaction(async (tx) => {
    await getOwnedTemplate(tx, userId, id);
    const rows = await tx
      .select()
      .from(entryTemplates)
      .where(eq(entryTemplates.userId, userId))
      .orderBy(asc(entryTemplates.sortOrder), asc(entryTemplates.createdAt));
    const i = rows.findIndex((r) => r.id === id);
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    for (const [order, r] of rows.entries())
      if (r.sortOrder !== order)
        await tx
          .update(entryTemplates)
          .set({ sortOrder: order })
          .where(eq(entryTemplates.id, r.id));
  });
}

export async function deleteTemplate(
  userId: string,
  id: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await getOwnedTemplate(tx, userId, id);
    await tx.delete(entryTemplates).where(eq(entryTemplates.id, id));
  });
}
