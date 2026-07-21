/**
 * 把 tesseract.js 的 worker、WASM core 和語言資料從 node_modules 複製到 public/。
 *
 * 預設的 tesseract.js 會在執行期去 jsDelivr 抓這些檔案，代表：離線就掛掉、
 * 版本沒鎖定、而且多一個第三方 CDN 的供應鏈風險。外送員在停車場、地下室
 * 常常沒訊號，所以這裡全部自持。
 *
 * 產物是 gitignore 的 —— npm install 後跑一次即可重建，repo 不用背 ~15MB。
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const OUT = new URL("../public/tesseract/", import.meta.url);

/** 語言資料有 4.0.0 與 4.0.0_best_int 兩版；後者小很多，也是 tesseract.js 的預設。 */
const LANG_VARIANT = "4.0.0_best_int";
const LANGUAGES = ["eng", "chi_tra"];

function packageDir(specifier) {
  return dirname(require.resolve(`${specifier}/package.json`));
}

await rm(OUT, { recursive: true, force: true });
await mkdir(new URL("lang/", OUT), { recursive: true });

// 1. worker script
await cp(
  join(packageDir("tesseract.js"), "dist", "worker.min.js"),
  new URL("worker.min.js", OUT),
);

// 2. WASM core
//
// tesseract.js 依「是否支援 SIMD」和「是否只用 LSTM」在四個檔名之間二選一。
// ocr.ts 固定用 oem=1（LSTM only），所以只可能載入這兩個變體 —— 另外十個
// （legacy 與 asm.js）永遠不會被請求，複製過去只是白佔 20MB。
// ⚠️ 若 ocr.ts 改用其他 oem，這份清單要一起補。
const CORE_FILES = [
  "tesseract-core-simd-lstm.wasm.js",
  "tesseract-core-simd-lstm.wasm",
  "tesseract-core-lstm.wasm.js",
  "tesseract-core-lstm.wasm",
];

await mkdir(new URL("core/", OUT), { recursive: true });
for (const file of CORE_FILES) {
  await cp(
    join(packageDir("tesseract.js-core"), file),
    new URL(`core/${file}`, OUT),
  );
}

// 3. 語言資料
for (const language of LANGUAGES) {
  await cp(
    join(
      packageDir(`@tesseract.js-data/${language}`),
      LANG_VARIANT,
      `${language}.traineddata.gz`,
    ),
    new URL(`lang/${language}.traineddata.gz`, OUT),
  );
}

console.log(`vendored tesseract assets → public/tesseract/ (${LANGUAGES.join(", ")})`);
