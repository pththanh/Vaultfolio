# BingX — đồng bộ tài sản crypto (P7)

> Bổ sung cho `docs/CONTEXT.md` (dự kiến thành **mục 15**) và `docs/PROMPTS.md` (bước 20–21). Bản trong repo: `docs/BINGX.md`.
> Trạng thái: **P7a đã làm 2026-11-24** (xem 15.8). Endpoint và cách ký lấy từ tài liệu/skill chính thức của BingX (`github.com/bingx-api/api-ai-skills`), **đã gọi thử bằng key thật 2026-11-24 (P0)**, kết quả ở 15.3.1; chỗ nào 15.3–15.5 khác 15.3.1 thì theo 15.3.1. Mục ❓ ở 15.7 chờ chủ sở hữu xác nhận; không có ý kiến khác thì làm theo phương án mặc định.

---

## 15.1 Mục tiêu & phạm vi

- Đưa số dư crypto trên sàn **BingX** vào Vaultfolio dưới một tài khoản `accounts` tên "BingX" (type `exchange`).
- Giữ nguyên tắc mục 6: **holdings không lưu cứng**, luôn tính ra từ `transactions`. BingX là nguồn sinh giao dịch + nguồn **đối chiếu** số dư, không phải nơi Vaultfolio đọc số dư rồi ghi đè.
- Giá crypto vẫn lấy từ **CoinGecko** (mục 4.2), không dùng giá BingX để định giá.
- P7a: ví **Spot**, **Funding** và **Futures USDT** (Standard, USDT-M). Coin-M / Copy trading / Grid: chỉ phát hiện và cảnh báo.

## 15.2 Bảo mật key (bắt buộc)

- Tạo API key trên BingX với quyền **chỉ đọc (Read)**. **Không** bật Trade, Withdraw, Transfer.
- Key nằm trong biến môi trường phía server: `BINGX_API_KEY`, `BINGX_API_SECRET` (đã có trong `.env.example`; local `.env.local`, production Vercel env). Không commit, không gửi xuống client, **không dán vào chat với AI**.
- Code chỉ được gọi các path GET trong **danh sách trắng** (`ALLOWED_PATHS`), giống quy tắc "không gọi luồng OTP/trading token" của DNSE. Có unit test: path ngoài danh sách bị từ chối.
- Vercel không có IP cố định nên không gắn IP whitelist được. ❓ Xác minh ở P0: BingX có tự hết hạn/khoá key **không gắn IP** không (một số sàn làm vậy). Nếu có: chạy đồng bộ bằng GitHub Actions/self-host có IP cố định, hoặc chỉ đồng bộ thủ công từ máy local.
- Nếu secret từng bị lộ (dán vào chat, commit nhầm…): **xoá key trên BingX và tạo key mới**.

## 15.3 API BingX

- **Base URL:** `https://open-api.bingx.com`, dự phòng `https://open-api.bingx.pro` (chỉ chuyển domain khi lỗi mạng/timeout). Demo: `open-api-vst.bingx.com` (không có số dư thật, không dùng).
- **Ký:** thêm `timestamp` (ms) và `recvWindow` (≤ 60000) vào tham số → sắp xếp key tăng dần → nối `k=v&…` → `signature = HMAC-SHA256(secret, chuỗi đó)` dạng **hex** → gửi `?<chuỗi>&signature=<sig>`. Header `X-BX-APIKEY: <key>`. Đồng hồ server phải đúng (NTP), giống DNSE.
- **JSON:** `orderId`/`tradeId` có thể vượt `Number.MAX_SAFE_INTEGER` → parse giữ số lớn dạng chuỗi (json-bigint hoặc regex trước `JSON.parse`). Số lượng/giá trả dạng chuỗi hoặc số thập phân → chuyển sang bigint ×1e8 như quy ước hiện có, **không** qua float.
- Response bọc `{ code, msg, data }`; `code ≠ 0` là lỗi.

