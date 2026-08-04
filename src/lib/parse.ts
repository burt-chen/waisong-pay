/**
 * 把 OCR 出來的文字轉成「報酬 / 加成 / 分鐘 / 公里」四個欄位。
 *
 * 目前支援兩種版面：Uber Eats（$ 前綴、整數報酬、有加成子句）與 foodpanda
 * （$ 後綴、報酬帶小數、金額標「每單收入」）。兩者靠金額形狀區分，不必先偵測。
 *
 * 這裡全部是純函式，沒有 DOM 依賴，可以直接用真實截圖的 OCR 輸出寫測試。
 * 調整任何啟發式規則前請先補一筆 fixture，再改權重。
 */

/**
 * OCR 數字的合理下限。
 *
 * 注意：這個值刻意與 pay.ts 的 LEGAL_FLOOR_PAY(45) 脫鉤。
 * 舊版把兩者混用，導致低於 45 元的訂單會被當成雜訊丟掉 —— 而那正是這個工具
 * 最該抓出來的訂單。下限只用來濾掉明顯的雜訊，不代表任何法規門檻。
 */
export const MIN_PLAUSIBLE_FARE = 10;
export const MAX_PLAUSIBLE_FARE = 999;

/** 台灣單筆外送報酬的常見區間，只作為排序偏好，不是硬性過濾。 */
const TYPICAL_FARE_LOW = 40;
const TYPICAL_FARE_HIGH = 250;

/** 外送距離幾乎不會超過這個公里數，用來判斷 OCR 是否吃掉了小數點。 */
const MAX_PLAUSIBLE_DISTANCE_KM = 20;

/** 加成不可能超過這個金額，超過的一律當成 OCR 吃掉小數點。 */
const MAX_PLAUSIBLE_BONUS = 999;

export type FareConfidence = "high" | "medium" | "low" | "none";

export interface FareResult {
  /** 找不到時為空字串。 */
  value: string;
  confidence: FareConfidence;
}

export interface TripResult {
  minutes: string;
  distance: string;
  /** 距離是由「疑似遺失小數點」推回來的，UI 應提示使用者確認。 */
  distanceInferred: boolean;
}

export interface BonusResult {
  /** 沒有加成子句時為空字串。 */
  value: string;
  /** 金額是由「疑似遺失小數點」推回來的，UI 應提示使用者確認。 */
  inferred: boolean;
}

export interface ParsedOrder extends TripResult {
  pay: string;
  payConfidence: FareConfidence;
  /** 報酬中屬於「包含基本報酬加成」的部分，沒有這一行時為空字串。 */
  bonus: string;
  bonusInferred: boolean;
}

/** 全形數字轉半形。 */
export function toHalfWidthDigits(value: string): string {
  return value.replace(/[０-９]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - 0xfee0),
  );
}

/**
 * 從含雜訊的字串取出第一個數值。
 *
 * 逗號一律視為千分位（台灣慣例）而非小數點，因此 "1,234" → 1234。
 * 舊版用 .replace(",", ".") 只換掉第一個逗號且語意相反，會把 1,234 讀成 1.234。
 */
