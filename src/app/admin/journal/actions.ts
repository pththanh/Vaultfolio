"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/components/vf/use-form-action";
import { formatDate } from "@/lib/format";
import {
  deleteJournalEntry,
  journalDateSchema,
  journalFormSchema,
  saveJournalEntry,
} from "@/server/journal";
import { LedgerError } from "@/server/ledger";
import { requireUser } from "@/server/session";

async function run(
  fn: (userId: string) => Promise<string>,
): Promise<ActionResult> {
  const user = await requireUser();
  try {
    const message = await fn(user.id);
    revalidatePath("/admin/journal");
    return { ok: true, message };
  } catch (err) {
    if (err instanceof LedgerError) return { error: err.message };
    if (err instanceof z.ZodError)
      return { error: err.issues[0]?.message ?? "Dữ liệu không hợp lệ" };
    throw err;
  }
}

export async function saveJournalAction(input: {
  date: string;
  mood: string;
  note: string;
}): Promise<ActionResult> {
  return run(async (userId) => {
    const form = journalFormSchema.parse(input);
    const result = await saveJournalEntry(userId, form);
    return `Đã ${result === "saved" ? "lưu" : "xoá"} nhật ký ${formatDate(form.date)}`;
  });
}

export async function deleteJournalAction(date: string): Promise<ActionResult> {
  return run(async (userId) => {
    const d = journalDateSchema.parse(date);
    await deleteJournalEntry(userId, d);
    return `Đã xoá nhật ký ${formatDate(d)}`;
  });
}