| Mục đích | Endpoint (GET) | Ghi chú / cần xác minh ở P0 |
|---|---|---|
| Giờ server | `/openApi/swap/v2/server/time` | Public. Đo độ lệch đồng hồ |
| Tổng quan theo loại tài khoản | `/openApi/account/v1/allAccountBalance` | `[{accountType, usdtBalance}]`. Dùng để phát hiện tiền nằm ở futures/earn/copy/grid. Giá trị enum `accountType` cần ghi lại từ response thật |
| Số dư Spot | `/openApi/spot/v1/account/balance` | `data.balances[]`: `asset`, `free`, `locked` |
| Số dư Funding | `/openApi/fund/v1/account/balance` | Định dạng response cần xác minh. Tiền mua qua P2P thường nằm ở đây |
| Số dư USDT-M perp | `/openApi/swap/v3/user/balance` (cũ: `/v2/`) | `balance`, `equity`, `unrealizedProfit` — chỉ để cảnh báo ở P7a |
| Lịch sử nạp | `/openApi/api/v3/capital/deposit/hisrec` | `startTime`/`endTime`/`limit`; độ dài cửa sổ tối đa và độ sâu lịch sử **cần xác minh** |
| Lịch sử rút | `/openApi/api/v3/capital/withdraw/history` | Như trên; phí rút `transactionFee` |
| Khớp lệnh Spot | `/openApi/spot/v1/trade/myTrades` | Bắt buộc `symbol` (vd `BTC-USDT`); trường `price`, `qty`, `commission`, `commissionAsset`, `isBuyer`, `time`. Cửa sổ thời gian tối đa **cần xác minh** |
| Chuyển nội bộ giữa các ví | `/openApi/api/v3/asset/transfer` | Chỉ để hiểu chênh lệch; Spot ↔ Funding là nội bộ cùng tài khoản "BingX", không sinh giao dịch |

Giới hạn tần suất: chưa rõ con số → gọi tuần tự, delay ~250ms, retry có backoff khi 429 (như DNSE).

### 15.3.1 Kết quả P0 (2026-11-24, `npm run check:bingx -- --probe`)

- Ký HMAC, các path trong bảng và domain chính chạy đúng; lệch đồng hồ 13 ms.
- **`allAccountBalance`:** `sopt` (BingX viết sai chính tả), `stdFutures`, `coinMPerp`, `USDTMPerp`, `copyTrading`, `grid`; không thấy `earn`. Giá trị `sopt` (4,05) **không phải** ví Spot: ví Spot có 197,9 USDT + 30 XRP, còn 4,05 xấp xỉ tổng ví Funding → không dùng `sopt` để đối chiếu. Có tiền ở `stdFutures` (~150 USDT) và `USDTMPerp` (~59 USDT).
- **Spot `locked`:** Spot có 149,15 USDT `locked`, gần bằng `stdFutures` 150,37. Chủ sở hữu xác nhận là lệnh spot đang chờ, không trùng với Standard Futures.
- **Funding:** `data.assets[]`, `free`/`locked` là **số JSON** (Spot trả chuỗi). Client phải chấp nhận cả số, chuỗi và dạng mũ (`1e-05`), không qua float.
- **`myTrades`:** `data.fills[]`; `commission` là **số âm**, trừ vào coin nhận được (mua → coin mua, bán → USDT). Đã khớp số dư: XRP 80,4 − 0,0804 − 50 = 30,3196; TRUMPSOL 33 − 0,033 − 32,96 = 0,007. `id` nhỏ, `orderId` lớn. Có `quoteQty`.
- **`deposit/hisrec`, `withdraw/history`:** mảng ở gốc (không bọc `code/data`). `insertTime` là ms; nạp hoàn tất trên tài khoản này có `status` 1. Rút chưa có dòng nào để xác minh trường.
- **Cửa sổ:** nạp, rút và `myTrades` nhận tới 1095 ngày không báo lỗi. Dữ liệu cũ nhất: nạp 2026-08-26, khớp lệnh XRP 2026-11-21 — chưa chứng minh được độ sâu tối đa.
- **`asset/transfer`** (bắt buộc `type`, vd `FUND_PFUTURES`): kết quả **không ổn định**, cùng loại lúc trả dòng lúc trả rỗng, bỏ qua `startTime` → không dùng làm nguồn giao dịch. Chuyển Spot/Funding ↔ Futures vì vậy chỉ lộ ra qua đối chiếu.
- **Giá VND nguyên:** coin giá dưới vài chục đồng (PEPE, PUMP) mất chính xác vì `transactions.price` là VND nguyên. Giao dịch giữ đúng tổng tiền bằng cách làm tròn xuống giá mua / lên giá bán và đưa phần dư vào `fee`; giá thị trường trong `prices` thì chưa giải quyết → coin dưới ngưỡng bụi bị bỏ qua.