export function parseNumber(value: string): number {
  const normalized = toHalfWidthDigits(value).replace(/,/g, "");
  const match = normalized.match(/\d+(?:\.\d+)?/);
  if (!match) return 0;

  const parsed = Number.parseFloat(match[0]);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 統一全形符號與 CJK 詞彙間的空白，讓後續 regex 不必處理各種變體。 */
export function normalizeOcrText(text: string): string {
  return toHalfWidthDigits(text)
    .replace(/＄/g, "$")
    .replace(/\s+/g, " ")
    .replace(/公\s*里/g, "公里")
    .replace(/分\s*鐘/g, "分鐘")
    .replace(/總\s*計/g, "總計")
    .trim();
}

/**
 * 修復 OCR 常見的字元誤判。
 * 這組對應是針對 Uber Eats 的字型調出來的，換平台可能要重調。
 */
function repairDigits(raw: string): string {
  return raw
    .replace(/[Oo()]/g, "0")
    .replace(/[Il|]/g, "1")
    .replace(/[Ss]/g, "5")
    .replace(/B/g, "8")
    .replace(/\D/g, "");
}

/**
 * Uber Eats：報酬是整數、$ 在前。尾端的 (?![\d.,]) 擋掉帶小數的金額 ——
 * 在 Uber 版面裡帶小數的都是「加成」那一行，少了它 "$110.00" 會被回溯成 "11"。
 *
 * ⚠️ foodpanda 剛好相反：報酬本身就帶小數、$ 在數字後（見 DOLLAR_SUFFIX）。
 * 所以「報酬一定是整數」只對 Uber 成立，別把這個假設帶到別的地方。
 */
const DOLLAR_EXACT = /(?:NT\$|\$)\s*(\d{1,4})(?![\d.,])/gi;
const DOLLAR_FUZZY = /(?:NT\$|\$)\s*([\dOoIl|SsB()]{1,5})(?![\d.,])/gi;
const BARE_NUMBER = /\b(\d{1,4})\b/g;

/**
 * foodpanda 的「每單收入」把金額印成「49.01 $」：兩位小數。
 *
 * 錨點刻意放在「兩位小數」這個形狀，而不是 $ —— 實測 OCR 常把那個 $ 讀成
 * 別的字（img/S__108937223 的「49.01 $」被讀成「49.01 持」），$ 靠不住。
 * 夾單的「+45.00 $」前綴也一併被這個形狀涵蓋，不必特別處理。
 *
 * 這個形狀在去掉加成子句後的 Uber 版面裡不會出現：Uber 報酬是整數、距離是
 * 一位小數、加成 $85.00 已被 stripBonusClause 移除。所以兩位小數等於
 * foodpanda 報酬的專屬指紋，兩個平台不必先偵測就能共存。
 */
const PAY_WITH_CENTS = /(\d{1,4}\.\d{2})(?!\d)/g;

/**
 * 「包含基本報酬加成 $85.00」說的是這筆報酬裡有多少來自加成，不是報酬本身。
 * 它就印在主要金額正下方，是實測中最主要的誤判來源 —— 9 張真實截圖裡有 3 張
 * 因為它讀錯（$225 讀成 85、$293 讀成 110、$135 讀成 51）。
 * 在抽取金額前先把整個子句連同金額一起移除。
 */
const BONUS_CLAUSE = /(?:包\s*含[^$]{0,24})?加\s*成\s*\$?\s*([\d.,]+)/g;

export function stripBonusClause(text: string): string {
  return text.replace(BONUS_CLAUSE, " ").replace(/\s+/g, " ").trim();
}

/**
 * 加成金額正規化。
 *
 * 加成一律印成「$NN.00」兩位小數，所以 OCR 一旦吃掉小數點就會多出兩個零
 * （實測有 $27.00 被讀成 $2700）。四位數以上又剛好整除 100 的，一律當成
 * 小數點遺失還原回去 —— 但標記 inferred，因為這是推測而非讀到的值。
 */
export function normalizeBonus(raw: string): BonusResult {
  const numeric = parseNumber(raw);
  if (!numeric) return { value: "", inferred: false };

  if (!raw.includes(".") && numeric > MAX_PLAUSIBLE_BONUS && numeric % 100 === 0) {
    return { value: String(numeric / 100), inferred: true };
  }

  if (numeric > MAX_PLAUSIBLE_BONUS) return { value: "", inferred: false };

  // "54.00" → "54"，避免 UI 出現一串沒有意義的零。
  return { value: String(numeric), inferred: false };
}

/**
 * 取出「包含基本報酬加成 $NN.00」裡的加成金額。
 *
 * 這個數字說的是「這筆報酬裡有多少來自加成」，扣掉它才是平台真正給的基本報酬。
 * 只看全頁文字 —— 金額區的裁切圖沒有這行 CJK 文字可以當錨點。
 */
export function extractBonus(fullText: string): BonusResult {
  for (const match of fullText.matchAll(BONUS_CLAUSE)) {
    const bonus = normalizeBonus(match[1]);
    if (bonus.value) return bonus;
  }

  return { value: "", inferred: false };
}

export interface Addresses {
  /** 取餐（店家）地址，找不到為空字串。 */
  pickup: string;
  /** 送餐（客戶）地址。夾單（多筆合併）會有多個，沒有則為空陣列。 */
  dropoffs: string[];
}

/**
 * 城市在前的台灣地址，如「台中市西屯區福星路513號」。
 * 內層字元類容忍一點 OCR 雜字（門牌被讀成 € 之類），否則整段會被打斷抓不到。
 */
const PICKUP_ADDRESS = /[臺台][中北南][市縣][一-鿿\dA-Za-z€之()]{2,40}?號/g;

/** 送餐地址結尾的停用詞：後面接的是樓層、品項、按鈕文字等，不屬於地址。 */
const DROPOFF_STOP = /樓層|品項|需要收取|備註|送餐資訊/;

/**
 * 清理送餐地址：去頭尾雜訊，截到最後一個「市 / 區」為止。
 *
 * 送餐地址是「路…號, 郵遞區號, 市/區」，市或區一定是最後一個有意義的字，
 * 之後常黏著 OCR 讀到的按鈕文字（GETED、(alss…）。截在最後一個市/區就乾淨了。
 */
function cleanDropoff(raw: string): string {
  const spaced = raw.replace(/[,，]/g, " ").replace(/\s+/g, " ").trim();
  const trimmed = spaced.replace(/^[^一-鿿]+/, ""); // 去開頭雜訊（| 等）
  const upToCity = trimmed.match(/^.*[市區]/); // 截到最後一個市/區
  return (upToCity ? upToCity[0] : trimmed).trim();
}

/** 去掉取餐地址裡的 OCR 雜字（€、英數等），只留中文與數字。 */
function cleanPickup(raw: string): string {
  return raw.replace(/[^一-鿿\d之]/g, "");
}

/**
 * 取出取餐與送餐地址，供「開地圖對照平台公里數」用（見 components/MapCheck）。
 *
 * 地址是連續的 CJK+數字，但 OCR 會在每個字之間插空白，所以先把空白全部去掉
 * 才還原得回完整地址。抽得不乾淨也沒關係 —— UI 的地址欄位可以手動修。
 */
export function extractAddresses(fullText: string): Addresses {
  const compact = fullText.replace(/\s+/g, "");

  // 取餐地址在「送餐資訊」之前，城市在前；同區塊可能有多個，取最靠近的一個。
  const before = compact.split("送餐資訊")[0] ?? "";
  const pickups = before.match(PICKUP_ADDRESS);
  const pickup = pickups ? cleanPickup(pickups[pickups.length - 1]) : "";

  // 每個「送餐資訊」後面各有一個客戶地址，夾單會有多個。逐段抓、各自清理。
  const dropoffs: string[] = [];
  for (const block of compact.split("送餐資訊").slice(1)) {
    const chunk = block.split(DROPOFF_STOP)[0] ?? "";
    const dropoff = cleanDropoff(chunk);
    if (dropoff) dropoffs.push(dropoff);
  }

  return { pickup, dropoffs };
}

function collect(text: string, pattern: RegExp, repair: boolean): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(pattern)) {
    const digits = repair ? repairDigits(match[1]) : match[1];
    if (digits) found.push(digits);
  }
  return found;
}

