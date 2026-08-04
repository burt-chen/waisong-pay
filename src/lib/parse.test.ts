import { describe, expect, it } from "vitest";
import {
  extractAddresses,
  extractBonus,
  extractFare,
  extractTrip,
  normalizeBonus,
  normalizeDistance,
  normalizeOcrText,
  parseNumber,
  parseOrder,
  stripBonusClause,
} from "./parse";
import { REAL_SCREENSHOTS } from "./real-screenshots.fixture";

/**
 * 以下 fixture 是依照程式預期的版面形狀手寫的，尚未用真實截圖的 OCR 輸出校正過。
 * 拿到真實截圖後，請把 normalizeOcrText() 的實際輸出貼進來取代這些字串，
 * 這組測試才能真正防止 OCR 規則的回歸。
 */
const UBER_OFFER = normalizeOcrText(
  "$120 總計 25 分鐘 (4.5 公里) 取餐 麥當勞 松高店 送達 台北市信義區松高路 68 號",
);

describe("parseNumber", () => {
  it("從含符號的字串取出數值", () => {
    expect(parseNumber("$120")).toBe(120);
    expect(parseNumber("4.5 公里")).toBe(4.5);
    expect(parseNumber("NT$ 88")).toBe(88);
  });

  it("逗號視為千分位而非小數點", () => {
    // 舊版的 .replace(",", ".") 會把這個讀成 1.234
    expect(parseNumber("1,234")).toBe(1234);
  });

  it("支援全形數字", () => {
    expect(parseNumber("１２０")).toBe(120);
  });

  it("沒有數字時回傳 0", () => {
    expect(parseNumber("")).toBe(0);
    expect(parseNumber("無資料")).toBe(0);
  });
});

describe("normalizeOcrText", () => {
  it("收斂全形符號與 CJK 詞彙間的空白", () => {
    expect(normalizeOcrText("＄１２０ 總 計 25 分 鐘 (4.5 公 里)")).toBe(
      "$120 總計 25 分鐘 (4.5 公里)",
    );
  });
});

describe("normalizeDistance", () => {
  it("已有小數點時原樣保留", () => {
    expect(normalizeDistance("4.5")).toEqual({ value: "4.5", inferred: false });
  });

  it("把疑似遺失小數點的整數還原並標記", () => {
    expect(normalizeDistance("45")).toEqual({ value: "4.5", inferred: true });
  });

  it("合理範圍內的整數距離不動它", () => {
    expect(normalizeDistance("8")).toEqual({ value: "8", inferred: false });
  });
});

describe("extractTrip", () => {
  it("從「總計 N 分鐘（N 公里）」取出兩個值", () => {
    expect(extractTrip(UBER_OFFER)).toEqual({
      minutes: "25",
      distance: "4.5",
      distanceInferred: false,
    });
  });

  it("支援全形括號", () => {
    const text = normalizeOcrText("總計 18 分鐘（3.2 公里）");
    expect(extractTrip(text)).toMatchObject({ minutes: "18", distance: "3.2" });
  });

  it("沒有合併格式時退回各自比對", () => {
    const text = normalizeOcrText("預計 12 分鐘 距離 2.8 公里");
    expect(extractTrip(text)).toMatchObject({ minutes: "12", distance: "2.8" });
  });

  it("完全找不到時回傳空字串", () => {
    expect(extractTrip("無關文字")).toEqual({
      minutes: "",
      distance: "",
      distanceInferred: false,
    });
  });
});

