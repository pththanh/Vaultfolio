"use server";

import { revalidatePath } from "next/cache";
import { matchDnseCash } from "@/server/dnse/sync";
import { LedgerError } from "@/server/ledger";
import { requireUser } from "@/server/session";
import type { FormState } from "../transactions/actions";

/** Track, or correct, the cash of the user's own DNSE account. */
export async function matchDnseCashAction(): Promise<FormState> {
  const user = await requireUser();
  try {
    await matchDnseCash(user.id);
  } catch (err) {
    if (err instanceof LedgerError) return { error: err.message };
    throw err;
  }
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Đã khớp tiền theo DNSE", nonce: Date.now() };
}