## 15.4 Ánh xạ sang mô hình dữ liệu

- **Instrument:** mỗi coin là một `instruments` (asset_class `crypto`, `symbol` = mã BingX như `BTC`, `provider_ref` = CoinGecko id). Coin mới chưa có instrument → bước xem trước gợi ý CoinGecko id theo `/coins/list` (khớp symbol), trùng nhiều id thì **chủ sở hữu chọn**. **USDT** là instrument `tether` như mọi coin khác.
- **Giá VND tại ngày giao dịch:** giá lệnh tính bằng USDT × giá `tether` VND ngày đó trong bảng `prices` (đã backfill từ CoinGecko); thiếu thì dùng tỷ giá USD/VND VCB gần nhất. Lưu tỷ giá đã dùng vào `note`.
- **Lệnh Spot `X-USDT` mua:** `buy X` số lượng `qty` + `sell USDT` số lượng `qty × price`, cùng giá trị VND, cùng `trade_date`, ghi chú `BingX trade <tradeId>`. Bán thì ngược lại. Cặp không phải USDT (`X-BTC`…) xử lý tương tự với coin định giá tương ứng.
- ⚠️ **Ràng buộc từ code hiện tại** (`src/lib/calc/holdings.ts`, đã đọc 2026-11-24): `deposit`/`withdraw` là **dòng tiền**, *không* đổi số lượng instrument. Vì vậy mọi lần coin **vào** tài khoản BingX phải ghi là `buy` (có giá vốn), coin **ra** là `sell`. Tài khoản "BingX" để `cash_opening`/`cash_from` = null (không theo dõi tiền mặt VND).
- **Phí lệnh:** `commission` trừ vào coin `commissionAsset`. Khi phí trừ vào coin nhận được: `quantity` = số khớp − phí, `price` = giá khớp quy VND, `fee` = phí × giá → giá vốn = số khớp × giá (không tính hai lần, vì `buy` cộng `fee` vào giá vốn). Phí trừ bằng coin khác (vd BNB/USDT) → thêm `sell` coin đó với số lượng = phí. Yêu cầu cứng: **số lượng sau đồng bộ khớp số dư BingX**; có unit test.
- **Nạp on-chain:** `buy` coin, ghi chú `BingX nạp <txId>`. Giá vốn không biết từ API → mặc định giá CoinGecko ngày nạp, cho sửa ở bước xem trước (vd chuyển từ ví khác đã có giá vốn).
- **Rút on-chain:** mặc định `sell` coin tại **giá vốn bình quân** (không phát sinh lãi/lỗ), phí rút (`transactionFee`) là `sell` thêm số coin đó với giá 0 (lỗ = phí). Nếu chuyển sang một ví/tài khoản khác cũng theo dõi trong Vaultfolio, màn xem trước cho tạo `buy` đối ứng cùng giá vốn ở tài khoản đích.
- **Mua USDT qua P2P bằng VND:** không có trong lịch sử nạp/lệnh spot (❓ xác minh). Xuất hiện như chênh lệch khi đối chiếu → tạo `buy USDT` với giá = số VND thực trả (nhập tay). Nếu có liên kết Sổ thu chi (mục 13), chuyển khoản ví ngân hàng → BingX là chuyển khoản, rồi `buy USDT`.
- **Chống trùng:** khoá `(account_id, external_id)` — thêm cột `transactions.external_id` (vd `bingx:trade:<id>`, `bingx:dep:<txId>`, `bingx:wd:<id>`) + UNIQUE. Giao dịch nhập tay không có `external_id`.

## 15.5 Luồng đồng bộ

**Lần đầu — mặc định "số dư đầu kỳ"** (vì API không trả đủ lịch sử từ ngày mở tài khoản):
1. Chọn ngày chốt (mặc định hôm nay). Đọc số dư Spot + Funding.
2. Mỗi coin có số dư > ngưỡng bụi → một `buy` ngày chốt, ghi chú `BingX số dư đầu kỳ`. Màn xem trước cho nhập **tổng vốn VND** từng coin (mặc định = số lượng × giá CoinGecko ngày chốt).
3. Từ ngày chốt trở đi, đồng bộ lệnh/nạp/rút qua API.
4. Tuỳ chọn sau: import file xuất lịch sử từ web BingX để thay số dư đầu kỳ bằng lịch sử thật (cần file mẫu, định dạng **chưa xác minh**).

