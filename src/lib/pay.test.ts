import { describe, expect, it } from "vitest";
import {
  LEGAL_FLOOR_PAY,
  PAY_PER_MINUTE,
  evaluateOrder,
  legalMinimumPay,
  roundMoney,
} from "./pay";

describe("legalMinimumPay", () => {
  it("短程訂單適用法定下限", () => {
    // 5 分鐘 × 4.083 = 20.4，低於下限，因此取 45
    expect(legalMinimumPay(5)).toBe(LEGAL_FLOOR_PAY);
  });

  it("下限與費率的交叉點約在 11 分鐘", () => {
    expect(legalMinimumPay(11)).toBe(LEGAL_FLOOR_PAY);
    expect(legalMinimumPay(12)).toBeCloseTo(12 * PAY_PER_MINUTE, 5);
  });

  it("長程訂單按分鐘計價", () => {
    expect(legalMinimumPay(30)).toBeCloseTo(122.5, 5);
  });

  it("時間未知時仍不低於法定下限", () => {
    expect(legalMinimumPay(0)).toBe(LEGAL_FLOOR_PAY);
    expect(legalMinimumPay(Number.NaN)).toBe(LEGAL_FLOOR_PAY);
  });
});

describe("evaluateOrder", () => {
  it("報酬高於法定最低時判定通過", () => {
    const verdict = evaluateOrder({ pay: 150, minutes: 30, distance: 5 });

    expect(verdict.ready).toBe(true);
    expect(verdict.passes).toBe(true);
    expect(roundMoney(verdict.legalMinimum)).toBe(122.5);
    expect(roundMoney(verdict.difference)).toBe(27.5);
    expect(verdict.perKm).toBeCloseTo(30, 5);
  });

  it("報酬低於法定最低時判定不通過", () => {
    const verdict = evaluateOrder({ pay: 100, minutes: 30, distance: 5 });

    expect(verdict.passes).toBe(false);
    expect(roundMoney(verdict.difference)).toBe(-22.5);
  });

  it("報酬剛好等於法定最低時視為通過", () => {
    const verdict = evaluateOrder({ pay: 45, minutes: 10, distance: 2 });
    expect(verdict.passes).toBe(true);
    expect(verdict.difference).toBe(0);
  });

  it("低於 45 元的短程訂單會被標記為不通過", () => {
    // 這是本工具存在的理由：專法下限是 45 元，38 元必須被抓出來。
    const verdict = evaluateOrder({ pay: 38, minutes: 8, distance: 1.2 });

    expect(verdict.ready).toBe(true);
    expect(verdict.passes).toBe(false);
    expect(verdict.difference).toBe(-7);
  });

  it("foodpanda 照公式付到分：49.01 元 / 12 分剛好壓過門檻", () => {
    // 12 × 4.08333 = 49.00 整，平台付 49.01，只高出 1 分錢。
    // 這類平台把報酬算到小數，所以報酬欄要能收帶小數的值。
    const verdict = evaluateOrder({ pay: 49.01, minutes: 12, distance: 1.9 });

    expect(roundMoney(verdict.legalMinimum)).toBe(49);
    expect(verdict.passes).toBe(true);
    expect(verdict.difference).toBeCloseTo(0.01, 5);
  });

  it("缺少報酬或時間時不下判斷", () => {
    expect(evaluateOrder({ pay: 0, minutes: 30, distance: 5 }).ready).toBe(false);
    expect(evaluateOrder({ pay: 150, minutes: 0, distance: 5 }).ready).toBe(false);
  });

  it("未填距離時不計算每公里收入", () => {
    expect(evaluateOrder({ pay: 150, minutes: 30, distance: 0 }).perKm).toBeNull();
  });

  it("沒有加成時不做第二組判斷", () => {
    expect(evaluateOrder({ pay: 150, minutes: 30, distance: 5 }).base).toBeNull();
    expect(
      evaluateOrder({ pay: 150, minutes: 30, distance: 5, bonus: 0 }).base,
    ).toBeNull();
  });

  it("加成撐住門檻時，扣掉加成就低於專法", () => {
    // 這是實測的 S__108781577_0：$135 裡有 $51 是加成，基本報酬只剩 84。
    const verdict = evaluateOrder({
      pay: 135,
      minutes: 25,
      distance: 8.3,
      bonus: 51,
    });

    expect(verdict.passes).toBe(true);
    expect(roundMoney(verdict.legalMinimum)).toBe(102.1);
    expect(verdict.base).toMatchObject({ pay: 84, passes: false });
    expect(roundMoney(verdict.base!.difference)).toBe(-18.1);
  });

  it("扣掉加成仍高於門檻時兩組都通過", () => {
    const verdict = evaluateOrder({
      pay: 200,
      minutes: 30,
      distance: 5,
      bonus: 40,
    });

    expect(verdict.passes).toBe(true);
    expect(verdict.base).toMatchObject({ pay: 160, passes: true });
  });

  it("每公里收入仍以含加成的實收報酬計算", () => {
    const verdict = evaluateOrder({ pay: 150, minutes: 30, distance: 5, bonus: 50 });
    expect(verdict.perKm).toBeCloseTo(30, 5);
  });

  it("加成大於報酬一定是讀錯，不下第二組判斷", () => {
    // 加成本來就是報酬的一部分，出現這種值就別顯示負數的基本報酬。
    expect(
      evaluateOrder({ pay: 72, minutes: 13, distance: 2.5, bonus: 2700 }).base,
    ).toBeNull();
  });
});
