# MediaWeave 系統架構

## 目標與範圍

MediaWeave 是離線優先的 macOS 影片／音訊轉檔桌面軟體，以 Electron、Vue 3、TypeScript 與 FFmpeg 建置，透過 Electron Forge 發行 DMG。

本文件為系統設計與實作對照。核心原始碼與腳本已建立；實際執行驗證狀態見 acceptance.md，不代表發行流程已完成。開發行為遵循專案根目錄 ANGENTS.md；若啟用工具自動載入，將該檔改名為 AGENTS.md。

第一階段交付 Apple Silicon arm64 單檔轉換。使用者不必安裝 Node.js 或 FFmpeg，媒體不離開本機。不使用 Xcode IDE 或完整 Xcode；使用獨立 Apple Command Line Tools。

## 開發環境

| 工具 | 職責 |
| --- | --- |
| macOS／Apple Silicon Mac | 本機開發、打包、簽章、公證與安裝測試 |
| VS Code | 程式編輯與除錯 |
| Command Line Tools | Git、必要編譯工具、macOS SDK 與公證工具 |
| Node.js LTS＋npm | 開發程序、依賴管理與建置腳本 |
| Electron | 桌面程序、視窗、原生檔案操作與 IPC |
| Vue 3＋Vite＋TypeScript | 介面與前端建置 |
| FFmpeg＋FFprobe | 轉檔與媒體資訊探測 |
| Electron Forge＋DMG maker | .app 封裝與 .dmg 建立 |

Command Line Tools 透過下列指令安裝，依系統提示完成：

```sh
xcode-select --install
```

環境確認：

```sh
node --version
npm --version
git --version
xcode-select --print-path
xcrun --find notarytool
```

FFmpeg 可在開發時透過 Homebrew 或經驗證的預編譯版本取得；正式交付使用已核對架構、依賴與授權的專案隨附版本。

## 程序與模組

| 模組 | 責任 | 禁止事項 |
| --- | --- | --- |
| Renderer | 檔案列表、格式／品質表單、進度與錯誤呈現 | 直接執行命令、存取 Node.js |
| Preload | contextBridge API、事件訂閱與取消訂閱 | 暴露任意 channel 或通用執行能力 |
| Main／IPC handlers | 驗證請求、開啟對話框、協調工作 | 信任 renderer 傳來的路徑或參數 |
| Media probe | 執行 ffprobe，解析結構化媒體資訊 | 將探測失敗當作合法媒體 |
| Preset service | 管理容器、編碼器與品質對應 | 直接將副檔名視為編碼設定 |
| Job manager | 單工佇列、狀態、取消與事件 | 讓工作狀態由多處任意修改 |
| Conversion runner | spawn FFmpeg、解析進度、收集診斷 | shell 命令拼接、無限制累積日誌 |
| Output service | 路徑檢查、暫存輸出、提交與清理 | 覆寫來源或刪除非本工作檔案 |
| Settings service | 儲存預設輸出位置與上次使用設定 | 儲存憑證或媒體內容 |

資料流：使用者選檔 → Main 探測媒體 → Renderer 顯示資訊與預設 → Main 驗證轉換請求 → Runner 轉檔 → Job manager 回報進度 → Output service 提交結果。

## 建議目錄

目前原始碼路徑如下；Intel 資源與自訂視覺發行資產仍為後續規劃：

| 路徑 | 內容 |
| --- | --- |
| src/main/index.ts | App 與視窗生命週期 |
| src/main/ipc/ | IPC handler 與輸入驗證 |
| src/main/media/ | FFprobe、FFmpeg、能力檢查、參數生成 |
| src/main/jobs/ | 工作狀態、取消、佇列與進度 |
| src/main/services/ | 輸出檔案、設定與有界日誌 |
| src/preload/index.ts | contextBridge API |
| src/renderer/ | Vue App、頁面、元件與狀態 |
| src/shared/ | 媒體、預設、工作及 IPC 型別 |
| resources/bin/darwin-arm64/ | arm64 FFmpeg 與 FFprobe |
| resources/bin/darwin-x64/ | 後續 Intel 版本的執行檔 |
| resources/licenses/ | 第三方授權、版本與來源說明 |
| build/ | 後續自訂 App icon、DMG 圖片與發行資產 |
| tests/ | 單元與必要整合測試 |
| forge.config.ts | Vite、封裝、簽章與 DMG 設定 |