describe("extractFare", () => {
  const trip = { minutes: "25", distance: "4.5" };

  it("全頁文字讀到 $ 金額時信心為 high", () => {
    expect(extractFare(UBER_OFFER, [], trip)).toEqual({
      value: "120",
      confidence: "high",
    });
  });

  it("僅金額區讀到 $ 金額時信心為 medium 並修復字元誤判", () => {
    // OCR 把 105 讀成 "IOS"
    const result = extractFare("總計 25 分鐘", ["$IOS"], trip);
    expect(result).toEqual({ value: "105", confidence: "medium" });
  });

  it("只剩純數字時信心為 low", () => {
    const result = extractFare("總計 25 分鐘", ["120"], trip);
    expect(result).toEqual({ value: "120", confidence: "low" });
  });

  it("排除已被時間與距離用掉的數字", () => {
    // 25 是分鐘、45 是距離 4.5 去掉小數點，都不該被當成報酬
    const result = extractFare("總計 25 分鐘", ["25", "45", "90"], trip);
    expect(result.value).toBe("90");
  });

  it("低於 45 元的報酬必須被讀出來", () => {
    // 舊版把 OCR 下限與法定下限(45)綁在一起，38 元會被當成雜訊丟掉，
    // 導致這個工具在最該示警的訂單上靜默失效。
    const text = normalizeOcrText("$38 總計 8 分鐘 (1.2 公里)");
    const result = extractFare(text, [], { minutes: "8", distance: "1.2" });

    expect(result).toEqual({ value: "38", confidence: "high" });
  });

  it("不因金額偏高就排除長程高價單", () => {
    const text = normalizeOcrText("$320 總計 55 分鐘 (12.4 公里)");
    const result = extractFare(text, [], { minutes: "55", distance: "12.4" });

    expect(result.value).toBe("320");
  });

  it("純數字候選偏好落在常見報酬區間的值", () => {
    // 168 是門牌號碼，120 是報酬
    const result = extractFare("總計 25 分鐘", ["168", "120"], trip);
    expect(result.value).toBe("120");
  });

  it("找不到任何候選時回傳 none", () => {
    expect(extractFare("總計 25 分鐘", [], trip)).toEqual({
      value: "",
      confidence: "none",
    });
  });
});

/**
 * foodpanda 版面。這裡的字串是照 App 版面手寫的格式測試（跟 UBER_OFFER 一樣），
 * 不是真實 OCR 輸出 —— 真實迴歸 fixture 要等三張截圖跑過管線、拿到實際輸出再補。
 */
describe("foodpanda 版面", () => {
  it("報酬是「49.01 $」時取兩位小數", () => {
    const text = normalizeOcrText("每單收入 49.01 $ (1.9 公里) 12 分鐘");
    const result = extractFare(text, [], { minutes: "12", distance: "1.9" });
    expect(result).toEqual({ value: "49.01", confidence: "high" });
  });

  it("OCR 把 $ 讀成別的字時，仍靠兩位小數認出報酬", () => {
    // 實測 img/S__108937223：「49.01 $」被 OCR 讀成「49.01 持」
    const text = normalizeOcrText("每單收入 49.01 持 12 分鐘");
    expect(extractFare(text, [], { minutes: "12", distance: "" }).value).toBe("49.01");
  });

  it("夾單的「+45.00 $」前綴不影響取值", () => {
    const text = normalizeOcrText("夾單訂單依系統顯示金額為主 +45.00 $ (0.4 公里) 3 分鐘");
    const result = extractFare(text, [], { minutes: "3", distance: "0.4" });
    expect(result.value).toBe("45.00");
  });

  it("沒有「總計」前綴也能各自取出分鐘與公里", () => {
    const text = normalizeOcrText("69.42 $ (4.3 公里) 17 分鐘");
    expect(extractTrip(text)).toMatchObject({ minutes: "17", distance: "4.3" });
  });

  it("全頁讀不到公里時，改用距離裁切區的文字", () => {
    // 實測：全頁把「(4.3 公里)」讀成垃圾，距離裁切區才讀得到。
    // 裁切區文字尾端的 0 是 (i) 圖示，公里 regex 不理它。
    const trip = extractTrip(normalizeOcrText("每單收入 17 分鐘"), [
      normalizeOcrText("(4.3 公里 ) 0"),
    ]);
    expect(trip).toMatchObject({ minutes: "17", distance: "4.3" });
  });

  it("距離裁切區也讀不到時，距離留空、分鐘仍在", () => {
    // 223 那種距離擠在金額旁的版面：裁切區只撈到雜訊，不硬湊。
    const trip = extractTrip(normalizeOcrText("每單收入 12 分鐘"), ["(1 E8) 0"]);
    expect(trip).toMatchObject({ minutes: "12", distance: "" });
  });

  it("全頁自己讀得到公里時，不理會距離裁切區（Uber 路徑）", () => {
    const trip = extractTrip(normalizeOcrText("總計 25 分鐘 (4.5 公里)"), [
      normalizeOcrText("(9.9 公里 )"),
    ]);
    expect(trip).toMatchObject({ minutes: "25", distance: "4.5" });
  });

  it("foodpanda 沒有加成子句，加成欄應為空", () => {
    const text = normalizeOcrText("每單收入 49.01 $ (1.9 公里) 12 分鐘");
    expect(parseOrder(text, [])).toMatchObject({
      pay: "49.01",
      bonus: "",
      minutes: "12",
      distance: "1.9",
    });
  });

  it("Uber 的 $ 前綴整數不會被 foodpanda 的後綴規則搶走", () => {
    // 兩個平台共用 extractFare，這裡確認加入後綴規則沒有動到 Uber 的判讀
    expect(extractFare(UBER_OFFER, [], { minutes: "25", distance: "4.5" }).value).toBe(
      "120",
    );
  });
});

