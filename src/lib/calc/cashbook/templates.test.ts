import { describe, expect, it } from "vitest";
import { templateFill, type TemplateRow } from "./templates";

const row = (p: Partial<TemplateRow>): TemplateRow => ({
  type: "expense",
  amount: 35_000n,
  walletId: "w1",
  fromAccountId: null,
  toWalletId: null,
  toAccountId: null,
  categoryId: "c1",
  eventId: null,
  fee: null,
  note: null,
  excludeFromReport: false,
  ...p,
});
const usable = {
  wallets: new Set(["w1", "w2"]),
  accounts: new Set(["a1"]),
  categories: new Set(["c1"]),
  events: new Set(["e1"]),
};

describe("templateFill", () => {
  it("fills an expense, keeping only an offered event", () => {
    expect(
      templateFill(row({ eventId: "e1", note: "Highlands" }), usable),
    ).toEqual({
      type: "expense",
      amount: "35.000",
      walletId: "w1",
      categoryId: "c1",
      eventId: "e1",
      note: "Highlands",
      excludeFromReport: false,
    });
    expect(templateFill(row({ eventId: "old" }), usable)).toMatchObject({
      eventId: "",
    });
  });

  it("leaves the amount empty when the template has none", () => {
    expect(templateFill(row({ amount: null }), usable)?.amount).toBe("");
  });

  it.each([
    [
      "wallet → wallet",
      { walletId: "w1", toWalletId: "w2" },
      "wallet:w1",
      "wallet:w2",
    ],
    [
      "wallet → account",
      { walletId: "w1", toAccountId: "a1" },
      "wallet:w1",
      "account:a1",
    ],
    [
      "account → wallet",
      { walletId: null, fromAccountId: "a1", toWalletId: "w1" },
      "account:a1",
      "wallet:w1",
    ],
  ])("fills a transfer %s", (_, ends, from, to) => {
    expect(
      templateFill(
        row({ type: "transfer", categoryId: null, fee: 3_300n, ...ends }),
        usable,
      ),
    ).toEqual({
      type: "transfer",
      amount: "35.000",
      from,
      to,
      fee: "3.300",
      note: "",
    });
  });

  it.each([
    ["archived wallet", row({ walletId: "gone" })],
    ["hidden category", row({ categoryId: "gone" })],
    [
      "archived target wallet",
      row({ type: "transfer", categoryId: null, toWalletId: "gone" }),
    ],
  ])("skips a template with an %s", (_, r) => {
    expect(templateFill(r, usable)).toBeNull();
  });
});
