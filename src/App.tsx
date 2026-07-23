import { useEffect, useMemo, useRef, useState } from "react";
import InputGrid, { type OrderFields } from "./components/InputGrid";
import Result from "./components/Result";
import Uploader, { type UploadStatus } from "./components/Uploader";
import { evaluateOrder } from "./lib/pay";
import { parseNumber, parseOrder, type FareConfidence } from "./lib/parse";
import {
  readOrderScreenshot,
  shutdown,
  warmUp,
  type OcrProgress,
} from "./lib/ocr";

const EMPTY_FIELDS: OrderFields = {
  pay: "",
  bonus: "",
  minutes: "",
  distance: "",
};

export default function App() {
  const [status, setStatus] = useState<UploadStatus>("idle");
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [error, setError] = useState("");
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);

  const [fields, setFields] = useState<OrderFields>(EMPTY_FIELDS);
  const [payConfidence, setPayConfidence] = useState<FareConfidence>("none");
  const [distanceInferred, setDistanceInferred] = useState(false);
  const [bonusInferred, setBonusInferred] = useState(false);

  const [previewUrl, setPreviewUrl] = useState("");
  const [ocrText, setOcrText] = useState("");

  // 每次換圖都要釋放上一張的 blob URL，否則會一直累積在記憶體裡。
  const previewUrlRef = useRef("");
  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      void shutdown();
    };
  }, []);

  const verdict = useMemo(
    () =>
      evaluateOrder({
        pay: parseNumber(fields.pay),
        minutes: parseNumber(fields.minutes),
        distance: parseNumber(fields.distance),
        bonus: parseNumber(fields.bonus),
      }),
    [fields],
  );

  async function handleSelect(file: File) {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    setPreviewUrl(URL.createObjectURL(file));

    // 從選到圖開始算，含圖片前處理與引擎載入 —— 使用者實際等待的時間。
    const startedAt = performance.now();

    setStatus("working");
    setProgress({ phase: "preparing", percent: 0 });
    setError("");
    setElapsedMs(null);
    setOcrText("");
    setFields(EMPTY_FIELDS);
    setPayConfidence("none");
    setDistanceInferred(false);
    setBonusInferred(false);

    try {
      const { fullText, areaTexts, distanceTexts } = await readOrderScreenshot(
        file,
        setProgress,
      );
      const parsed = parseOrder(fullText, areaTexts, distanceTexts);

      setFields({
        pay: parsed.pay,
        bonus: parsed.bonus,
        minutes: parsed.minutes,
        distance: parsed.distance,
      });
      setPayConfidence(parsed.payConfidence);
      setDistanceInferred(parsed.distanceInferred);
      setBonusInferred(parsed.bonusInferred);
      setOcrText(
        `${fullText}\n\n金額區：\n${areaTexts.join("\n")}` +
          (distanceTexts.length ? `\n\n距離區：\n${distanceTexts.join("\n")}` : ""),
      );
      setStatus("ready");
    } catch (cause) {
      setStatus("error");
      setError(
        cause instanceof Error
          ? cause.message
          : "辨識失敗。你仍然可以直接手動輸入金額、分鐘和公里。",
      );
    } finally {
      setElapsedMs(performance.now() - startedAt);
      setProgress(null);
    }
  }

  function handleFieldChange(field: keyof OrderFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));

    // 使用者一旦自己改過金額，就不必再提醒他核對 OCR 結果。
    if (field === "pay") setPayConfidence("high");
    if (field === "distance") setDistanceInferred(false);
    if (field === "bonus") setBonusInferred(false);
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 py-5">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-brand-deep">外送訂單 OCR</p>
            <h1 className="mt-1 text-3xl font-black">外送專法估算器</h1>
          </div>
          <div className="rounded-md border border-line bg-white px-3 py-2 text-right shadow-sm">
            <div className="text-xs text-muted">最低估算</div>
            <div className="font-bold">45元起</div>
          </div>
        </header>

        <Uploader
          elapsedMs={elapsedMs}
          error={error}
          onPrepare={warmUp}
          onSelect={handleSelect}
          progress={progress}
          status={status}
        />

        <InputGrid
          bonusInferred={bonusInferred}
          distanceInferred={distanceInferred}
          fields={fields}
          onChange={handleFieldChange}
          payConfidence={payConfidence}
        />

        <Result verdict={verdict} />

        {(previewUrl || ocrText) && (
          <section className="grid gap-3 rounded-lg border border-line bg-white p-4 shadow-sm">
            {previewUrl && (
              <img
                alt="訂單截圖預覽"
                className="max-h-[360px] w-full rounded-md border border-line object-contain"
                src={previewUrl}
              />
            )}
            {ocrText && (
              <details>
                <summary className="cursor-pointer text-sm font-bold text-brand">
                  查看 OCR 文字
                </summary>
                <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-md bg-canvas p-3 text-xs leading-5">
                  {ocrText}
                </pre>
              </details>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