## IPC 與資料契約

僅允許固定 API，例如 selectInput、selectOutput、probeMedia、startConversion、cancelConversion、revealOutput、onJobUpdate。事件訂閱回傳取消函式，元件卸載時解除訂閱。

Main 保存已選檔案的參照，Renderer 使用 inputId／outputTargetId 識別；拖曳路徑透過受限 preload API 取得後交 Main 驗證。Main 驗證來源存在、為可讀一般檔案，輸出資料夾可寫，且來源與輸出不是同一檔案；必要時解析真實路徑與檔案身分以處理符號連結。

| 資料 | 主要欄位 |
| --- | --- |
| MediaInfo | id、名稱、容器、可選時長、影音串流與編碼資訊 |
| ConversionRequest | inputId、outputTargetId、presetId、經驗證的品質設定 |
| ConversionJob | jobId、狀態、可選進度、輸出參照、結構化錯誤 |
| ConversionPreset | id、容器、副檔名、音／影編碼器、相容條件與參數規則 |

工作狀態為 queued → running → succeeded／failed；取消流程為 running → cancelling → cancelled。尚未執行的工作可由 queued 直接取消。所有終止狀態只能提交一次。

錯誤分類至少包含 INVALID_INPUT、UNSUPPORTED_PRESET、OUTPUT_CONFLICT、PERMISSION_DENIED、ENGINE_UNAVAILABLE、CONVERSION_FAILED、OUTPUT_COMMIT_FAILED。介面顯示可理解的原因，診斷資訊另存本機並限制大小。

## 媒體處理

- FFprobe 以 JSON 輸出探測結果，設定探測逾時並處理非零結束碼與不完整資料。
- 啟動時檢查隨附引擎是否可執行、版本是否符合預期；編碼器能力由建置清單或實際探測確認。
- 輸出預設明確區分容器與編碼器。影音轉換、純音訊轉換及從影片擷取音訊須有不同映射規則。
- MP4、MOV、MKV、MP3、AAC/M4A、WAV、FLAC 是候選範圍；依引擎能力與授權決策啟用，不保證全部提供。
- 以參數陣列呼叫 spawn，停用 shell；不要求使用者輸入 FFmpeg 命令。
- 使用 -progress pipe:1、-nostats、-nostdin；stdout 解析進度，stderr 收集診斷。
- 暫存檔保留可識別的副檔名或明確指定 muxer；每個工作獨立命名。
- 依輸出時間與來源時長估算進度，限制在完成前不顯示 100%；直播或未知時長採不確定進度。
- 為移除 nonfree 預編譯引擎，第一階段改用原始碼編譯的 LGPL FFmpeg，H.264 預設指定 h264_videotoolbox；品質使用 2／5／10 Mbps 的目標位元率，不使用 libx264 的 CRF／preset 參數。音訊使用原生 AAC／PCM／FLAC 與靜態 LAME。
- 啟動時實際測試 VideoToolbox 編碼工作階段。若不可用且引擎有 mpeg4 編碼器，將影片預設改為明確標示的 MPEG-4 Part 2 軟體模式；產生的參數不包含 VideoToolbox 專用選項。預設顯示名稱與實際使用的編碼器一致。
- 取消時發送終止訊號，寬限時間後仍未結束才強制終止；收到 close 後清理暫存檔。
- 成功需要 FFmpeg 正常結束且輸出通過基本存在性與探測檢查，再提交至最終位置。輸出提交失敗時回報明確錯誤並保留可恢復結果。
- 提交前再次檢查輸出衝突；未確認覆寫時採避免覆寫的提交機制，防止轉檔期間新出現的檔案被取代。