/**
 * 同一個金額區會產生多種前處理版本，各自 OCR 一次。
 * 取「出現次數最多」而不是「第一個」—— 偶發的誤判（例如把 $90 讀成 $748）
 * 會被其他版本的一致結果蓋過去。次數相同時取先出現的。
 */
function majorityVote(candidates: string[]): string | null {
  if (candidates.length === 0) return null;

  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
  }

  let winner: string | null = null;
  let winnerCount = 0;

  for (const [value, count] of counts) {
    if (count > winnerCount) {
      winner = value;
      winnerCount = count;
    }
  }

  return winner;
}

/**
 * 距離正規化。
 *
 * OCR 常吃掉小數點，把「4.5 公里」讀成「45 公里」。外送距離幾乎不可能達到
 * 20 公里以上，所以把 20–99 的整數還原成一位小數 —— 但會標記 inferred，
 * 因為這是猜測而非讀到的值。
 */
export function normalizeDistance(raw: string): {
  value: string;
  inferred: boolean;
} {
  if (!raw) return { value: "", inferred: false };
  if (raw.includes(".")) return { value: raw, inferred: false };

  const numeric = Number.parseInt(raw, 10);
  if (numeric >= MAX_PLAUSIBLE_DISTANCE_KM && numeric <= 99) {
    return {
      value: `${Math.floor(numeric / 10)}.${numeric % 10}`,
      inferred: true,
    };
  }

  return { value: raw, inferred: false };
}

const TRIP_COMBINED =
  /總計\s*(\d{1,3})\s*分鐘\s*[（(]\s*(\d+(?:\.\d+)?)\s*公里\s*[）)]/;
const MINUTES_ONLY = /(\d{1,3})\s*分鐘/;
const DISTANCE_ONLY = /(\d+(?:\.\d+)?)\s*公里/;

/**
 * 從全頁 OCR 文字取出服務時間與距離。
 *
 * distanceTexts 是距離裁切區的辨識文字（foodpanda 專用）：全頁讀不到公里時，
 * 改從這些單獨放大辨識的小塊裡撈。全頁讀得到（Uber）時不會用到，也不會傳進來。
 */
