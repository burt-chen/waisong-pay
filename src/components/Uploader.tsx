import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { OcrProgress } from "../lib/ocr";

export type UploadStatus = "idle" | "working" | "ready" | "error";

interface UploaderProps {
  status: UploadStatus;
  progress: OcrProgress | null;
  error: string;
  /** 這次辨識花掉的毫秒數，還沒跑完時為 null。 */
  elapsedMs: number | null;
  onSelect: (file: File) => void;
  /** 使用者可能還沒選圖就先把引擎載起來，減少等待感。 */
  onPrepare: () => void;
}

const PHASE_LABEL: Record<OcrProgress["phase"], string> = {
  preparing: "處理圖片中",
  "loading-engine": "載入辨識引擎",
  recognizing: "正在辨識文字",
};

/** 第一張要載引擎（實測約 50 秒），之後每張約 6–15 秒，秒數取一位小數就夠。 */
function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)} 秒`;
}

/**
 * 剪貼簿讀取需要 HTTPS（或 localhost），而且不是每個瀏覽器都給。
 *
 * 這裡刻意「不」拿它來決定按不按得到 —— 舊版把按鈕整個藏起來，結果在
 * iPhone 上按鈕消失、畫面上又沒有任何說明，使用者根本分不出是壞掉還是
 * 不支援。手機端最主要的入口不能這樣靜默消失，改成按下去才講原因。
 */
function clipboardUnavailableReason(): string | null {
  if (!window.isSecureContext) {
    return "這個網址不是 HTTPS，瀏覽器不允許讀取剪貼簿。請改用上面的「選擇截圖」。";
  }
  if (typeof navigator.clipboard?.read !== "function") {
    return "這個瀏覽器不支援讀取剪貼簿裡的圖片，請改用上面的「選擇截圖」。";
  }
  return null;
}

export default function Uploader({
  status,
  progress,
  error,
  elapsedMs,
  onSelect,
  onPrepare,
}: UploaderProps) {
  const [clipboardError, setClipboardError] = useState("");

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) onSelect(file);

    // 清掉 value，讓使用者可以連續選同一個檔案重試。
    event.target.value = "";
  }

  /**
   * 主動去讀剪貼簿，給 iOS 用。
   *
   * iPhone 沒有實體鍵盤可以按 Ctrl+V，長按網頁空白處也不會有「貼上」選項
   * （那個選單只在可編輯元素才出現），所以 window 的 paste 監聽器在手機上
   * 永遠不會觸發，必須由使用者按這顆按鈕主動撈。
   *
   * Safari 還會在這之後再跳一次原生的貼上確認 —— 那是系統行為，擋不掉也
   * 不該擋，讀取剪貼簿本來就該由使用者當下同意。
   */
  async function handleClipboard() {
    const unavailable = clipboardUnavailableReason();
    if (unavailable) {
      setClipboardError(unavailable);
      return;
    }

    setClipboardError("");

    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((candidate) => candidate.startsWith("image/"));
        if (!type) continue;

        const blob = await item.getType(type);
        onSelect(new File([blob], "clipboard-screenshot", { type }));
        return;
      }

      setClipboardError("剪貼簿裡沒有圖片，請先截圖再回來。");
    } catch {
      // 使用者按了「不允許」，或系統根本沒給權限。
      setClipboardError("讀不到剪貼簿，請改用上面的「選擇截圖」。");
    }
  }

  // paste 監聽器只掛一次，但 onSelect 每次 render 都是新的 function，
  // 所以透過 ref 取最新的那個，避免每打一個字就重掛一次事件。
  const onSelectRef = useRef(onSelect);
  const statusRef = useRef(status);
  useEffect(() => {
    onSelectRef.current = onSelect;
    statusRef.current = status;
  });

  /**
   * 電腦上直接 Ctrl+V 貼截圖。
   *
   * 掛在 window 上，使用者不必先點到某個元素。剪貼簿裡沒有圖片時（例如在
   * 數字欄位貼文字）就完全不介入，讓瀏覽器照常處理。
   */
  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      // tesseract worker 不可重入，辨識中再貼一張會打斷正在跑的那張。
      if (statusRef.current === "working") return;

      const image = [...(event.clipboardData?.items ?? [])].find((item) =>
        item.type.startsWith("image/"),
      );
      const file = image?.getAsFile();
      if (!file) return;

      event.preventDefault();
      onSelectRef.current(file);
    }

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  const percent =
    status === "ready" ? 100 : progress?.phase === "recognizing" ? progress.percent : null;

  return (
    <div className="grid gap-4">
      <label
        className="block cursor-pointer rounded-lg border-2 border-dashed border-brand bg-white p-4 shadow-sm transition-colors hover:bg-brand/5"
        onPointerEnter={onPrepare}
      >
        <input
          accept="image/*"
          className="sr-only"
          type="file"
          onChange={handleChange}
          onClick={onPrepare}
        />
        <span className="block text-lg font-bold">上傳或拍攝訂單截圖</span>
        <span className="mt-1 block text-sm text-muted">
          建議先用 AssistiveTouch 截圖，再到這裡選最新的截圖。
          電腦上可以直接按 Ctrl+V 貼上。
        </span>
        <span className="mt-4 block rounded-md bg-brand px-4 py-3 text-center font-bold text-white">
          選擇截圖
        </span>
      </label>

      <div>
        <button
          className="w-full rounded-md border-2 border-brand bg-white px-4 py-3 font-bold text-brand shadow-sm transition-colors hover:bg-brand/5 disabled:opacity-50"
          disabled={status === "working"}
          type="button"
          onPointerEnter={onPrepare}
          onClick={handleClipboard}
        >
          從剪貼簿貼上截圖
        </button>
        {clipboardError && (
          <p className="mt-2 text-sm font-semibold text-danger" role="alert">
            {clipboardError}
          </p>
        )}
      </div>

      {status !== "idle" && (
        <div className="rounded-lg border border-line bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3 text-sm font-semibold">
            <span>
              {status === "working" && progress ? PHASE_LABEL[progress.phase] : null}
              {status === "ready" && "辨識完成"}
              {status === "error" && "辨識失敗"}
              {elapsedMs !== null && status !== "working" && (
                <span className="ml-2 font-normal text-muted tabular-nums">
                  {formatDuration(elapsedMs)}
                </span>
              )}
            </span>
            {percent !== null && <span>{percent}%</span>}
          </div>

          <div
            aria-valuenow={percent ?? undefined}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3 h-2 overflow-hidden rounded-full bg-canvas"
            role="progressbar"
          >
            <div
              className={`h-full transition-all ${
                status === "error" ? "bg-danger" : "bg-brand"
              }`}
              style={{ width: `${status === "error" ? 100 : (percent ?? 15)}%` }}
            />
          </div>

          {error && (
            <p className="mt-3 text-sm font-semibold text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