**Hằng ngày:** gộp vào job `crypto` hiện có (00:05 UTC, không thêm cron vì gói Hobby):
1. Lấy giá CoinGecko như cũ.
2. Đồng bộ BingX từ con trỏ lần trước (bảng `sync_state`: `provider, account_id, stream (trades:<symbol>|deposits|withdrawals), cursor_time, updated_at`). Symbol cần quét = coin đang giữ ∪ coin có nạp/rút mới ∪ coin từng giao dịch.
3. **Đối chiếu:** holdings tính từ `transactions` của tài khoản BingX so với Spot + Funding theo từng coin. Lệch quá ngưỡng bụi → ghi `job_runs` cảnh báo và hiện ở **Giá & dữ liệu**, kèm nút "Tạo giao dịch điều chỉnh" (`buy`/`sell` ghi chú `BingX đối chiếu`). **Không tự sửa**.
4. `allAccountBalance` có số dư ở futures/copy/grid/earn → cảnh báo "Có tài sản BingX chưa theo dõi: … USDT".
5. Lỗi BingX không làm hỏng job giá: ghi lỗi, phần giá vẫn chạy.

Admin: nút "Đồng bộ BingX ngay" ở Giá & dữ liệu (server action, `requireUser()`).

## 15.6 Màn hình

- **Giá & dữ liệu:** thẻ "BingX" gồm lần đồng bộ cuối, số giao dịch mới, trạng thái đối chiếu (✓ / lệch n coin), cảnh báo tài sản chưa theo dõi, nút Đồng bộ ngay.
- **Giao dịch → Nhập từ BingX:** màn xem trước (số dư đầu kỳ, map CoinGecko id, sửa giá vốn), xác nhận mới ghi.
- **Danh mục → Crypto:** lọc theo tài khoản (BingX / ví khác) như các loại khác.

## 15.7 Câu hỏi mở

- [x] **Chốt lại 2026-11-24: tính `stdFutures` + `USDTMPerp` là USDT** (trước đó: chỉ cảnh báo); Coin-M/Copy/Grid vẫn chỉ cảnh báo. P0 thấy có tiền ở Standard Futures và USDT-M (Copy/Grid bằng 0). Có theo dõi phần này không? *Mặc định: P7a chỉ Spot + Funding, phần khác chỉ cảnh báo; nếu cần, P7b theo dõi bằng giá trị USDT từ `allAccountBalance` (dạng giao dịch điều chỉnh hằng ngày) hoặc từ fund-flow `/openApi/swap/v2/user/income`.*
- [x] **Chốt: số dư đầu kỳ.** Lần đầu dùng **số dư đầu kỳ** hay cần **lịch sử đầy đủ** (giá vốn chính xác từ đầu)? *Mặc định: số dư đầu kỳ + nhập tay tổng vốn.*
- [ ] ❓ Key không gắn IP có bị BingX hết hạn không (15.2).
- [ ] ❓ Mua USDT qua P2P có hiện trong API nào không (15.4).
- [x] Cửa sổ thời gian, định dạng Funding, enum `accountType`: xem 15.3.1. Độ sâu tối đa và trường của lệnh rút còn mở.
- [x] 149,15 USDT bị khoá ở Spot là **lệnh spot đang chờ** (chủ sở hữu xác nhận) → tính là Spot; Standard Futures là tiền riêng.

## 15.8 Đã làm (P7a) và khác biệt so với thiết kế