export function extractTrip(
  text: string,
  distanceTexts: string[] = [],
): TripResult {
  const minutes = text.match(MINUTES_ONLY)?.[1] ?? "";

  const combined = text.match(TRIP_COMBINED);
  if (combined) {
    const distance = normalizeDistance(combined[2]);
    return {
      minutes: combined[1],
      distance: distance.value,
      distanceInferred: distance.inferred,
    };
  }

  let distanceRaw = text.match(DISTANCE_ONLY)?.[1] ?? "";
  if (!distanceRaw) {
    for (const candidate of distanceTexts) {
      const match = candidate.match(DISTANCE_ONLY);
      if (match) {
        distanceRaw = match[1];
        break;
      }
    }
  }

  const distance = normalizeDistance(distanceRaw);
  return {
    minutes,
    distance: distance.value,
    distanceInferred: distance.inferred,
  };
}

/**
 * 純數字候選的排序分數，越低越優先。
 *
 * 這一層只在「找不到任何帶 $ 的金額」時才會用到，本質上是在跟地址門牌號碼
 * 搶數字，所以全部都是軟性偏好 —— 不做硬性排除，否則高價長程單會被誤殺。
 */
function scoreBareCandidate(value: string, index: number): number {
  const numeric = Number.parseInt(value, 10);

  const outsideTypicalBand =
    numeric < TYPICAL_FARE_LOW || numeric > TYPICAL_FARE_HIGH ? 5 : 0;
  const roundFareBonus = numeric % 10 === 0 ? -1 : numeric % 5 === 0 ? -0.5 : 0;
  const positionPenalty = index / 100;

  return outsideTypicalBand + roundFareBonus + positionPenalty;
}

/**
 * 取出報酬金額，並回報信心水準：
 *
 *  high   — 全頁文字裡讀到帶 $ 的金額，最可靠
 *  medium — 金額區裁切圖裡讀到帶 $ 的金額（含字元誤判修復）
 *  low    — 只找得到純數字，可能是門牌號碼，UI 應提示使用者確認
 */
export function extractFare(
  fullText: string,
  areaTexts: string[],
  trip: Pick<TripResult, "minutes" | "distance">,
): FareResult {
  const claimedByTrip = new Set(
    [trip.minutes, trip.distance.replace(/\D/g, "")].filter(Boolean),
  );

  const isPlausible = (candidate: string) => {
    const numeric = Number.parseInt(candidate, 10);
    return (
      numeric >= MIN_PLAUSIBLE_FARE &&
      numeric <= MAX_PLAUSIBLE_FARE &&
      !claimedByTrip.has(candidate)
    );
  };

  const stripped = stripBonusClause(fullText);

  // foodpanda：報酬是兩位小數（見 PAY_WITH_CENTS）。這個形狀在去掉加成後的
  // Uber 文字裡不存在，兩者不會互相誤撞；命中即高信心。
  const withCents = collect(stripped, PAY_WITH_CENTS, false).filter(isPlausible);
  if (withCents[0]) return { value: withCents[0], confidence: "high" };

  // Uber Eats：金額是「$225」，$ 在前、整數。
  const exact = collect(stripped, DOLLAR_EXACT, false).filter(isPlausible);
  if (exact[0]) return { value: exact[0], confidence: "high" };

  const fuzzy = areaTexts
    .flatMap((text) => collect(stripBonusClause(text), DOLLAR_FUZZY, true))
    .filter(isPlausible);
  const votedFuzzy = majorityVote(fuzzy);
  if (votedFuzzy) return { value: votedFuzzy, confidence: "medium" };

  const bare = areaTexts
    .flatMap((text) => collect(stripBonusClause(text), BARE_NUMBER, false))
    .filter(isPlausible);
  if (bare.length === 0) return { value: "", confidence: "none" };

  // 純數字沒有 $ 當錨點，先用出現次數，同票再用常見報酬區間等軟性偏好排序。
  const voted = majorityVote(bare);
  const consensus = bare.filter((value) => value === voted).length;
  if (consensus > 1) return { value: voted!, confidence: "low" };

  const best = bare
    .map((value, index) => ({ value, score: scoreBareCandidate(value, index) }))
    .sort((left, right) => left.score - right.score)[0];

  return { value: best.value, confidence: "low" };
}

/** OCR 結果 → 三個欄位。fullText 與 areaTexts 都應先經過 normalizeOcrText。 */
export function parseOrder(
  fullText: string,
  areaTexts: string[],
  distanceTexts: string[] = [],
): ParsedOrder {
  const trip = extractTrip(fullText, distanceTexts);
  const fare = extractFare(fullText, areaTexts, trip);
  const bonus = extractBonus(fullText);

  return {
    ...trip,
    pay: fare.value,
    payConfidence: fare.confidence,
    bonus: bonus.value,
    bonusInferred: bonus.inferred,
  };
}