describe("normalizeBonus", () => {
  it("去掉沒有意義的小數零", () => {
    expect(normalizeBonus("54.00")).toEqual({ value: "54", inferred: false });
  });

  it("保留真的有小數的加成", () => {
    expect(normalizeBonus("54.50")).toEqual({ value: "54.5", inferred: false });
  });

  it("把 OCR 吃掉的小數點推回來並標記", () => {
    // 實測：$27.00 被讀成 $2700
    expect(normalizeBonus("2700")).toEqual({ value: "27", inferred: true });
    expect(normalizeBonus("11000")).toEqual({ value: "110", inferred: true });
  });

  it("三位數以內的整數加成不動它", () => {
    expect(normalizeBonus("85")).toEqual({ value: "85", inferred: false });
    expect(normalizeBonus("100")).toEqual({ value: "100", inferred: false });
  });

  it("推不回合理範圍的數字視為讀取失敗", () => {
    // 除不盡 100，還原不了，寧可留白讓使用者自己填
    expect(normalizeBonus("2743")).toEqual({ value: "", inferred: false });
  });

  it("沒有數字時回傳空字串", () => {
    expect(normalizeBonus("")).toEqual({ value: "", inferred: false });
  });
});

describe("extractBonus", () => {
  it("取出「包含基本報酬加成」的金額", () => {
    expect(extractBonus("x | $146 - 包含 基本 報酬 加 成 $54.00 現金 付款")).toEqual({
      value: "54",
      inferred: false,
    });
  });

  it("沒有加成子句時回傳空字串", () => {
    expect(extractBonus(UBER_OFFER)).toEqual({ value: "", inferred: false });
  });

  it("不會把報酬本身當成加成", () => {
    expect(extractBonus("$120 總計 25 分鐘").value).toBe("");
  });
});

describe("extractAddresses", () => {
  it("抓出取餐（城市在前）與送餐（送餐資訊之後）地址", () => {
    // 合成字串（非真實地址），格式照 foodpanda 版面。
    const text = normalizeOcrText(
      "每單收入 49.01 $ 12 分鐘 示範店 (O) 台中市西區示範路 1 號 送餐資訊 範例路 二 段 99 號 , 407, 臺中市 樓層 : 3F",
    );
    expect(extractAddresses(text)).toEqual({
      pickup: "台中市西區示範路1號",
      dropoffs: ["範例路二段99號 407 臺中市"],
    });
  });

  it("OCR 在字元間插的空白會被去掉，還原成完整地址", () => {
    const text = normalizeOcrText("台 中 市 西 區 示 範 路 1 號 送餐資訊 範例 街 8 號 臺中市");
    expect(extractAddresses(text).pickup).toBe("台中市西區示範路1號");
  });

  it("送餐地址尾巴黏到按鈕文字時，截到最後一個市/區為止", () => {
    // 實測 OCR 會把後面的按鈕字（GETED 之類）黏進地址。
    const text = normalizeOcrText("送餐資訊 範例路 9 號 , 407, 台中市 (alssasGEED");
    expect(extractAddresses(text).dropoffs).toEqual(["範例路9號 407 台中市"]);
  });

  it("夾單：多個送餐資訊各自抓成一筆", () => {
    const text = normalizeOcrText(
      "示範店 台中市西區示範路 1 號 " +
        "送餐資訊 甲路 5 號 , 407, 臺中市 樓層 : 2F " +
        "送餐資訊 乙街 8 號 , 408, 南屯區",
    );
    expect(extractAddresses(text)).toEqual({
      pickup: "台中市西區示範路1號",
      dropoffs: ["甲路5號 407 臺中市", "乙街8號 408 南屯區"],
    });
  });

  it("取餐門牌被 OCR 讀成雜字時，去雜字後仍抓得到路名", () => {
    // 實測「文華路6號」的 6 被讀成 €，字元類容忍它、輸出再把雜字清掉。
    const text = normalizeOcrText("台中市西屯區文華路 € 號 送餐資訊 甲路 1 號 臺中市");
    expect(extractAddresses(text).pickup).toBe("台中市西屯區文華路號");
  });

  it("沒有送餐資訊時送餐為空陣列", () => {
    expect(extractAddresses(normalizeOcrText("台中市西區示範路 1 號"))).toEqual({
      pickup: "台中市西區示範路1號",
      dropoffs: [],
    });
  });

  it("完全沒有地址時取餐空、送餐空陣列", () => {
    expect(extractAddresses("每單收入 49.01 $ 12 分鐘")).toEqual({
      pickup: "",
      dropoffs: [],
    });
  });
});

