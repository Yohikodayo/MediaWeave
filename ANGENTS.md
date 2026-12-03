# MediaWeave 開發規範

## 專案定位

MediaWeave 是 macOS 本機影片與音訊格式轉換軟體。名稱結合 Media 與 Weave，表示將不同媒體格式整合成可控制的轉換流程；此為工作名稱，尚未進行商標或名稱可用性調查。

提供圖形介面，以 FFmpeg 執行轉檔，最終交付可拖入 Applications 安裝的 DMG。所有媒體處理預設在本機完成，不上傳檔案。

本文件依需求命名為 ANGENTS.md。若要讓 Codex 等工具自動載入專案指令，請將本文件改名為 AGENTS.md；ANGENTS.md 不視為自動載入的標準檔名。

## 技術基準

| 項目 | 規範 |
| --- | --- |
| 平台 | macOS；第一階段支援 Apple Silicon arm64 |
| 編輯器 | VS Code；不使用 Xcode IDE，不要求安裝完整 Xcode |
| Apple 工具 | 允許且使用獨立 Command Line Tools，包括必要的簽章與公證工具 |
| 開發環境 | Node.js 受支援的 LTS 版本、npm、Git |
| 桌面框架 | Electron |
| 介面 | Vue 3、Vite、TypeScript |
| 轉檔引擎 | 獨立 FFmpeg、FFprobe 執行檔 |
| 打包 | Electron Forge、@electron-forge/maker-dmg |
| 資料儲存 | 本機設定檔；第一階段不引入資料庫 |

建立專案時選定相容的穩定版本，提交 package-lock.json，使用 npm ci 重現環境。不得混用其他套件管理器的鎖定檔。

## 實作邊界

- Renderer 只處理介面與互動，不得直接存取 Node.js、檔案系統或執行 FFmpeg。
- Preload 透過 contextBridge 提供範圍明確、具型別的 API，不暴露通用 IPC 或任意執行命令介面。
- Main 處理原生檔案對話框、輸入驗證、轉檔佇列、程序控制、設定儲存與事件通知。
- FFmpeg／FFprobe 由 Main 使用 child_process.spawn() 呼叫，參數使用陣列並保持 shell: false。
- 所有 IPC 輸入皆須在 Main 驗證；輸出設定只能由受控預設及驗證後的欄位生成，不接受任意命令字串。
- 啟用 contextIsolation、停用 nodeIntegration，保留 renderer sandbox；阻擋非預期導覽與新視窗，設定符合開發及正式環境的 CSP。
- 共用資料型別放入 src/shared；Vue 元件不得包含 FFmpeg 命令組裝或程序生命週期邏輯。
- 不加入 Flask、FastAPI、遠端後端或帳號系統。

## 第一階段功能

1. 選取或拖曳單一影片／音訊檔案。
2. 顯示檔名、時長、容器、編碼、解析度與音軌等可取得資訊。
3. 選擇相容的輸出預設、品質及輸出位置。
4. 開始轉檔，顯示進度及工作狀態，允許取消。
5. 完成後顯示輸出檔並提供在 Finder 中顯示的操作。
6. 產生 arm64 的 .app 與 .dmg，於另一台相容 Mac 驗證獨立執行。

候選輸出包括 MP4、MOV、MKV、MP3、AAC/M4A、WAV、FLAC。實際提供項目必須依隨附 FFmpeg 的編碼器能力及授權決策確定，不得假設任一容器能搭配任意編碼器。

批次轉換、多工作並行、剪輯、字幕編輯、雲端功能與自動更新不屬於第一階段。

## 檔案與轉檔規則

- 不修改或刪除來源檔案，拒絕來源與輸出指向同一檔案。
- 輸出已存在時要求明確覆寫確認；不得靜默覆寫。
- 先轉入輸出資料夾內的唯一暫存檔，成功後才提交為最終檔案；失敗或取消後只清理由本工作產生的暫存檔。
- 使用 -progress pipe:1 讀取機器可解析進度；stderr 另行收集為有大小上限的診斷紀錄。
- 以 ffprobe 時長估算進度；無法取得時長時顯示不確定進度，成功結束後才顯示完成。
- 取消時先要求子程序結束，逾時才強制終止；必須等待 close 後才釋放資源。
- 使用非同步程序，不阻塞 Main 或 Renderer；第一階段限制同時一個轉檔程序。

## 發行要求

- FFmpeg 與 FFprobe 必須隨 App 發行，不依賴使用者的 Homebrew、Node.js、Python 或 PATH。
- 原生執行檔放在 ASAR 外，保留執行權限，開發與打包環境分別解析路徑。
- 每個目標架構使用相符的 Electron 與 FFmpeg／FFprobe；Intel x64 為後續獨立建置目標。
- 檢查執行檔的最低 macOS 版本與動態函式庫相依性，避免引用開發機專屬路徑。
- 本機測試可產生未完成正式簽章／公證的 DMG，但不得將它描述為已完成正式發行。
- 公開發行須準備 Apple Developer Program、Developer ID Application 憑證，並完成巢狀執行檔簽章、App 簽章、公證、票證附加與 Gatekeeper 驗證。
- 金鑰、憑證及公證密碼放入 Keychain 或發行環境的 secrets，不得寫入程式碼、文件或版控。
- 記錄 FFmpeg 來源、版本、雜湊、建置參數、授權與所需來源碼取得方式；核對 LGPL／GPL 及其他依賴義務後再散布。

## 驗證與交付

實作時提供 npm run dev、npm run typecheck、npm run lint、npm test、npm run package、npm run make 等一致腳本；它們是待建立的介面，文件本身不代表腳本已存在。

針對命令參數生成、輸出相容性、IPC 驗證、狀態轉移與取消流程撰寫有意義的測試。驗證含空白、中文與特殊字元路徑、損壞媒體、輸出衝突、權限不足、取消與轉檔失敗。

發行前執行型別檢查、lint、必要測試與實際轉檔驗證，並在沒有安裝開發依賴的 Mac 上測試 DMG 安裝與啟動。回報已完成項目、實際執行的驗證及未解決限制，不宣稱未執行的測試已通過。

詳細模組、資料流程與打包設計見 architecture.md。
