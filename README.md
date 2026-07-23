# 外送專法估算器

上傳外送訂單截圖（Uber Eats / foodpanda）→ OCR 擷取「報酬 / 加成 / 分鐘 / 公里」→ 估算該筆訂單是否低於外送專法的最低報酬。

全部運算都在瀏覽器裡完成，**截圖不會離開你的手機**，也沒有任何後端。

```
單筆最低報酬 = max(45, 服務分鐘數 × 最低工資時薪 196 × 平台加成 1.25 ÷ 60)
```

截圖上有「包含基本報酬加成 $NN」時會多算一組：把加成扣掉，看平台本身的
基本報酬是否還撐得住同一個門檻（加成是促銷加給，隨時可能取消）。

## 支援的版面

目前認得兩種接單截圖，靠金額形狀自動區分、不必先選平台：

| 平台 | 金額 | 距離 |
|---|---|---|
| Uber Eats | `$225`（$ 前綴、整數，帶小數的是加成那行） | 全頁 OCR 讀「總計 N 分鐘 (N 公里)」 |
| foodpanda | `49.01 $`（$ 後綴、兩位小數，靠小數形狀認，不靠 $） | 淺灰小字，全頁讀不到，改裁切放大單獨辨識 |

foodpanda 距離與金額**擠在同一行**的少數版面，放大後「公里」仍解不出來，
程式會留空（寧可空白也不硬湊一個可能錯的距離），手動補即可 —— 距離只影響
「每公里收入」顯示，不影響專法判斷。