describe("parseOrder", () => {
  it("把四個欄位一次解出來", () => {
    expect(parseOrder(UBER_OFFER, [])).toEqual({
      pay: "120",
      payConfidence: "high",
      bonus: "",
      bonusInferred: false,
      minutes: "25",
      distance: "4.5",
      distanceInferred: false,
    });
  });

  it("有加成時報酬與加成各自歸位", () => {
    const text = normalizeOcrText(
      "x | $146 - 包含 基本 報酬 加 成 $54.00 現金 付款 總計 27 分鐘 (6.5 公里)",
    );

    expect(parseOrder(text, [])).toMatchObject({ pay: "146", bonus: "54" });
  });
});

describe("stripBonusClause", () => {
  it("移除「包含基本報酬加成 $NN.00」整個子句", () => {
    expect(stripBonusClause("x | $146 - 包含 基本 報酬 加 成 $54.00 現金 付款")).toBe(
      "x | $146 - 現金 付款",
    );
  });

  it("OCR 漏掉小數點時也要移除", () => {
    expect(stripBonusClause("x | $72 8 包含 基本 報酬 加 成 $2700 現金 付款")).toBe(
      "x | $72 8 現金 付款",
    );
  });

  it("沒有加成子句時原樣保留", () => {
    expect(stripBonusClause("$90 總計 21 分鐘")).toBe("$90 總計 21 分鐘");
  });

  it("加成金額沒有小數時，只有這一層擋得住", () => {
    // DOLLAR_EXACT 的 (?![\d.,]) 只擋得掉「$85.00」這種帶小數的加成金額。
    // 一旦 OCR 把小數點吃掉變成「$85」，就只剩子句移除能分辨它不是報酬。
    // （實測有出現過 $27.00 被讀成 $2700 的情況，這裡是同一個失效模式。）
    const text = "x | 包含 基本 報酬 加 成 $85 現金 付款 總計 42 分鐘";

    expect(stripBonusClause(text)).not.toContain("85");
    expect(
      extractFare(text, [], { minutes: "42", distance: "13.3" }).value,
    ).not.toBe("85");
  });
});

/**
 * 真實截圖迴歸。
 *
 * fixture 裡的 fullText / areaTexts 是機器擷取的實際 OCR 輸出，
 * ground truth 由人工看圖核對。這是啟發式規則唯一可信的基準。
 */
describe("真實截圖迴歸", () => {
  for (const shot of REAL_SCREENSHOTS) {
    it(`${shot.file} → 報酬 $${shot.fare}`, () => {
      const trip = extractTrip(shot.fullText);
      const fare = extractFare(shot.fullText, shot.areaTexts, trip);

      expect(fare.value).toBe(shot.fare);
      expect(trip.minutes).toBe(shot.minutes);
      expect(trip.distance).toBe(shot.distance);
      expect(extractBonus(shot.fullText).value).toBe(shot.bonus);
    });
  }

  it("「包含基本報酬加成」的金額永遠不能被當成報酬", () => {
    // 這是實測中最主要的誤判來源：修正前 9 張裡有 3 張讀到加成金額。
    const bonusAmounts = ["85", "110", "51", "54", "43", "27"];

    for (const shot of REAL_SCREENSHOTS) {
      const trip = extractTrip(shot.fullText);
      const fare = extractFare(shot.fullText, shot.areaTexts, trip);
      expect(bonusAmounts).not.toContain(fare.value);
    }
  });
});