- Code: `src/lib/providers/bingx/` (ký, danh sách trắng, parse), `src/lib/calc/bingx.ts` (`planSync`, `reconcile`), `src/server/bingx/` (client, sync).
- **Số dư** = Spot + Funding + `stdFutures` + `USDTMPerp`, khớp tổng tài sản trên app BingX (439,24 USDT, 2026-11-24). Lãi/lỗ và phí Futures không có trong lịch sử giao dịch nên hiện là chênh lệch USDT, cần bấm điều chỉnh; điều chỉnh giảm ghi theo giá vốn nên không thành lỗ đã chốt.
- **Chủ key:** key trong env thuộc một người nên chỉ người đó dùng được: `BINGX_OWNER_EMAIL`, hoặc người dùng duy nhất nếu để trống. Nhật ký job dùng chung nên chỉ ghi số lượng, không ghi số dư.
- **Ngày chốt luôn là lúc nhập** (API chỉ trả số dư hiện tại).
- **Coin bỏ chọn** khi nhập được nhớ trong `sync_state.data.ignored` và trừ ra khi đối chiếu.
- **Bù thiếu:** bán/rút nhiều hơn số trong sổ (vd USDT vừa chuyển từ Futures) → tự thêm `buy` phần thiếu bằng giá bán, không lãi/lỗ, có cảnh báo; nếu không sổ sẽ âm. Đây là chỗ duy nhất tự ghi ngoài lịch sử API.
- **Điều chỉnh giảm** ghi bán theo giá vốn bình quân; điều chỉnh tăng theo giá thị trường hoặc tổng vốn nhập tay. Nút điều chỉnh đồng bộ lại trước khi ghi.
- Quét cặp `X-USDT`. Coin mua rồi bán hết giữa hai lần đồng bộ, hoặc cặp khác USDT, chỉ lộ qua đối chiếu.
- Nạp/rút đọc lại 7 ngày mỗi lần (lệnh hoàn tất trễ). Xoá giao dịch đồng bộ còn trong khoảng này thì lần sau ghi lại.
- Coin mới phát sinh sau khi nhập được tạo không có CoinGecko id → gắn trong Cài đặt.
- Danh mục: các loại khác chưa có lọc theo tài khoản nên không thêm; tên tài khoản hiện dưới mã coin như cũ.
- Chưa làm: `buy` đối ứng ở ví đích khi rút (nhập tay); trường của lệnh rút chưa xác minh bằng dữ liệu thật.

---

## Prompt cho Claude Code

### Bước 20 — P0: Kiểm tra BingX (chỉ đọc)
```
Đọc docs/BINGX.md (mục 15.2, 15.3). scripts/check-bingx.ts (`npm run check:bingx`) đã có:
in độ lệch đồng hồ, allAccountBalance, số dư Spot, Funding, swap balance, nạp/rút 90 ngày,
myTrades 7 ngày cho coin đang giữ; chỉ gọi path GET trong danh sách trắng; không in key/secret.
Đây là kết quả tôi chạy với key thật: <dán output, không kèm key>. Sửa script nếu định dạng khác, rồi thử thêm: cửa sổ thời gian tối đa và độ sâu lịch sử của
deposit/hisrec, withdraw/history, myTrades (tăng dần đến khi lỗi), rồi cập nhật docs/BINGX.md mục
15.3 và 15.7 với kết quả (path chính xác, định dạng response, giới hạn).
```
→ Bạn tự điền key **chỉ đọc** vào `.env.local` rồi chạy. Không dán key/secret vào chat.

### Bước 21 — Nhập và đồng bộ BingX (P7a)
```
Theo docs/BINGX.md mục 15.4–15.6 (đã cập nhật sau bước 20):
1) Schema: transactions.external_id + UNIQUE(account_id, external_id); bảng sync_state; tài khoản
   "BingX" (exchange). db:generate + migration.
2) src/lib/providers/bingx/: client ký HMAC hex, danh sách trắng path GET, domain dự phòng,
   parse số lớn, delay + backoff 429. Unit test: chữ ký khớp vector mẫu, path ngoài danh sách bị từ chối.
3) src/lib/calc/ hoặc src/lib/sync/bingx/: hàm thuần chuyển trade/deposit/withdraw BingX thành
   transactions (cặp X-USDT = buy X + sell USDT, giá VND theo tether ngày đó, phí không tính hai lần,
   số lượng khớp số dư) và hàm đối chiếu holdings vs số dư. Viết test trước, dùng số liệu giả.
4) Màn "Giao dịch → Nhập từ BingX": số dư đầu kỳ tại ngày chốt, map CoinGecko id cho coin mới,
   sửa tổng vốn VND, xem trước rồi mới ghi.
5) Gộp đồng bộ vào job cron crypto (không thêm cron), cập nhật sync_state, đối chiếu, cảnh báo tài
   sản ở futures/earn/copy/grid; thẻ BingX + nút "Đồng bộ ngay" + "Tạo giao dịch điều chỉnh" ở
   Giá & dữ liệu. Lỗi BingX không làm hỏng phần lấy giá.
Mọi action qua requireUser(). Chạy lint, typecheck, test; cập nhật DEPLOY.md (biến môi trường BingX)
và nhật ký quyết định trong docs/CONTEXT.md.
```