## 開發

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 解析與試算邏輯的單元測試
npm run build    # 型別檢查 + 產出 dist/
```

Node `>=20.19.0`。

## 部署到 Vercel

專案是純靜態 SPA，沒有 Serverless Function，也不需要環境變數。

1. 把這個資料夾推到 Git repository
2. Vercel → New Project → 匯入該 repo
3. Framework Preset 選 **Vite**（其餘用預設即可）

| 設定 | 值 |
|---|---|
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | `npm install` |

`prebuild` 會自動執行資源複製（見下節），不用額外設定。

## tesseract.js 資源自持

tesseract.js 預設會在**執行期**去 jsDelivr 抓 worker、WASM core 和語言資料。這代表沒網路就不能用、版本沒鎖定，而且多一個第三方供應鏈風險。外送員常常在地下室、停車場沒訊號，所以這裡全部改成同源自持。

[scripts/vendor-tesseract.mjs](scripts/vendor-tesseract.mjs) 會在 `predev` / `prebuild` 時把這些檔案從 `node_modules` 複製到 `public/tesseract/`：

```
public/tesseract/
├── worker.min.js
├── core/    tesseract-core[-simd]-lstm.wasm[.js]
└── lang/    eng.traineddata.gz、chi_tra.traineddata.gz
```

約 18MB，**已加入 .gitignore**，所以 repo 本身很小；`npm install` 後跑一次 `npm run vendor:tesseract` 即可重建。

> ⚠️ core 只複製 `-lstm` 變體，因為 [src/lib/ocr.ts](src/lib/ocr.ts) 固定用 `oem: 1`（LSTM only）。若改用其他 OEM，要同步擴充 `CORE_FILES` 清單，否則會 404。

## 程式結構

```
src/
├── lib/
│   ├── pay.ts                        法規試算（純函式，有測試）
│   ├── parse.ts                      OCR 文字 → 四個欄位（純函式，有測試）
│   ├── real-screenshots.fixture.ts   Uber Eats 真實截圖的 OCR 輸出＋人工核對答案
│   ├── image.ts                      canvas 前處理：全頁二值化、金額區與距離區裁切
│   └── ocr.ts                        tesseract worker 封裝（全頁 / 金額 / 距離）
└── components/                       Uploader / InputGrid / Result
```

`pay.ts` 和 `parse.ts` 沒有任何 DOM 依賴，測試直接餵真實截圖的 OCR 輸出。**改任何啟發式規則前請先補一筆 fixture。**

## 實測準確率

對 [img/](img/) 底下 9 張真實 Uber Eats 接單截圖跑完整管線，報酬 / 分鐘 / 公里 **9/9 全對**。

過程中修掉三個真實失效模式：

| 失效模式 | 例子 | 修法 |
|---|---|---|
| 讀到「包含基本報酬加成」的金額 | $225 讀成 85、$293 讀成 110、$135 讀成 51 | 抽取前先移除整個加成子句，並拒絕帶小數的金額 |
| 裁切區偶發誤判 | $90 讀成 748 | 對所有前處理版本取多數決，不再取第一個 |
| 白卡片浮動導致裁切落空 | $225、$293 完全讀不到 | 改用五條重疊帶覆蓋 0.42–0.71 |

新增截圖時，重跑擷取流程並把結果附加到 [src/lib/real-screenshots.fixture.ts](src/lib/real-screenshots.fixture.ts)。

foodpanda 的判讀目前只有手寫格式測試守著（見 [src/lib/parse.test.ts](src/lib/parse.test.ts) 的「foodpanda 版面」）， **還沒有真實截圖 fixture**。實測 3 張的結果：報酬 3/3、分鐘 3/3、距離 2/3（距離與金額同一行的那張讀不到，手動補）。拿到可公開的樣本後補進 fixture。

> ⚠️ **這個 repo 是公開的，新增截圖時請比照辦理**：`img/` 的原始截圖已列入
> `.gitignore` 不進版控，fixture 裡的店名 / 區名 / 里名 / 路街名也都換成了
> 「示範」「範例」「甲」「乙」。parser 只讀 `總計 / 分鐘 / 公里 / $ / 加成`，
> 數字與結構詞完全沒動，迴歸價值不受影響。
> 直接把擷取腳本的原始輸出貼進 fixture，等於把客戶地址推上公開 repo，
> 而且 git 歷史事後刪不掉。

## 已知弱點

1. **金額區的裁切比例仍綁定版面。** [src/lib/image.ts](src/lib/image.ts) 的 `FARE_AREAS` 是量出來的百分比，涵蓋範圍來自那 9 張截圖（金額垂直位置 0.46–0.65）。換 App 版面或極端長寬比仍可能落空。辨識率下降時**先查這裡**，不要先去調 `parse.ts` 的權重。

2. **樣本數只有 9 張，且全部是同一支手機的 Uber Eats。** 目前沒有 foodpanda、沒有深色模式、沒有 Android 樣本。這是目前最大的未知數。

3. **純數字候選在跟門牌號碼搶數字。** 找不到帶 `$` 的金額時只能靠多數決加啟發式排序，因此 `parse.ts` 會回傳 `payConfidence`，UI 在 `low` 時提示使用者核對。

4. **加成的小數點也是推測的。** 加成一律印成 `$NN.00`，OCR 吃掉小數點就會多兩個零（9 張裡實際發生 1 次：`$27.00` 讀成 `$2700`）。`normalizeBonus` 把四位數以上又整除 100 的值除以 100 並標記 `bonusInferred`，其餘超出合理範圍的一律留白讓使用者自己填 —— 加成算錯會直接讓「扣除加成後」那組判斷失真，寧可不猜。

5. **距離的小數點是推測的。** OCR 會把「7.0 公里」讀成「70」（9 張裡實際發生 1 次），程式把 20–99 的整數還原成一位小數並標記 `distanceInferred`，UI 會提示核對。這代表真正 20 公里以上的長程單會被誤改。

6. **法規常數寫死在程式裡。** `MINIMUM_HOURLY_WAGE` / `PLATFORM_MULTIPLIER` / `LEGAL_FLOOR_PAY` 在 [src/lib/pay.ts](src/lib/pay.ts)，基本工資調整時需要改 code 重新部署。

7. **辨識耗時約 6–15 秒**（首張因載入引擎約需 50 秒）。五條裁切帶換來準確率，代價是時間。

## 免責

估算結果僅供參考。實際認定以「接單到完成的外送服務期間」與主管機關解釋為準。
