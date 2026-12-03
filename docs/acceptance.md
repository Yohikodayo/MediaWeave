# 驗證紀錄與發行檢查

## 本次已執行

最新結果：`.app` 封裝與本機 ad-hoc 簽章完成。新增 VideoToolbox 實際啟動探測；無法建立 session 時，選單明確切換為 FFmpeg 內建 MPEG-4 軟體預設。真實整合測試的影片→MP4／MOV／MKV、影片→MP3／M4A／WAV／FLAC、音訊→MP3／M4A／WAV／FLAC 共 11 種情境全部通過（Node test 顯示 12 tests，含父測試）。目前測試使用的是 MPEG-4 軟體備援，不能據此宣稱 H.264／VideoToolbox 已通過。包內引擎載入、7 種預設及 codesign --verify --deep --strict 檢查通過。DMG 仍因 hdiutil 的 Device not configured 無法在代理環境建立；GUI 與其他 Mac 安裝仍待驗收。

目前安裝後驗證：引擎已成功編譯，架構、最低 macOS、雜湊與動態依賴檢查通過。真實整合測試逐項執行，4 種音訊轉換及 4 種影片擷取音訊均通過；3 種 H.264 影片輸出因 VideoToolbox 無法建立編碼 session（-12908）失敗，尚未在一般桌面環境通過驗收。

Forge 已完成 Main／Preload／Renderer 正式建置，並以 Node.js 24.15.0 產生 `out/MediaWeave-darwin-arm64/MediaWeave.app`，完成本機 ad-hoc 簽章。此機 Node.js 24.16.0 在 ZIP 解壓時會提前結束且回傳成功，已固定 .nvmrc、engines 並加入打包版本檢查。Forge 使用 Electron 套件內的官方 checksum 清單重用既有 ZIP 快取，避免重新連線下載 checksum。

DMG maker 與直接 hdiutil create -srcfolder 均已嘗試，皆被目前執行環境以 `Device not configured` 中止。`.app` 已存在，DMG 尚未產生；不得將它描述為已完成 DMG 或全功能驗收。

pkg-config 修正：已從下載的 LAME 4.0 configure 確認，其對 pkg-config 有無條件的檢查，即使停用 decoder／frontend 仍會要求此工具。建置流程已新增固定版本、SHA-256 的 pkgconf 3.0.11，先以 Command Line Tools 建置至專案快取，再透過 PKG_CONFIG 明確交給 LAME／FFmpeg 使用。無須系統安裝 pkg-config。

Electron 安裝修正：官方 ZIP 的 SHA-256 與 electron/checksums.json 相符，但原 install.js 的解壓流程僅留下 LICENSES.chromium.html 且退出，沒有 path.txt。已改用 macOS 原生 ditto 解壓至暫存目錄，驗證版本與可執行檔後才替換 dist 並寫入 path.txt；失敗保留原安裝。已實際修復 Electron 39.8.10，`require('electron')` 與執行權限檢查成功，ELECTRON_RUN_AS_NODE 模式可執行並回報 v22.22.1。完整 typecheck、lint、26 項測試通過。GUI 啟動仍以 SIGABRT 結束，crash report 顯示在 macOS _RegisterApplication／NSApplication 初始化階段中止；未宣稱 GUI 驗證通過。官方開發用 App 的 codesign 完整性檢查也未通過，發行 App 仍依 Forge 的本機 ad-hoc 簽章流程處理。

最新修正：已移除 nonfree 的 FFmpeg／FFprobe npm 預編譯套件，改為 npm postinstall 自動從固定版本且有 SHA-256 的原始碼編譯 FFmpeg 7.1.6 與 LAME 4.0。H.264 改用 VideoToolbox，保留全部 7 種輸出預設。已更新 package-lock.json，完整 typecheck、lint、23 項測試及 Vue 正式建置通過。已實際嘗試引擎準備與 Forge package，兩者均進入新的來源下載流程，但目前代理環境無法解析 ffmpeg.org，尚未完成新引擎編譯、真實轉檔或 DMG。以下保留先前環境檢查結果。

