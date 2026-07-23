/**
 * OCR 前的影像處理。
 *
 * 兩條路線：
 *   1. 全頁降尺寸 + 二值化 —— 用來讀「總計 N 分鐘（N 公里）」那一行
 *   2. 金額區裁切放大    —— 用來讀報酬數字，它字體大但常是反白或彩色底
 */

/** 全頁 OCR 前先縮到這個寬度，兼顧辨識率與速度。 */
const FULL_PAGE_MAX_WIDTH = 1200;

/**
 * 金額區在截圖中的相對位置。
 *
 * ⚠️ 這是本專案最脆弱的地方，比例是量出來的，換 App 版面就要重量。
 *
 * 白卡片是浮動的：卡片內容越多（店家數、地址行數）就越往上長。實測 9 張
 * 真實截圖，金額的垂直位置落在 0.46（三家店）到 0.65（單一店家）之間，
 * 所以這裡鋪五條互相重疊的帶狀區覆蓋 0.42–0.71。
 *
 * 多切幾條不只是保險 —— parse.ts 會對所有結果做多數決，重疊帶讓正確答案
 * 重複出現、偶發誤判被蓋過去。
 */
const FARE_AREAS = [0.42, 0.47, 0.52, 0.57, 0.62].map((top) => ({
  top,
  left: 0.045,
  width: 0.34,
  height: 0.09,
}));

/** 裁切後放大的倍率，讓小字有足夠像素給 OCR。 */
const FARE_AREA_UPSCALE = 4;

/**
 * foodpanda 的距離「(N.N 公里)」是淺灰小字，全頁 OCR 讀不到（實測三張全滅）。
 * 這裡把距離那一行單獨裁出來、放大 6 倍，交給中英文 worker 單獨辨識。
 *
 * 位置比 Uber 的金額卡穩定：地圖固定佔上半、金額與距離在其下方，會變動的
 * 地址清單在更下面往下長，所以距離落在 0.55–0.59、水平置中。用幾條重疊帶
 * 吸收小幅浮動。距離與金額擠同一行的少數版面仍會落空，那種只能手動補。
 */
const DISTANCE_AREAS = [0.55, 0.565, 0.58].map((top) => ({
  top,
  left: 0.28,
  width: 0.44,
  height: 0.03,
}));

const DISTANCE_UPSCALE = 6;

export interface LoadedImage {
  image: HTMLImageElement;
  /** 呼叫端用完必須執行，否則 blob URL 會累積在記憶體裡。 */
  release: () => void;
}

/** 讀檔成 HTMLImageElement。回傳的 release() 一定要呼叫。 */
export async function loadImage(file: File): Promise<LoadedImage> {
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();

  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("圖片無法解碼"));
      image.src = objectUrl;
    });
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }

  return { image, release: () => URL.revokeObjectURL(objectUrl) };
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("瀏覽器不支援 canvas 2d context");

  return { canvas, context };
}

/**
 * 三段式二值化：夠亮的變白、夠暗的變黑、中間灰階壓成淺灰。
 * 保留中間灰階（而非硬切兩色）可以讓抗鋸齒邊緣不被吃掉。
 */
function threshold(
  canvas: HTMLCanvasElement,
  darkCutoff: number,
  lightCutoff: number,
) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  for (let index = 0; index < pixels.length; index += 4) {
    const average = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
    const adjusted = average > lightCutoff ? 255 : average < darkCutoff ? 0 : 220;
    pixels[index] = adjusted;
    pixels[index + 1] = adjusted;
    pixels[index + 2] = adjusted;
  }

  context.putImageData(imageData, 0, 0);
}

/**
 * 灰階 + 對比拉伸。把這一小塊的最暗與最亮拉到 0–255，讓淺灰小字在放大後
 * 和白底拉開對比 —— 距離那一行的灰度不高，直接二值化容易整片洗白，改用
 * 拉伸保住筆畫。
 */
function grayscaleStretch(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  let min = 255;
  let max = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    const luma = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
    if (luma < min) min = luma;
    if (luma > max) max = luma;
  }

  const range = Math.max(1, max - min);
  for (let index = 0; index < pixels.length; index += 4) {
    const luma = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
    const stretched = ((luma - min) / range) * 255;
    pixels[index] = stretched;
    pixels[index + 1] = stretched;
    pixels[index + 2] = stretched;
  }

  context.putImageData(imageData, 0, 0);
}

function invert(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = 255 - pixels[index];
    pixels[index + 1] = 255 - pixels[index + 1];
    pixels[index + 2] = 255 - pixels[index + 2];
  }

  context.putImageData(imageData, 0, 0);
}

function clone(source: HTMLCanvasElement) {
  const { canvas, context } = createCanvas(source.width, source.height);
  context.drawImage(source, 0, 0);
  return canvas;
}

/** 全頁降尺寸 + 二值化，供中英文混合辨識使用。 */
export function renderFullPage(image: HTMLImageElement): string {
  const scale = Math.min(1, FULL_PAGE_MAX_WIDTH / image.width);
  const { canvas, context } = createCanvas(
    Math.round(image.width * scale),
    Math.round(image.height * scale),
  );

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  threshold(canvas, 70, 150);

  return canvas.toDataURL("image/png");
}

/**
 * 裁出金額區，每一區產生三種版本：原圖、二值化、反白後二值化。
 * 淺色版面靠二值化、深色版面靠反白，不用事先判斷主題。
 */
export function renderFareAreas(image: HTMLImageElement): string[] {
  return FARE_AREAS.flatMap((area) => {
    const sourceX = Math.round(image.width * area.left);
    const sourceY = Math.round(image.height * area.top);
    const sourceWidth = Math.round(image.width * area.width);
    const sourceHeight = Math.round(image.height * area.height);

    const { canvas, context } = createCanvas(
      sourceWidth * FARE_AREA_UPSCALE,
      sourceHeight * FARE_AREA_UPSCALE,
    );

    // 先鋪白底，避免來源有透明像素時變成黑塊。
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      0,
      0,
      canvas.width,
      canvas.height,
    );

    const thresholded = clone(canvas);
    threshold(thresholded, 135, 170);

    const inverted = clone(canvas);
    invert(inverted);
    threshold(inverted, 85, 160);

    return [
      canvas.toDataURL("image/png"),
      thresholded.toDataURL("image/png"),
      inverted.toDataURL("image/png"),
    ];
  });
}

/**
 * 裁出距離那一行、放大、灰階拉伸。給中英文 worker 讀「(N.N 公里)」，
 * 只有全頁 OCR 讀不到公里時才會用到（見 ocr.ts）。
 */
export function renderDistanceAreas(image: HTMLImageElement): string[] {
  return DISTANCE_AREAS.map((area) => {
    const sourceX = Math.round(image.width * area.left);
    const sourceY = Math.round(image.height * area.top);
    const sourceWidth = Math.round(image.width * area.width);
    const sourceHeight = Math.round(image.height * area.height);

    const { canvas, context } = createCanvas(
      sourceWidth * DISTANCE_UPSCALE,
      sourceHeight * DISTANCE_UPSCALE,
    );

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      0,
      0,
      canvas.width,
      canvas.height,
    );

    grayscaleStretch(canvas);

    return canvas.toDataURL("image/png");
  });
}
