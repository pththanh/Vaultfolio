"use client";

import { buttonClass } from "@/components/vf/ui";
import { useRun } from "@/components/vf/use-run";
import { syncDnseNow } from "./actions";

export function DnseSyncButton() {
  const [run, pending] = useRun();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => run(syncDnseNow)}
      className={buttonClass("outline", "w-full")}
    >
      {pending ? "Đang đồng bộ…" : "Đồng bộ ngay"}
    </button>
  );
}
