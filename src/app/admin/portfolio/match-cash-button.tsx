"use client";

import { useRun } from "@/components/vf/use-run";
import { matchDnseCashAction } from "./actions";

export function MatchCashButton({ label }: { label: string }) {
  const [run, pending] = useRun();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => run(matchDnseCashAction)}
      className="inline-flex min-h-11 items-center self-start text-[13px] font-semibold text-brand hover:underline disabled:opacity-50"
    >
      {pending ? "Đang lưu…" : label}
    </button>
  );
}
