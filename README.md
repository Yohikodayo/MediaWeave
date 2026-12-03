# MediaWeave

MediaWeave 是 macOS 本機影音轉檔軟體，提供影片格式轉換、音訊格式轉換與影片音軌擷取。所有媒體處理都在本機完成，不會上傳檔案。

## 系統需求

- Apple Silicon Mac（M 系列晶片），macOS 12 或以上。
- 儲存空間須足以容納 App、來源檔案及轉換後的檔案。
- 使用已打包的 App 不需要安裝 Node.js、npm、Homebrew、FFmpeg 或 Xcode，也不需要連線網路。
- 目前不提供 Intel Mac、Windows 或 Linux 版本。

## 安裝（一般使用者）

### 使用 DMG 安裝

1. 取得發佈者提供的 MediaWeave `.dmg` 檔案。
2. 按兩下開啟 DMG。
3. 將 **MediaWeave.app** 拖曳至 **Applications（應用程式）**。
4. 複製完成後，在 Finder 側邊欄退出 MediaWeave 磁碟映像檔。
5. 從「應用程式」開啟 MediaWeave。安裝後不需要保留或掛載 DMG。

### 直接安裝 App

若取得的是 `MediaWeave.app`，將它拖曳至「應用程式」資料夾，再按兩下開啟。若收到的是 ZIP，先解壓縮再移動 App。

從原始碼打包的 App 位於：

```text
out/MediaWeave-darwin-arm64/MediaWeave.app
```

### 首次開啟被 macOS 阻擋

目前版本沒有 Developer ID 簽章，也未提交 Apple 公證。若系統顯示無法驗證開發者或無法檢查惡意軟體：

1. 先嘗試從「應用程式」開啟 MediaWeave。
2. 開啟「系統設定 → 隱私權與安全性」。
3. 在 MediaWeave 的阻擋提示旁按下「強制打開」。
4. 依系統要求驗證身分，並確認開啟。

