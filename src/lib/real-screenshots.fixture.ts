/**
 * 真實截圖的 OCR 輸出，店名與地址已遮蔽。
 *
 * 產生方式：把 img/ 底下的 .jpg 逐一丟進完整管線，記錄 normalizeOcrText()
 * 的實際輸出。fare/minutes/distance/bonus 是人工看圖核對出來的 ground truth。
 *
 * 這是 parse.ts 啟發式規則唯一可信的迴歸基準 —— 改權重後這組必須全綠。
 *
 * ⚠️ 原始輸出含客戶與店家的真實地址，這個 repo 是公開的，所以店名 / 區名 /
 * 里名 / 路街名都換成了「示範」「範例」「甲」「乙」。parser 只讀
 * 總計 / 分鐘 / 公里 / $ / 加成 這些 token，數字與結構詞一個都沒動，
 * 所以迴歸價值完全保留。
 *
 * **新增截圖時，貼進來之前務必做同樣的遮蔽** —— 直接貼擷取腳本的原始輸出
 * 會把真實地址推上公開 repo，而且 git 歷史刪不掉。
 */
export interface ScreenshotFixture {
  file: string;
  /** 人工核對的正確值。 */
  fare: string;
  minutes: string;
  distance: string;
  /** 「包含基本報酬加成」的金額，截圖上沒有這一行時為空字串。 */
  bonus: string;
  /** 全頁 OCR 的實際輸出。 */
  fullText: string;
  /** 各金額區前處理版本的實際輸出。 */
  areaTexts: string[];
}

