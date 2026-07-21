/**
 * 外送專法最低報酬試算。
 *
 * 單筆最低報酬 = max(法定下限, 服務時間分鐘數 × 每分鐘費率)
 * 每分鐘費率     = 最低工資時薪 × 平台加成倍數 ÷ 60
 *
 * 這三個常數會隨基本工資公告調整，集中在這裡以便單點修改。
 * 實際認定仍以「接單到完成的外送服務期間」與主管機關解釋為準。
 */
export const MINIMUM_HOURLY_WAGE = 196;
export const PLATFORM_MULTIPLIER = 1.25;
export const LEGAL_FLOOR_PAY = 45;

/** 每分鐘費率，2026 年為 4.0833…元。 */
export const PAY_PER_MINUTE = (MINIMUM_HOURLY_WAGE * PLATFORM_MULTIPLIER) / 60;

/** 金額顯示用，取到小數第一位。 */
export function roundMoney(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 給定服務時間，回傳該筆訂單的法定最低報酬。
 * 時間未知時仍至少為法定下限。
 */
export function legalMinimumPay(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return LEGAL_FLOOR_PAY;
  return Math.max(LEGAL_FLOOR_PAY, minutes * PAY_PER_MINUTE);
}

export interface OrderInput {
  /** 平台給的報酬（元），已包含加成。 */
  pay: number;
  /** 服務時間（分鐘）。 */
  minutes: number;
  /** 外送距離（公里），僅用於顯示每公里收入，不影響合規判斷。 */
  distance: number;
  /** 報酬裡屬於「基本報酬加成」的部分（元）；沒有加成時為 0。 */
  bonus?: number;
}

export interface BaseVerdict {
  /** 扣掉加成後的基本報酬。 */
  pay: number;
  /** 基本報酬減法定最低；負值代表加成一撤掉就低於專法。 */
  difference: number;
  passes: boolean;
}

export interface OrderVerdict {
  /** 報酬與時間都有值，判斷結果才有意義。 */
  ready: boolean;
  legalMinimum: number;
  /** 報酬減法定最低；負值代表可能低於專法。 */
  difference: number;
  /** 每公里收入；未填距離時為 null。 */
  perKm: number | null;
  passes: boolean;
  /**
   * 扣除加成後的第二組判斷，沒有加成時為 null。
   *
   * 法定最低只跟服務時間有關，所以兩組判斷共用同一個 legalMinimum，
   * 差別只在拿去比的是總報酬還是基本報酬。
   */
  base: BaseVerdict | null;
}

export function evaluateOrder({
  pay,
  minutes,
  distance,
  bonus = 0,
}: OrderInput): OrderVerdict {
  const legalMinimum = legalMinimumPay(minutes);

  // 加成大於報酬一定是 OCR 讀錯（加成本來就是報酬的一部分），
  // 與其顯示負數的基本報酬，不如不下判斷，由 UI 提示使用者核對。
  const hasBonus = bonus > 0 && bonus <= pay;
  const basePay = pay - bonus;

  return {
    ready: pay > 0 && minutes > 0,
    legalMinimum,
    difference: pay - legalMinimum,
    perKm: distance > 0 ? pay / distance : null,
    passes: pay >= legalMinimum,
    base: hasBonus
      ? {
          pay: basePay,
          difference: basePay - legalMinimum,
          passes: basePay >= legalMinimum,
        }
      : null,
  };
}
