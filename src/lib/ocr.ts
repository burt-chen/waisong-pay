/**
 * tesseract.js 的封裝層。
 *
 * 和舊版的兩個差別：
 *   1. 資源全部同源自持（見 scripts/vendor-tesseract.mjs），離線也能跑
 *   2. worker 建立一次後重複使用，第二張之後的截圖不用再付初始化成本
 */
import { PSM, createWorker, type Worker } from "tesseract.js";
import {
  renderDistanceAreas,
  renderFareAreas,
  renderFullPage,
  loadImage,
} from "./image";
import { normalizeOcrText } from "./parse";

const base = import.meta.env.BASE_URL;
const assetPaths = {
  workerPath: `${base}tesseract/worker.min.js`,
  corePath: `${base}tesseract/core`,
  langPath: `${base}tesseract/lang`,
};

export type OcrPhase = "preparing" | "loading-engine" | "recognizing";

export interface OcrProgress {
  phase: OcrPhase;
  /** 0–100，只有 recognizing 階段才有意義。 */
  percent: number;
}

export interface OcrResult {
  /** 全頁辨識文字，已正規化。 */
  fullText: string;
  /** 金額區各種前處理版本的辨識文字，已正規化。 */
  areaTexts: string[];
  /** 距離區的辨識文字，只有全頁讀不到公里時才有值（foodpanda）。 */
  distanceTexts: string[];
}

let fullPageWorker: Promise<Worker> | null = null;
let fareWorker: Promise<Worker> | null = null;
let distanceWorker: Promise<Worker> | null = null;

/**
 * logger 在 worker 建立時就綁死，但 worker 是重複使用的（而且可能由 warmUp()
 * 搶先建立），所以回呼必須放在模組層讓每次辨識自己掛上，不能捕捉在閉包裡。
 */
let progressHandler: ((progress: OcrProgress) => void) | null = null;

function createFullPageWorker() {
  return createWorker("chi_tra+eng", 1, {
    ...assetPaths,
    logger: (message: { status?: string; progress?: number }) => {
      if (message.status === "recognizing text") {
        progressHandler?.({
          phase: "recognizing",
          percent: Math.round((message.progress ?? 0) * 100),
        });
      }
    },
  });
}

async function createFareWorker() {
  // 金額區只有數字和 $，限制字元集能大幅減少誤判；
  // PSM 7 告訴 tesseract 這是單行文字，不要試圖做版面分析。
  const worker = await createWorker("eng", 1, assetPaths);
  await worker.setParameters({
    tessedit_char_whitelist: "$0123456789OoSsIl|()",
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
  });
  return worker;
}

async function createDistanceWorker() {
  // 距離要讀「N.N 公里」的中文，不能用金額 worker 的純數字白名單。
  // 單行 PSM，因為裁切區就是一行。這個 worker 只有 foodpanda 會用到，
  // 所以懶得在 warmUp 建，等真的讀不到公里時才 lazy 建。
  const worker = await createWorker("chi_tra+eng", 1, assetPaths);
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  return worker;
}

/** 預先啟動辨識引擎，讓使用者選圖時就在背景載入。 */
export function warmUp(): void {
  fullPageWorker ??= createFullPageWorker();
  fareWorker ??= createFareWorker();
}

/** 釋放 worker，離開頁面時呼叫。 */
export async function shutdown(): Promise<void> {
  const workers = [fullPageWorker, fareWorker, distanceWorker];
  fullPageWorker = null;
  fareWorker = null;
  distanceWorker = null;

  await Promise.all(
    workers.map(async (pending) => {
      try {
        (await pending)?.terminate();
      } catch {
        // 已經關掉或從未建立，忽略。
      }
    }),
  );
}

/**
 * 讀一張訂單截圖，回傳正規化後的 OCR 文字。
 * 解析成欄位的工作交給 parse.ts。
 *
 * @throws 圖片無法解碼、引擎載入失敗，或完全讀不出任何文字時
 */
export async function readOrderScreenshot(
  file: File,
  onProgress?: (progress: OcrProgress) => void,
): Promise<OcrResult> {
  progressHandler = onProgress ?? null;
  try {
    return await recognize(file, onProgress);
  } finally {
    progressHandler = null;
  }
}

async function recognize(
  file: File,
  onProgress?: (progress: OcrProgress) => void,
): Promise<OcrResult> {
  onProgress?.({ phase: "preparing", percent: 0 });

  const { image, release } = await loadImage(file);
  let fullPageImage: string;
  let fareImages: string[];
  let distanceImages: string[];

  try {
    fullPageImage = renderFullPage(image);
    fareImages = renderFareAreas(image);
    // 裁切很便宜，一律先算好；真正花時間的 OCR 才視需要才跑（見下方）。
    distanceImages = renderDistanceAreas(image);
  } finally {
    release();
  }

  onProgress?.({ phase: "loading-engine", percent: 0 });

  fullPageWorker ??= createFullPageWorker();
  fareWorker ??= createFareWorker();

  const [fullPage, fare] = await Promise.all([fullPageWorker, fareWorker]);

  const [fullResult, areaResults] = await Promise.all([
    fullPage.recognize(fullPageImage),
    // 金額區共用同一個 worker，必須依序執行 —— tesseract worker 不可重入。
    fareImages.reduce<Promise<string[]>>(
      async (pending, areaImage) => [
        ...(await pending),
        (await fare.recognize(areaImage)).data.text,
      ],
      Promise.resolve([]),
    ),
  ]);

  const fullText = normalizeOcrText(fullResult.data.text);
  const areaTexts = areaResults.map(normalizeOcrText).filter(Boolean);

  // 舊版在這裡會回報「辨識完成」但欄位全空。完全讀不到字就是失敗，要說出來。
  if (!fullText && areaTexts.length === 0) {
    throw new Error("這張圖沒有辨識出任何文字，請確認截圖完整或改用手動輸入。");
  }

  // 全頁讀到公里就用全頁的（Uber 走這條，零額外成本）；讀不到才啟動距離裁切區
  // 的單獨辨識（foodpanda）。worker 到這裡才 lazy 建，Uber 根本不會建它。
  let distanceTexts: string[] = [];
  if (!/公里/.test(fullText)) {
    distanceWorker ??= createDistanceWorker();
    const distance = await distanceWorker;
    const results: string[] = [];
    for (const distanceImage of distanceImages) {
      results.push((await distance.recognize(distanceImage)).data.text);
    }
    distanceTexts = results.map(normalizeOcrText).filter(Boolean);
  }

  return { fullText, areaTexts, distanceTexts };
}
