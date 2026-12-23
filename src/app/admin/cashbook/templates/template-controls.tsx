"use client";

import { useState } from "react";
import { Field, inputClass } from "@/components/vf/form";
import { Modal, linkBtn } from "@/components/vf/modal";
import { useQuickEntry } from "@/components/vf/quick-entry";
import { buttonClass } from "@/components/vf/ui";
import { useRun } from "@/components/vf/use-run";
import type { TemplateFill } from "@/lib/calc/cashbook/templates";
import {
  deleteTemplateAction,
  moveTemplateAction,
  renameTemplateAction,
} from "../actions";

export function TemplateActions({
  id,
  name,
  fill,
  today,
  first,
  last,
}: {
  id: string;
  name: string;
  /** null = points at an archived wallet or hidden category. */
  fill: TemplateFill | null;
  today: string;
  first: boolean;
  last: boolean;
}) {
  const quick = useQuickEntry();
  const [run, pending] = useRun();
  return (
    <div className="-mx-2 flex flex-wrap gap-1">
      {fill && (
        <button
          type="button"
          onClick={() => quick({ initial: { ...fill, occurredOn: today } })}
          className={linkBtn}
        >
          Ghi
        </button>
      )}
      <Modal
        title="Đổi tên mẫu"
        description="Tên hiện trên chip trong form Ghi chép."
        trigger="Đổi tên"
        triggerClassName={linkBtn}
      >
        {(close) => <RenameForm id={id} name={name} onDone={close} />}
      </Modal>
      <button
        type="button"
        disabled={pending || first}
        aria-label={`Đưa ${name} lên`}
        onClick={() => run(() => moveTemplateAction(id, true))}
        className={linkBtn}
      >
        ↑
      </button>
      <button
        type="button"
        disabled={pending || last}
        aria-label={`Đưa ${name} xuống`}
        onClick={() => run(() => moveTemplateAction(id, false))}
        className={linkBtn}
      >
        ↓
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          confirm(
            `Xoá mẫu "${name}"? Các ghi chép đã lưu không bị ảnh hưởng.`,
          ) && run(() => deleteTemplateAction(id))
        }
        className={`${linkBtn} text-err-ink hover:text-err-ink`}
      >
        Xoá
      </button>
    </div>
  );
}

function RenameForm({
  id,
  name,
  onDone,
}: {
  id: string;
  name: string;
  onDone: () => void;
}) {
  const [value, setValue] = useState(name);
  const [run, pending] = useRun();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => renameTemplateAction(id, value), onDone);
      }}
      className="flex flex-col gap-4"
    >
      <Field label="Tên mẫu">
        <input
          value={value}
          maxLength={60}
          required
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          className={inputClass}
        />
      </Field>
      <button
        type="submit"
        disabled={pending}
        className={buttonClass("primary")}
      >
        {pending ? "Đang lưu…" : "Lưu"}
      </button>
    </form>
  );
}
