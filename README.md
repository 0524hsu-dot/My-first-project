# VisitFlow 個人版參訪企畫助理（正式版）

在工作首頁「新增接洽」一次輸入：學校、科系、人數、聯繫老師、預計參訪的企業與聯繫狀態。
學校與企業會自動存進資料庫，不需要先建檔。參訪日可管理行程（內容、負責人、備註）、午餐、
帶隊老師、集合地點、遊覽車狀態與當天出席長官，並可下載成 Word（企業、學校資料另可下載 CSV）。

技術：React + TypeScript（Vite）／Supabase（Postgres、Auth、RLS）／Netlify（或任何靜態主機）。

## 一、建立資料庫（約 10 分鐘）
1. 到 https://supabase.com 建立專案（免費方案即可）。
2. 左側 **SQL Editor** → New query，貼上 `supabase/setup_all.sql` 全文 → Run（會一次建立全部資料表、權限與函式，並載入 22 所學校種子名單；不想要種子名單，刪掉檔案最後一段）。
3. **Authentication → Users → Add user** 建立您自己的帳號（Email＋密碼，勾選 Auto Confirm）。**第一位建立的使用者自動成為管理員**。
4. **Authentication → Providers → Email** 關閉「Allow new users to sign up」，避免陌生人註冊。
5. **Project Settings → API** 複製 `Project URL` 與 `anon public key`。
   `service_role` 金鑰是萬能鑰匙，**不要**放進前端、也不要貼給任何人。

## 二、本機執行
```bash
cp .env.example .env.local     # 填入上一步的 URL 與 anon key
npm install
npm run dev                    # 開啟 http://localhost:5173
```
登入後先到「專案設定」建立專案（例如「嘉義116年度」），再回「工作首頁」開始新增接洽。

## 三、上線（Netlify）
1. 把這個資料夾放到 GitHub，Netlify → Add new site → Import from Git。
2. Build command：`npm run build`，Publish directory：`dist`（`netlify.toml` 已設定）。
3. Site settings → Environment variables 新增 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_ANON_KEY`，重新部署。
4. Supabase → Authentication → URL Configuration，把您的網站網址加入 Site URL。

## 四、功能對照
| 功能 | 位置 |
|---|---|
| 新增接洽（學校、科系、人數、聯繫老師、多家企業、狀態） | 工作首頁 → ＋ 新增接洽 |
| 記錄聯繫、設定下次追蹤、結案、排入參訪日 | 工作首頁 → 接洽卡片 |
| 接洽中／執行中（同一份資料，參訪日不重複計數） | 工作首頁 |
| 行程項目（內容、負責人、備註）、午餐、出席長官、遊覽車、帶隊老師、集合地點 | 參訪行程 |
| 正式確認（資料不齊會告訴您缺什麼）、改期、取消（需原因）、結案 | 參訪行程 |
| 科系新增、停招／改名（舊紀錄保留）、聯繫老師 | 學校與科系 |
| 企業窗口、簡介（需附出處）、接洽歷史 | 企業資料庫 |
| 下載 Word：單場規劃表、接洽清單、企業、學校；下載 CSV：企業、學校 | 各頁面按鈕 |

## 五、設計重點
- **不重複建立**：學校、科系、老師、企業、窗口以名稱比對，已存在就沿用（資料庫函式 `save_engagement` 一次完成，失敗會整筆復原）。
- **不合作只結案該筆**：同一場有多家企業時，單一企業不合作不影響其他企業。
- **正式確認有守門**：不能直接改成「正式確認」，必須通過 `confirm_visit_day()` 檢查。
- **歷史不被改壞**：科系停招或改名會標日期；學校、企業、專案只封存不刪除；定稿文件版本不可改。
- **Word 不外洩內部資料**：內部備註不會輸出；沒填的欄位一律顯示「未定」，不會亂填。
- 老師保險由學校統一準備，系統不追蹤；遊覽車只記「是否已向車行訂車」。

## 六、測試
```bash
npm test                       # 前端邏輯與 Word 輸出（10 項）
npm run typecheck && npm run build
bash tests/run_tests.sh        # 資料庫（需本機 Postgres）：RLS、函式、狀態守門，最後出現 ALL TESTS PASSED
```

## 七、已知限制（請先看）
- 前端與資料庫分別測試通過，但**尚未在真實的 Supabase 專案與瀏覽器上完整操作過**。第一次上線請先用示範資料走一遍：
  新增接洽 → 排入參訪日 → 填日期與確認 → 下載 Word，有問題回報即可。
- 目前是單人使用設計。若要多人協作，需在資料庫為成員加入專案（`project_memberships`）。
- 職缺資料表（`job_postings`）已建立，但畫面尚未提供；您目前的流程不需要。
- 備份：Supabase 免費方案不含自動備份，請定期用各頁的 CSV／Word 下載，或在 Supabase 後台匯出。
- 學校名單來自公開資料整理，`verified_at` 空白代表尚未逐校查證；科系需自行新增。