僅對已確認來源的 App 執行此操作，不需要關閉整台 Mac 的 Gatekeeper。受公司或學校管理的 Mac 可能不允許自行放行。詳見 [Apple 開啟未經驗證 App 的說明](https://support.apple.com/zh-tw/102445)。

## 使用方式

### 轉換影片或音訊

1. 開啟 MediaWeave，確認視窗底部顯示「引擎就緒」。
2. 按下「選擇檔案」，或將單一影音檔案拖入來源區域。
3. 確認檔名、時長、編碼、解析度與音軌資訊。
4. 在「輸出格式」選擇目標格式。選單只會顯示來源與引擎相容的格式。
5. 在「品質」選擇精簡、平衡或高品質。WAV／FLAC 不套用這個選項。
6. 按下「選擇位置」，設定輸出檔名與儲存資料夾。
7. 按下「開始轉檔」，等待工作狀態顯示「轉檔完成」。
8. 按下「在 Finder 中顯示」，查看輸出檔案。

更改來源或輸出格式後，需重新選擇輸出位置。每次只處理一個檔案；完成後可按「更換檔案」繼續轉換下一個。

### 從影片擷取音訊

1. 加入影片檔案。
2. 將輸出格式設為 MP3、M4A、WAV 或 FLAC。
3. 選擇品質與儲存位置，再按下「開始轉檔」。

此操作會將影片的第一條音軌轉為音訊檔案，不包含影像。沒有音軌的影片不會提供音訊輸出選項。

### 取消轉檔與覆寫檔案

- 轉檔中按下「取消轉檔」，等待狀態變為「已取消」後，再開始下一個工作。
- 來源檔案不會被修改或刪除。
- 選擇已存在的輸出檔名時，開始轉檔前需要確認覆寫；原檔在轉換成功後才被取代。
- 失敗或取消時只清理本次工作的暫存檔。如果輸出提交失敗，介面會顯示保留下來的暫存檔位置。

## 輸出格式與品質

| 輸出格式 | 內容與編碼 |
| --- | --- |
| MP4、MOV、MKV | 影片與第一條音軌；預設為 H.264／AAC |
| MP3 | 使用 LAME 編碼的壓縮音訊 |
| M4A | 使用 AAC 編碼的壓縮音訊 |
| WAV | PCM 16-bit 音訊 |
| FLAC | 無損壓縮音訊 |

啟動時會實際測試 macOS 的 VideoToolbox 編碼能力。若無法使用 H.264，影片選單會明確顯示 **「MPEG-4 / AAC（軟體編碼）」**。此時仍輸出 MP4／MOV／MKV，但影像編碼為 MPEG-4 Part 2，並非 H.264。

| 品質 | 影片目標位元率 | MP3／AAC 音訊位元率 |
| --- | --- | --- |
| 精簡 | 2 Mbps | 128 kbps |
| 平衡 | 5 Mbps | 192 kbps |
| 高品質 | 10 Mbps | 320 kbps |

目標位元率不等於最終檔案大小保證。提高輸出品質不會還原來源已損失的細節；轉成 WAV 或 FLAC 也不會讓原本有損壓縮的音訊恢復成原始錄音。

目前的處理規則：

- 影片保留第一條非封面影像與第一條音軌；不保留其他音軌或字幕。
- 影片以 yuv420p 輸出，奇數寬高會向下調整為偶數。
- MP3／AAC 輸出為雙聲道；WAV／FLAC 保留來源聲道數。
- 輸出移除中繼資料與章節。
- 不提供批次轉換、剪輯、字幕編輯或跨次啟動的工作續傳。

## 常見問題

| 情況 | 處理方式 |
| --- | --- |
| 「開始轉檔」無法按下 | 確認已加入來源、選好相容格式並按「選擇位置」；更換格式後需重選位置。 |
| 找不到要用的輸出格式 | 格式取決於來源串流與隨附引擎；例如純音訊不能轉為影片，無音軌的影片不能擷取音訊。 |
| 顯示「引擎尚未就緒」 | 關閉 App 後，重新安裝完整的 MediaWeave.app；不要單獨搬動或刪除 App 內的檔案。 |
| 轉檔失敗 | 確認來源能正常播放、輸出資料夾可寫、磁碟空間足夠，並閱讀介面顯示的錯誤原因。 |
| 沒有進度百分比 | 來源可能無法取得時長；等待工作狀態變為完成或失敗，也可取消工作。 |
| 顯示輸出衝突 | 重新選擇檔名；若確認覆寫後目標檔案又被變更，也需要重新選擇位置。 |

App 設定與本機診斷紀錄存放於 `~/Library/Application Support/MediaWeave/`。日誌最多保留 5 份、每份約 64 KiB，已知輸入／輸出路徑會遮蔽。

## 從原始碼開發與打包

以下僅供開發者使用，安裝已打包的 App 不需要執行。

### 開發環境

- Apple Silicon Mac，macOS 12 或以上。
- Node.js 24.15.x LTS、npm、Git；專案以 `.nvmrc` 指定版本。
- 獨立 Apple Command Line Tools，可用 `xcode-select --install` 安裝。
- 不需要完整 Xcode 或 Homebrew。

### 安裝依賴與啟動

在專案根目錄執行；以下 Node.js 版本切換指令使用 nvm：

```sh
nvm install
nvm use
npm ci
npm run dev
```

`npm ci` 依照 package-lock.json 安裝依賴，並執行 postinstall。安裝流程會準備 Electron，依序編譯 pkgconf 3.0.11、LAME 4.0、FFmpeg 7.1.6。首次需要網路並可能耗時數分鐘；再次啟動或打包會重用通過檢查的引擎。

若要更新 npm 依賴與鎖定檔，使用 `npm install`。不要刪除鎖定檔或混用其他套件管理器。

已在此機重現 Node.js 24.16.0 於 Forge 解壓 Electron 時提前結束、沒有產物卻回傳成功；24.15.0 可完成 App 封裝。因此 `package`／`make` 會檢查 Node.js 版本。

### 準備引擎

正常安裝會自動處理。若曾使用 `--ignore-scripts`，執行：

```sh
node scripts/postinstall.mjs
npm run engines:check
```

單獨重建引擎可執行 `npm run engines:prepare`。若 Electron 解壓不完整，可執行 `node scripts/install-electron.mjs`，不需要刪除整個 node_modules。

引擎原始碼網址、版本與 SHA-256 固定於 `scripts/engine-plan.mjs`。建置停用 GPL、nonfree 與外部函式庫自動偵測；pkgconf 僅安裝在專案快取，套件搜尋範圍限制為專案建置目錄。FFmpeg／LAME 原始碼壓縮檔、授權、編譯腳本與紀錄會隨 App 提供。

建置快取位於 `.cache/engine-build/`。專案建置路徑須使用英數字、底線或連字號，不含空白或其他特殊字元；使用者的媒體檔案路徑不受此限制。

### 檢查與打包

```sh
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run package
npm run make
```

| 指令 | 用途與產物 |
| --- | --- |
| `npm run dev` | 啟動開發版桌面程式 |
| `npm test` | 核心單元與受控子程序測試，不需要第三方 npm 依賴 |
| `npm run test:integration` | 使用真實引擎產生測試影音，檢查影片轉檔、音訊轉檔及音軌擷取 |
| `npm run package` | 產生 `out/MediaWeave-darwin-arm64/MediaWeave.app` |
| `npm run make` | 封裝 App 並產生 DMG，位於 `out/make/` 下 |

DMG 不使用 Developer ID，也不提交 Apple 公證。打包後僅進行不需要憑證的本機 ad-hoc 簽章。引擎放在 ASAR 外，使用者不需要另行安裝 FFmpeg／FFprobe。

若受限執行環境中的 `hdiutil` 回報 `Device not configured`，在本機 macOS 終端機執行 `nvm use` 後重跑 `npm run make`。這與 Apple 公證或轉檔引擎授權檢查無關。

## 專案文件

- [開發規範](ANGENTS.md)
- [系統架構](docs/architecture.md)
- [驗證紀錄](docs/acceptance.md)