- `npm test`：以 Node.js 24 原生 TypeScript 支援執行，20 項通過，包含提交後清理失敗及同時寫入設定的回歸測試。
- 另以本機既有 TypeScript 編譯器檢查核心服務、引擎模組與測試，無型別錯誤。這不等於完整 `npm run typecheck`。
- `git diff --check`：通過。
- `npm run engines:check`：如預期拒絕尚未準備引擎的狀態。
- `npm install --package-lock-only --ignore-scripts`：失敗，執行環境無法解析 registry.npmjs.org（ENOTFOUND）。未生成鎖定檔，也未安裝桌面應用依賴。
- `npm run typecheck`、`npm run lint`、`npm run package`、`npm run make`：已嘗試，因依賴尚未安裝而回報 command not found；未完成這些檢查與建置。
- 使用者授權後再次執行 `npm install --ignore-scripts`，改用可寫的暫存快取；仍回報 registry.npmjs.org 的 ENOTFOUND，未能安裝依賴。
- 新增 `npm run test:integration`，使用隨附真實引擎生成測試影音，逐一驗證所有可用預設與來源不變性。已嘗試執行，但因缺少隨附引擎而失敗，尚未通過。
- 改用固定版本的 arm64 FFmpeg／FFprobe npm 套件，新增 postinstall 自動準備流程；更新後執行完整 `npm install`，仍因 registry.npmjs.org 的 ENOTFOUND 失敗。
- 新增安裝腳本通過 `node --check`。`npm run engines:prepare` 因 npm 套件未能安裝而失敗；`npm run make` 因 electron-forge 未能安裝而失敗。20 項核心測試重新執行通過。

測試中的子程序為受控 fixture，驗證程序生命週期、訊號、失敗和提交行為，不代表已驗證 FFmpeg 編碼品質。

## 尚待執行

1. 可連線的 macOS arm64 環境執行 `npm install`，產生並提交 package-lock.json；之後統一使用 `npm ci`。
2. `npm install` 的 postinstall 自動準備 FFmpeg／FFprobe；必要時重跑 `npm run engines:prepare`，再執行 `npm run engines:check`。
3. `npm run typecheck`、`npm run lint`、`npm test`、`npm run test:integration`。
4. `npm run dev`：檢查原生選檔、拖入檔案、資訊呈現、各種預設、品質、輸出位置與 Finder 操作；驗證取消與關閉 App。
5. 以自行建立或允許使用的素材驗證影片轉影片、音訊轉音訊、影片擷取音訊，使用含空白、中文、括號與特殊字元的路徑。
6. 驗證損壞檔案、沒有音軌／影像、未知時長、唯讀輸出資料夾、磁碟空間不足、轉檔失敗、覆寫確認、轉檔期間產生同名檔案及輸出提交失敗。
7. `npm run package`、`npm run make`，檢查 .app Resources 的引擎與授權檔、執行權限及 Applications 捷徑。
8. 在另一台沒有 Node.js／FFmpeg 開發依賴的相容 Mac，從 DMG 拖曳安裝並測試所有基本轉檔流程。

## 目前 DMG 交付方式

- 依使用者目前要求，停用 Developer ID 簽章與 Apple 公證；不以公證票證或 Gatekeeper 自動放行作為建置前提。
- 保留本機 ad-hoc 簽章以供 Apple Silicon 執行，不使用憑證、開發者帳號或 Apple 服務。
- 使用者拖曳安裝後，首次開啟若被阻擋，依 Apple 支援流程於「隱私權與安全性」中確認「強制打開」。仍需實際測試下載後的安裝與啟動。
- 審核每個引擎元件有效授權、來源碼及建置資訊取得方式。雜湊、架構檢查與授權欄位存在性不等於法律審核。

本次尚未生成 DMG，不能視為已完成安裝驗收。
