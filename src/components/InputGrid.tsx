import type { FareConfidence } from "../lib/parse";

export interface OrderFields {
  pay: string;
  bonus: string;
  minutes: string;
  distance: string;
}

interface InputGridProps {
  fields: OrderFields;
  payConfidence: FareConfidence;
  distanceInferred: boolean;
  bonusInferred: boolean;
  onChange: (field: keyof OrderFields, value: string) => void;
}

const FIELD_LABELS: Record<keyof OrderFields, string> = {
  pay: "報酬",
  bonus: "加成",
  minutes: "分鐘",
  distance: "公里",
};

/** 只有 OCR 有跑過、而且結果不可靠時才需要提醒使用者核對。 */
function payWarning(confidence: FareConfidence, hasValue: boolean): string | null {
  if (confidence === "none" && !hasValue) return "沒有讀到金額，請手動輸入。";
  if (confidence === "low") return "金額可能誤判成門牌號碼，請核對截圖。";
  return null;
}

/** 加成是報酬的一部分，比報酬還大一定有一邊讀錯了。 */
function bonusWarning(pay: string, bonus: string): string | null {
  const payValue = Number.parseFloat(pay);
  const bonusValue = Number.parseFloat(bonus);
  if (!Number.isFinite(payValue) || !Number.isFinite(bonusValue)) return null;

  return bonusValue > payValue
    ? "加成大於報酬，兩者至少有一個讀錯了，請核對截圖。"
    : null;
}

export default function InputGrid({
  fields,
  payConfidence,
  distanceInferred,
  bonusInferred,
  onChange,
}: InputGridProps) {
  const warnings = [
    payWarning(payConfidence, Boolean(fields.pay)),
    bonusWarning(fields.pay, fields.bonus),
    bonusInferred ? "加成的小數點是推測的，請核對截圖。" : null,
    distanceInferred ? "距離的小數點是推測的，請核對截圖。" : null,
  ].filter(Boolean);

  return (
    <section className="overflow-hidden rounded-lg border border-line bg-white p-4 shadow-sm">
      <div className="grid w-full grid-cols-2 gap-3 min-[480px]:grid-cols-4">
        {(Object.keys(FIELD_LABELS) as (keyof OrderFields)[]).map((field) => (
          <label className="grid min-w-0 gap-1" key={field}>
            <span className="text-xs font-bold text-muted">{FIELD_LABELS[field]}</span>
            <input
              className="block h-12 w-full min-w-0 rounded-md border border-line px-2 text-base font-bold tabular-nums focus:border-brand focus:outline-none"
              inputMode="decimal"
              value={fields[field]}
              onChange={(event) => onChange(field, event.target.value)}
            />
          </label>
        ))}
      </div>

      <p className="mt-3 text-xs leading-5 text-muted">
        「加成」是截圖上「包含基本報酬加成 $NN」的金額，沒有這一行就留空。
      </p>

      {warnings.length > 0 && (
        <ul className="mt-3 grid gap-1 text-xs leading-5 text-muted">
          {warnings.map((warning) => (
            <li key={warning}>⚠️ {warning}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
