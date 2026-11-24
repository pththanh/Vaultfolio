"use client";

import { Field, inputClass } from "@/components/vf/form";
import { Modal, linkBtn } from "@/components/vf/modal";
import { buttonClass } from "@/components/vf/ui";
import { useFormAction } from "@/components/vf/use-form-action";
import { useRun } from "@/components/vf/use-run";
import { adjustBingxAction, syncBingxNow } from "./actions";

export function BingxSyncButton() {
  const [run, pending] = useRun();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => run(syncBingxNow)}
      className={buttonClass("outline", "w-full")}
    >
      {pending ? "Đang đồng bộ…" : "Đồng bộ ngay"}
    </button>
  );
}

export function BingxAdjustDialog({
  asset,
  quantity,
  incoming,
}: {
  asset: string;
  quantity: string;
  incoming: boolean;
}) {
  return (
    <Modal
      title={`Điều chỉnh ${asset}`}
      description={
        incoming
          ? `BingX có nhiều hơn sổ ${quantity} ${asset}. Sẽ ghi một giao dịch mua ngày hôm nay.`
          : `BingX có ít hơn sổ (${quantity} ${asset}). Sẽ ghi một giao dịch bán theo giá vốn, không phát sinh lãi/lỗ.`
      }
      trigger="Tạo giao dịch điều chỉnh"
      triggerClassName={linkBtn}
    >
      {(close) => (
        <AdjustForm asset={asset} incoming={incoming} close={close} />
      )}
    </Modal>
  );
}

function AdjustForm({
  asset,
  incoming,
  close,
}: {
  asset: string;
  incoming: boolean;
  close: () => void;
}) {
  const [, action, pending] = useFormAction(adjustBingxAction, close);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="asset" value={asset} />
      {incoming && (
        <Field
          label="Tổng vốn (₫)"
          hint="Số VND thực trả, vd khi mua qua P2P. Để trống = theo giá thị trường."
        >
          <input
            name="total"
            inputMode="numeric"
            className={`${inputClass} num`}
          />
        </Field>
      )}
      <button
        type="submit"
        disabled={pending}
        className={buttonClass("primary")}
      >
        {pending ? "Đang ghi…" : "Ghi điều chỉnh"}
      </button>
    </form>
  );
}