## 本機設定與隱私

設定放在 Electron app.getPath('userData')，以帶 schema version 的 JSON 儲存輸出位置與預設。第一階段不保存跨次啟動的工作佇列，不引入資料庫。

不預設加入遙測、雲端上傳或遠端頁面。診斷紀錄限制大小與保留份數；交付診斷時遮蔽使用者路徑等個人資訊。

## 打包與發行

1. 以 npm ci 安裝鎖定依賴，執行型別、lint 與必要測試。
2. Vite 建置 Main、Preload 與 Renderer；Forge 封裝 .app。
3. 使用 Forge Packager 的 extraResource 等設定，將對應架構引擎與授權複製至 App Resources；可執行檔不得放入 ASAR。
4. 開發時從專案資源目錄解析引擎路徑，正式版從 process.resourcesPath 解析。檢查執行權限、架構、最低 macOS 版本及動態依賴。
5. 本機測試由 DMG maker 產生映像檔；提供 Applications 捷徑，讓使用者拖曳安裝。
6. 依目前交付需求，停用 Developer ID 簽章與 Apple 公證；postPackage 使用本機 ad-hoc 簽章，不需要憑證或開發者帳號。
7. 第一次開啟下載的 App 若被 Gatekeeper 阻擋，使用者依 Apple 支援流程在「隱私權與安全性」中確認「強制打開」。不自動停用系統防護。
8. 從實際下載的 DMG 於另一台相容 Mac 測試拖曳安裝、首次開啟與轉檔。

引擎由 `npm install` 的 postinstall 自動編譯。FFmpeg 7.1.6／LAME 4.0 原始碼下載網址與 SHA-256 固定於 `scripts/engine-plan.mjs`；使用獨立 Command Line Tools，停用 GPL、nonfree 與外部依賴自動偵測。建置快取於 `.cache/engine-build`，並保留來源壓縮檔、版本、編譯腳本、建置參數、雜湊與授權文字至 App Resources。`prePackage` 重用或建立資源後檢查架構、最低系統與動態依賴；這些是本機相容性檢查，不是 Apple 公證。

建立 DMG 不等於完成正式簽章與公證。使用 notarytool 可在僅安裝 Command Line Tools 的環境公證。發行憑證與認證資訊從 Keychain／secrets 取得，不提交版控。

arm64 為第一版目標；後續 x64 發行必須連同 FFmpeg／FFprobe 一起建置與測試。最低 macOS 版本需取 Electron、引擎及其他依賴的共同支援範圍，選定版本後寫入建置設定。

## 授權與驗收

FFmpeg 的有效授權取決於建置組態與啟用元件。維護版本、下載來源、校驗值、建置參數、授權文字與所需來源碼取得方式。將 FFmpeg 作為子程序呼叫仍需履行散布義務；不能僅憑呼叫方式推定整個產品的授權結論。

驗收涵蓋：影片轉影片、音訊轉音訊、影片擷取音訊、特殊字元路徑、損壞輸入、輸出衝突、無寫入權限、取消、轉檔失敗、App 關閉時的程序清理、無開發環境的安裝與執行。測試媒體須使用自行建立或允許使用的素材。

## 官方參考

- [Electron 開發前置需求](https://www.electronjs.org/docs/latest/tutorial/tutorial-prerequisites)
- [Electron 程序模型](https://www.electronjs.org/docs/latest/tutorial/process-model)
- [Electron 安全性](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron Forge DMG maker](https://www.electronforge.io/config/makers/dmg)
- [Apple Command Line Tools](https://developer.apple.com/documentation/xcode/installing-the-command-line-tools/)
- [Apple notarytool 與獨立命令列工具](https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool)
- [FFmpeg 文件](https://ffmpeg.org/ffmpeg.html)
- [FFmpeg 授權說明](https://ffmpeg.org/legal.html)
