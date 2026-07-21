import {
  LEGAL_FLOOR_PAY,
  MINIMUM_HOURLY_WAGE,
  PAY_PER_MINUTE,
  PLATFORM_MULTIPLIER,
  roundMoney,
  type OrderVerdict,
} from "../lib/pay";

interface ResultProps {
  verdict: OrderVerdict;
}

export default function Result({ verdict }: ResultProps) {
  const { ready, passes, difference, legalMinimum, perKm, base } = verdict;

  const tone = !ready
    ? "border-line bg-white"
    : passes
      ? "border-emerald-300 bg-emerald-50"
      : "border-red-300 bg-red-50";

  return (
    <section className={`rounded-lg border p-4 shadow-sm ${tone}`}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-muted">
            {base ? "判斷結果（含加成）" : "判斷結果"}
          </p>
          <h2 className="mt-1 text-2xl font-black">
            {!ready && "等待資料"}
            {ready && passes && "估算符合"}
            {ready && !passes && "可能低於"}
          </h2>
        </div>

        <div className="rounded-md bg-white px-3 py-2 text-right shadow-sm">
          <div className="text-xs text-muted">差額</div>
          <div
            className={`text-xl font-black tabular-nums ${
              ready && !passes ? "text-danger" : "text-brand-deep"
            }`}
          >
            {ready ? `${roundMoney(difference)}元` : "—"}
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-md bg-white p-3">
          <div className="text-muted">專法估算最低</div>
          <div className="mt-1 text-lg font-black tabular-nums">
            {ready ? `${roundMoney(legalMinimum)}元` : "—"}
          </div>
        </div>
        <div className="rounded-md bg-white p-3">
          <div className="text-muted">每公里收入</div>
          <div className="mt-1 text-lg font-black tabular-nums">
            {perKm !== null ? `${roundMoney(perKm)}元/km` : "—"}
          </div>
        </div>
      </div>

      {ready && base && (
        <div
          className={`mt-3 rounded-md border bg-white p-3 ${
            base.passes ? "border-emerald-300" : "border-red-300"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-muted">扣除加成後</p>
              <p className="mt-0.5 text-xl font-black">
                {base.passes ? "仍然符合" : "可能低於"}
              </p>
              <p className="mt-1 text-base font-bold tabular-nums">
                基本報酬 {roundMoney(base.pay)}元
              </p>
            </div>

            <div className="text-right">
              <div className="text-xs text-muted">差額</div>
              <div
                className={`text-xl font-black tabular-nums ${
                  base.passes ? "text-brand-deep" : "text-danger"
                }`}
              >
                {roundMoney(base.difference)}元
              </div>
            </div>
          </div>

          <p className="mt-2 text-xs leading-5 text-muted">
            加成屬於平台的促銷加給，隨時可能取消。這一列是把加成拿掉之後，
            平台本身給的基本報酬是否還撐得住專法門檻。
          </p>
        </div>
      )}

      <p className="mt-3 text-xs leading-5 text-muted">
        以最低工資 {MINIMUM_HOURLY_WAGE} 元/小時、外送專法 {PLATFORM_MULTIPLIER} 倍估算，
        公式為 max({LEGAL_FLOOR_PAY}, 分鐘 × {PAY_PER_MINUTE.toFixed(3)})。
        實際判斷仍以接單到完成的外送服務期間和主管機關認定為準。
      </p>
    </section>
  );
}