export const REAL_SCREENSHOTS: ScreenshotFixture[] = [
  {
    file: "139884.jpg",
    fare: "96",
    minutes: "29",
    distance: "7.0",
    bonus: "",
    fullText:
      "時 同 1 4 7 台 EO 歸 2 ®. 加 2 e 2 全 主 p Nei 2 es 和 TE— _7i 2 0 0 人 一 說 ee e 0 還 的 全 人 二 生 說 2 由 和 1 和 的 說 全 PR W ree STe ( IENL 同 人 生 中 0 生 人 2 wa 人 ooogE JEIGL G| y EeT E CENRD T 中 全 人 和 和 還 2 品 澀 還 則 人 過 Sea pl 六 搓 Wi.4 六 人 說 放 全 人 二 , 請 和 人 atre ( 全 品 AR 肝癌 7 由 0 人 1 和 油 用, 時 放 家 詢 FE : 說 人 . 2 TEe 條 = x 人 說 ( 總計 29 分鐘 (70 公里 ) rc 二 OMG IREDZ . 二 示範 燒 豆乳 雞 甲 店 PAN 了 二 403 人 台灣 臺中 市 甲 區 示範 里 示範 此 o 路 128 號 人 — 到 404 人 台灣 臺中 市 乙 區 範例 里 範例 路 口 449 號",
    areaTexts: ["O","O","O","$96","$96","$96","5 295","5 2295"],
  },
  {
    file: "S__108773378.jpg",
    fare: "90",
    minutes: "21",
    distance: "3.7",
    bonus: "",
    fullText:
      "9:07 胜 all F €1 = \\W & @ 3 圖 (六, 說 全 品 & J 用 \\ 第 路 二 段 G 總計 21 分鐘 (3.7 公里 ) 示範 商 行 甲 店 50 米 範例 商 行 乙 店 TWN 台 中 市 甲 區 示範 北 一 街 61 號 407 台 灣 臺中 市 甲 區 示範 里 範例 東 街 103 號 i f&",
    areaTexts: ["|","5 2","$748","ss","$90","$90","$90","738(","os 938(","oo"],
  },
  {
    file: "S__108781571_0.jpg",
    fare: "225",
    minutes: "42",
    distance: "13.3",
    bonus: "85",
    fullText:
      "& 11:23 子 人 al 全 75 re 示範 路 一 2 全 全 用 和 4 六 四 外語 ee , X 包含 基本 報酬 加 成 $85.00 現金 付款 G 總計 42 分鐘 (13.3 公里 ) 示範 茗 品 台 中 甲 店 範例 新 概念 舒 肥 鹹 水 雞 餐 盒 乙 店 Taiwan 台 中 市 台 中 市 甲 區 示範 路 三 段 758 巷 17 號 428 台 灣 臺中 市 甲 區 示範 里 範例 路 193 巷 70 號 #",
    areaTexts: ["S(2)","S(2)","S(2) |","|","| o","|","ll","$225","$225","soss","sos","soss","ss","7 os )","os"],
  },
  {
    file: "S__108781572_0.jpg",
    fare: "146",
    minutes: "27",
    distance: "6.5",
    bonus: "54",
    fullText:
      "11:22 隆 謾 al “人 EE 七 js 7 RTN & & 刻 是 用 今 和 oo & & Vg % N : 1 N & » 全 人 / 人 回 #3 W i 全 SE 3 說 h Aa DSE 銜 有 2 X | $146 - 包含 基本 報酬 加 成 $54.00 ” 現金 付款 G 總計 27 分鐘 (6.5 公里 ) 示範 日 式 飯 爛 248 烤 肉 飯 甲 總 店 407 台 灣 臺中 市 甲 區 示範 里 範例 二 街 81 號 407 台 灣 臺中 市 甲 區 範例 里 示範 路 2-3 號 區 bp 國 Ric",
    areaTexts: ["I","ll","|","1S","1S(2)","$146","$146","$146"],
  },
  {
    file: "S__108781573_0.jpg",
    fare: "293",
    minutes: "55",
    distance: "12.7",
    bonus: "110",
    fullText:
      "11:21 用 al “人 EBr- 9 . 肥 路 一 段 Ve P 範例 路 號 長 Sio Box 7/ 2 [2ATER 包含 基本 報酬 加 成 $110.00 © 總計 55 分鐘 (12.7 公里 ) 示範 台 中 甲 店 和 1 範例 素 麵食 | + 示範 壽司 ERE 406 台 灣 臺中 市 乙 區 示範 里 範例 路 二 段 1166 巷 32 號 同 406 台 灣 臺中 市 乙 區 範例 里 示範 北 路 13 巷 | 63 號 4 上 406 台 灣 臺中 市 乙 區 示範 里 範例 三 街 17 號 10 樓 之 3 只 妃 發 ~ 段 ¥F, 同 Rid",
    areaTexts: ["$293","$293","$293","oo","oo","os","os",") os","sl","| o","| o"],
  },
  {
    file: "S__108781574_0.jpg",
    fare: "115",
    minutes: "22",
    distance: "5.8",
    bonus: "43",
    fullText:
      "m207 CREEEED - ~ = O LE 段 條 休 章 人 2 : As =® 3 同 5 : 3 司 O ’ y P . so8 太 | ~1 忠 男 - 範例 圖 交 & 器 集 全 W p e 同 x w BER—F 四 三 密 仿 3 R B 春 跨 B ® 示範 西 路 一 段 和 ( 說 「 而 全 範例 蟬 才 以 Qa 了 | 洶 : x | $115 = 全 包含 基本 報酬 加 成 $43.00 ” 現金 付款 G 總計 22 分鐘 (5.8 公里 ) i FREER n 403 台 灣 臺 中 市 甲 區 示範 里 範例 街 16 號 一 外 eui }",
    areaTexts: ["4 9","3","3",")","I"],
  },
  {
    file: "S__108781575_0.jpg",
    fare: "115",
    minutes: "22",
    distance: "5.8",
    bonus: "43",
    fullText:
      "207 CHENEID O -< 人 路 二 段 2 全 N 1! 全 同 : As =® 3 L & £OTE 4 hes 3 生 & . 4o® 太 | 品! 號 - 範例 圖 交 & 器 集 全 W 洽 品 同 如 狂 。 示範 路 一 自 = 三 密 5 3 R B 春 中 B 器 示範 西 路 一 自 和 ( 說 「 而 全 範例 蟬 才 以 Qa 了 | 洶 : x | $115 3 11 , 包含 基本 報酬 加 成 $43.00 ” 現金 付款 G 總計 22 分鐘 (5.8 公里 ) i 示範 燒 臘 n 403 台 灣 臺中 市 甲 區 示範 里 範例 街 16 號 一 條 eui }",
    areaTexts: ["4 9","3","3",")","I"],
  },
  {
    file: "S__108781576_0.jpg",
    fare: "72",
    minutes: "13",
    distance: "2.5",
    // 截圖上是 $27.00，OCR 讀成 $2700 —— normalizeBonus 要把小數點推回來。
    bonus: "27",
    fullText:
      "11:19 隆 ml 全 本 及 J 信用 全 &F Eas == x | $72 8 包含 基本 報酬 加 成 $2700 ” 現金 付款 G 總計 13 分鐘 (2.5 公里 ) | 示範 台 中 甲 店 n 407 台 灣 臺中 市 甲 區 示範 里 範例 路 400 號 & 需 顧客 確認 es e ABt F",
    areaTexts: ["2o","I","o","s","$72","$72","$72"],
  },
  {
    file: "S__108781577_0.jpg",
    fare: "135",
    minutes: "25",
    distance: "8.3",
    bonus: "51",
    fullText:
      "x 1:18 了 pt T@Ea 4 sa 信 窒 器 示範 路 全 說 纖 仿 @ = & P 路 二 段 則 三 全 埠 全 ® &x 2 E 區 性 x 包含 基本 報酬 加 成 $51.00 ” 現金 付款 G 總計 25 分鐘 (8.3 公里 ) ? 範例 茗 品 台 中 甲 店 | Taiwan 台 中 市 台 中 市 甲 區 示範 路 三 段 758 巷 17 號 | (I3Z 52. | 說 人 的",
    areaTexts: ["1S","1","1S","$135","$135","$135","ls","os"],
  },
];
