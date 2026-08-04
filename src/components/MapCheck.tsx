import { useEffect, useState } from "react";

interface MapCheckProps {
  pickup: string;
  dropoffs: string[];
}

/**
 * Google 地圖的路線規劃 URL。用官方的 ?api=1 通用連結，手機上會直接開
 * Google 地圖 App、電腦上開網頁，都是同一套路線引擎，給的就是真實路線距離。
 *
 * 夾單有多個送餐點：起點是店家，終點是最後一個客戶，中間的當成途經點
 * （waypoints），Google 會依序串起來，算出多段路線的總距離。
 *
 * travelmode 設 two-wheeler（機車）—— 台灣的 Google 地圖 App 支援機車模式，
 * 多半會直接套用；若某些平台沒吃這個值會退回開車，對照公里數的差異不大。
 */
function directionsUrl(origin: string, stops: string[]): string {
  const params = new URLSearchParams({
    api: "1",
    origin,
    destination: stops[stops.length - 1],
    travelmode: "two-wheeler",
  });
  if (stops.length > 1) params.set("waypoints", stops.slice(0, -1).join("|"));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/**
 * 「開地圖對照平台公里數」。
 *
 * App 本身不連任何伺服器 —— 只是把 OCR 抓到的地址填好，讓使用者點一下開
 * 「自己的」Google 地圖看真實路線距離，跟平台顯示的公里一比就知道有沒有算錯。
 * 地址只進使用者自己的地圖 App，截圖與地址都不會離開這個網頁。
 *
 * 地址欄位可編輯：OCR 抓不乾淨時（門牌被讀錯、夾單漏抓）手動改一下再開。
 */
export default function MapCheck({ pickup, dropoffs }: MapCheckProps) {
  const [from, setFrom] = useState(pickup);
  // 至少留一格讓使用者能手動輸入，即使 OCR 沒抓到送餐地址。
  const [tos, setTos] = useState<string[]>(dropoffs.length ? dropoffs : [""]);

  // 換一張截圖就重設欄位。使用者編輯後的值只活到下一次辨識，夠用。
  useEffect(() => setFrom(pickup), [pickup]);
  useEffect(() => setTos(dropoffs.length ? dropoffs : [""]), [dropoffs]);

  const stops = tos.map((value) => value.trim()).filter(Boolean);
  const ready = from.trim() !== "" && stops.length > 0;
  const stacked = tos.length > 1;

  function updateTo(index: number, value: string) {
    setTos((current) => current.map((item, i) => (i === index ? value : item)));
  }

  return (
    <section className="grid gap-3 rounded-lg border border-line bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-bold">對照實際距離</p>
        <p className="mt-1 text-xs leading-5 text-muted">
          用 Google 的路線距離跟平台顯示的公里比一比，差很多就是平台可能算錯。
          地址只會進你自己的地圖 App，不會離開這個網頁。
        </p>
      </div>

      <label className="grid gap-1">
        <span className="text-xs font-bold text-muted">取餐地址</span>
        <input
          className="h-11 w-full rounded-md border border-line px-2 text-sm focus:border-brand focus:outline-none"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
          placeholder="店家地址"
        />
      </label>

      {tos.map((value, index) => (
        <label className="grid gap-1" key={index}>
          <span className="text-xs font-bold text-muted">
            {stacked ? `送餐地址 ${index + 1}` : "送餐地址"}
          </span>
          <input
            className="h-11 w-full rounded-md border border-line px-2 text-sm focus:border-brand focus:outline-none"
            value={value}
            onChange={(event) => updateTo(index, event.target.value)}
            placeholder="客戶地址"
          />
        </label>
      ))}

      {stacked && (
        <p className="text-xs leading-5 text-muted">
          夾單：路線會依店家 → 送餐 1 → 送餐 2 的順序串起來算總距離。
        </p>
      )}

      {ready ? (
        <a
          className="block rounded-md bg-brand px-4 py-3 text-center font-bold text-white"
          href={directionsUrl(from.trim(), stops)}
          target="_blank"
          rel="noopener noreferrer"
        >
          在 Google 地圖查看路線
        </a>
      ) : (
        <button
          type="button"
          disabled
          className="block rounded-md bg-brand px-4 py-3 text-center font-bold text-white opacity-50"
        >
          在 Google 地圖查看路線
        </button>
      )}
    </section>
  );
}
