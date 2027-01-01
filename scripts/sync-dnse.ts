/**
 * DNSE orders + missing stock closes → Neon (production), then the snapshots
 * they affect. Run by hand: DNSE does not answer Vercel's servers.
 *   npm run sync:dnse                 # last 30 days, stocks you hold + VN-Index
 *   npm run sync:dnse -- --dry-run    # list the missing prices, write nothing
 *   npm run sync:dnse -- --days 60
 *   npm run sync:dnse -- --local      # the DATABASE_URL of .env.local instead
 */
import { parseArgs } from "node:util";
import { config } from "dotenv";

const { values: args } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    local: { type: "boolean", default: false },
    days: { type: "string", default: "30" },
  },
});

async function main() {
  const days = Number(args.days);
  if (!Number.isInteger(days) || days < 2 || days > 365)
    throw new Error("--days phải là số nguyên từ 2 đến 365");

  // The first value wins, so .env.neon decides the database.
  if (!args.local) {
    delete process.env.DATABASE_URL;
    config({ path: ".env.neon", quiet: true });
    if (!process.env.DATABASE_URL)
      throw new Error("Thiếu DATABASE_URL trong .env.neon");
  }
  config({ path: ".env.local", quiet: true });
  console.log(`Database: ${new URL(process.env.DATABASE_URL!).hostname}`);

  const { and, gte, inArray, like, min } = await import("drizzle-orm");
  const { db } = await import("../src/db");
  const { instruments, prices, transactions } =
    await import("../src/db/schema");
  const { todayVN } = await import("../src/lib/format");
  const { missingStockPrices, runJob } =
    await import("../src/server/prices/runner");
  const today = todayVN();

  if (args["dry-run"]) {
    const { prices: missing, failures } = await missingStockPrices(today, days);
    const names = new Map(
      missing.length
        ? (
            await db
              .select({ id: instruments.id, symbol: instruments.symbol })
              .from(instruments)
              .where(
                inArray(
                  instruments.id,
                  missing.map((p) => p.instrumentId),
                ),
              )
          ).map((i) => [i.id, i.symbol])
        : [],
    );
    for (const date of new Set(missing.map((p) => p.date)))
      console.log(
        `${date}: ${missing
          .filter((p) => p.date === date)
          .map((p) => `${names.get(p.instrumentId)} ${p.price}`)
          .join(", ")}`,
      );
    for (const f of failures) console.error(`Lỗi: ${f.error}`);
    console.log(`Thiếu ${missing.length} giá. Chạy thử, chưa ghi gì.`);
    return failures.length === 0;
  }

  const { syncDnseOwner } = await import("../src/server/dnse/sync");
  const started = new Date();
  let ok = true;
  const report = (
    name: string,
    run: { status: string; error: string | null; detail: string | null },
  ) => {
    console.log(`${name}: ${run.status} · ${run.error ?? run.detail}`);
    if (run.status === "error") ok = false;
  };

  // Orders first, so a newly bought symbol gets its price in the same run.
  const syncs = await syncDnseOwner();
  if (!syncs.length)
    console.log("Lệnh DNSE: bỏ qua (chưa có key, chủ key hoặc lịch sử lệnh)");
  for (const run of syncs) report("Lệnh DNSE", run);
  report("Giá cổ phiếu", await runJob("stock", { trigger: "catch-up", days }));

  // Redo the snapshots from the earliest day this run changed.
  const [[price], [order]] = await Promise.all([
    db
      .select({ date: min(prices.date) })
      .from(prices)
      .where(
        and(
          gte(prices.fetchedAt, started),
          inArray(
            prices.instrumentId,
            db
              .select({ id: instruments.id })
              .from(instruments)
              .where(inArray(instruments.assetClass, ["stock", "index"])),
          ),
        ),
      ),
    db
      .select({ date: min(transactions.tradeDate) })
      .from(transactions)
      .where(
        and(
          gte(transactions.createdAt, started),
          like(transactions.externalId, "dnse:order:%"),
        ),
      ),
  ]);
  const from = [price.date, order.date].filter((d) => d !== null).sort()[0];
  if (from) {
    const span = (Date.parse(today) - Date.parse(from)) / 86_400_000 + 1;
    report(
      "Snapshot",
      await runJob("snapshot", { trigger: "backfill", days: span }),
    );
  }
  return ok;
}

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
