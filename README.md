# UTM 備考頻道

本機備考網站，對象是澳門旅遊大學「第一職階二等技術輔導員（行政技術輔助範疇）」對外開考 **006/UTM-ADJ/2026**。
內容是速查地圖、公文寫作（14.16）三篇、數字卡、路徑表、詞庫，加上法例原文庫和三種訓練：定位訓練、公文格式挖空、練習作文。所有條號已逐條對照《澳門特別行政區公報》原文核實（核實日見 `content/meta.json` 的 `verified_on`）。公文寫作三篇的格式另對照過三封真實公函，出處見 `sources/writing/`。

特點：後端只用 Python 標準庫、預設只監聽 `127.0.0.1`（要用手機看時加 `--lan`，見下）；另外有放在 GitHub Pages 的靜態版，任何裝置都能開（見「網站版」）。個人進度只存在瀏覽器的 localStorage。對外的請求只有兩種，都由你主動觸發：AI 批改（要自己設定 `config/ai.json`）和產生列印版（用本機的 Chrome、pandoc、LibreOffice）。

## 啟動

```sh
./start.sh                        # http://127.0.0.1:8799 ，並自動開瀏覽器
./start.sh --no-open              # 不開瀏覽器（背景跑用）
./start.sh --lan                  # 另外讓同一個 Wi-Fi 的手機、平板開；終端機會印出手機用的網址
UTM_STUDY_PORT=8800 ./start.sh    # 換端口
```

- 停止：前景按 `Ctrl+C`；背景跑的話 `lsof -ti :8799 | xargs kill`。
- 健康檢查：`curl -s http://127.0.0.1:8799/api/health`
- 沒有安裝開機常駐；需要時再加 launchd。

### 在手機上看（同一個 Wi-Fi）

電腦要開著、不能睡眠，手機和電腦要連同一個 Wi-Fi。在專案資料夾執行 `./start.sh --lan`，終端機會印出 `手機／平板：http://<電腦的 IP>:8799/`，用手機瀏覽器打開即可。不想讓電腦睡著可以改跑 `caffeinate -i ./start.sh --lan`。

- **沒有密碼**：同一個網絡的裝置都開得到。在家裡用可以；公共 Wi-Fi 不要開。
- **手機只能閱讀和練習**：產生列印版和 AI 批改只限在電腦的瀏覽器操作，伺服器會擋下來自其他裝置的這兩種請求。
- **進度不互通**：打勾、筆記、題卡狀態各自存在那個瀏覽器。
- 電腦關機就看不到。要隨時隨地都能看，用下面的 GitHub Pages 網站版。

預設（不加 `--lan`）只讓本機連線，用區域網路的位址連不上。

## 網站版（GitHub Pages）

網址：**https://smithfung.github.io/utm-exam-channel/** 。手機、電腦或其他裝置用瀏覽器打開即可，不需要這部電腦開着。倉庫是 `smithfung/utm-exam-channel`（公開）。

- **怎樣更新**：把改動推送到 `main` 之後，GitHub Actions 會自動執行 `python3 -I tools/build_static.py public` 並部署，約一兩分鐘後生效（倉庫的 Actions 分頁可以看到進度和錯誤）。
- **內容一樣**：速查地圖、公文寫作、法例原文、數字卡、路徑表、定位訓練、挖空測驗和練習作文的離線格式檢查都有。全庫搜尋和格式檢查原本在伺服器做，靜態版改在瀏覽器裡做（`static/offline.js`），結果跟本機版相同：`python3 -I tools/verify_offline.py` 逐項核對過；改了其中一邊的規則之後要再跑一次。
- **沒有的**：產生列印版（`exports/`）和 AI 批改。這兩項要用本機版。
- **進度不互通**：打勾、筆記、題卡狀態存在各自瀏覽器的 localStorage，跟本機版的 `--lan` 模式一樣。
- **沒有密碼**：知道網址的人都看得到。倉庫裡只有法例文本和備考資料；`config/ai.json`、`exports/` 和 `sources/` 的下載檔都不提交（見 `.gitignore`）。
- **快取**：GitHub 的 CDN 快取約 10 分鐘。剛推送完看到舊內容的話，等一下再重新整理。

## 分頁

| 分頁 | 網址 | 內容 |
|---|---|---|
| 總覽 | `#home` | 考試日期倒數、今天的任務、進度、開卷規則、考試範圍、資料來源 |
| 課程 | `#docs`、`#doc/<id>` | 速查地圖 9 篇、公文寫作 3 篇（Markdown），詞語有浮動白話解釋；可標記已讀、寫筆記。從路徑表點進來會高亮當日的條號範圍（見下）。公文骨架和範文用 `doc` 圍欄區塊：靠右、置中的部件按位置排（`static/app.js` 的 `layoutDoc`），原文的全形空格只是示意 |
| 法例 | `#laws`、`#law/<id>` | 14 部法例的公報繁體文本：閱讀、關鍵詞搜尋、跳到第 X 條；帶著當日範圍進來時，正文標出起訖（見下）；頁底是無標註列印版的匯出面板 |
| 數字卡 | `#cards` | 700 張「題目 → 答案 → 條號」卡（14 部法例、開考通告、交會點），可按法規、狀態、關鍵詞篩選 |
| 路徑表 | `#plan` | 三階段 38 天逐日任務，可打勾；改 D1 日期即整表重錨。任務下的法規標籤帶著當天的條號範圍連到速查地圖，虛線的「原文 ↗」直接連到法例閱讀頁 |
| 定位訓練 | `#drill` | 拿著紙本法例盲翻：倒數計時（預設 45 秒）、填翻到的條號、翻開答案與條號、自動記下常錯條號 |
| 詞庫 | `#glossary` | 公文格式挖空測驗、練習作文（離線格式檢查＋AI 批改），之下是名詞白話解釋 |

### 定位訓練怎麼用

1. 題目出現時不顯示屬於哪部法規，倒數開始。先判斷該翻哪一部，在紙本法例裡找到條文。
2. 把翻到的條號填進去（例如 `79-E`），按 Enter 或「顯示答案與條號」。留空的話，翻開後按「我翻對了」或「翻錯了」。
3. 答錯和逾時各記一次錯，進「常錯條號」表；之後連對兩次自動移出。「只練常錯條號」就從這張表抽題。

限時可選 30／45／60／90 秒或不限時；題型可選期限、門檻金額、比例、程序、其他。

### 路徑表 → 速查地圖 → 法例原文：當日範圍

在「路徑表」（或總覽的「今天的任務」）按某一天下面的法規標籤，網址會帶著當天要讀的範圍，例如 `#doc/utm-staff?day=3&r=72-98`。進到速查地圖之後：

- **平滑捲到章節地圖**。在範圍內的章、節那一列是亮色底加左側邊線；只讀一部分的章，條號欄多一個「今日 72–98」的標籤。
- **節欄裡的細項**：今天要讀的節是實色色塊，不用讀的變淡。
- **到正文**：提示條的「看正文 ↗」到法例閱讀頁這個範圍的第一條；每個高亮的列後面有「原文 ↗」，到那一章在範圍內的第一條。
- **頂部的提示條**（吸附在頂欄下面）：「目前顯示 D3 範圍：第 72–98 條」和當天的任務文字。「清除高亮／顯示全部」把網址上的參數清掉、還原全篇；「返回路徑表勾 D3」回到路徑表、捲到那一天，游標停在核取方塊（按空白鍵即打勾）。

路徑表的「原文 ↗」（虛線標籤）跳過速查地圖，直接到法例閱讀頁。沒有速查地圖的法規（D16 的高等教育制度、高等教育規章）在路徑表只有「原文」標籤。閱讀頁帶著同一組參數（例如 `#law/utm-staff?day=1&r=1-44`）時：

- **停在範圍的起點**：正文裡每一段的起訖各有一行標記（「▼ D1 範圍：第 1–44 條」「▲ … 到此為止」），範圍內每一條的標題左側有一條界線，範圍外的不會。
- **左側目錄**：今天要讀的條是琥珀色，其餘變淡；所在的那一章會自動展開。
- **提示條**：「下一段 ↓」依次到這一段的結尾、下一段的起點；「速查地圖」回到速查地圖；「返回路徑表勾 D1」；「清除標記」。
- 另加 `&a=7` 會先停在第七條，範圍的標記保留。

範圍有三種寫法，也可以自己輸入網址：

| 網址參數 | 意思 | 例子 |
|---|---|---|
| `day=` | 路徑表的第幾天（提示條顯示任務文字和返回按鈕） | `day=3` |
| `r=` | 條號範圍，多段用逗號；`start=72&end=98` 是單段的另一種寫法 | `r=45-60,183-192,220-225` |
| `c=` | 重點章的章號 | `c=3,4,6` |
| `sec=` | 速查地圖裡某一節的標題（整節標亮並捲到那裡；法例閱讀頁不用這個參數） | `sec=期間總表` |

沒有指定範圍的日子（通讀全篇、複習日）只顯示提示條和「返回路徑表」按鈕。提示條只在寬於 720 像素的畫面吸附；窄螢幕排在標題之下，章節地圖在窄螢幕逐章排成卡片。

### 列印版（無標註匯出）

「法例」分頁頁底：勾選法例，選版本和格式，按「產生列印版」。全本 14 部約 20 秒，同樣的選取再做一次會直接用已有的檔案。

- **溫習版**（PDF／DOCX）：前面是統一總目錄（法規、編章、附件和表格的頁碼）和條文頁碼索引，之後是逐部原文；全書連續頁碼，只有黑白文字。
- **考場版**（只有 PDF）：只有法例原文——沒有總目錄、條文索引和頁碼，勾選的法例全部排進同一個檔案，每部從新的一頁開始，法規名稱放大。全本 14 部共 327 頁。通告沒有規定文本的樣式，只要求紙本、原文、不得有另外的文字或標註；按字面理解，目錄和頁碼也是另外的文字，所以考場版預設連頁碼也不加。頁碼可以選：在面板勾「頁底加頁碼」，用命令列時加 `--pages`（`python3 -I tools/book_export.py --plain --pages`，全部 14 部；在後面加法例 id 可只做幾部）。有頁碼的版本只多了頁碼，沒有別的。

- **按顏色分夾**：面板有「四色分夾」四個按鈕，一按只勾該夾的法例，再按「產生列印版」就得到那個夾的 PDF。現成的檔在 `exports/考場本-四色分夾/`（每個夾一個檔，有頁碼和沒有頁碼各一套）：紅夾＝14.6 至 14.8（71 頁）、藍夾＝14.3、14.9、14.10（69 頁）、綠夾＝14.11 至 14.14（115 頁）、黃夾＝14.1、14.2、14.4、14.5（72 頁）。用命令列做其中一夾：`python3 -I tools/book_export.py --plain --pages --out "exports/考場本-四色分夾/有頁碼/紅色夾.pdf" utm-law,utm-charter,utm-staff`。

兩種版本共通的處理：

- **移除了甚麼**：公報整合頁面的編者註（「已更改」「已廢止」等）、星號，以及「註：」「請查閱」的公告清單。頁面自己的目錄不收。
- **只用星號加註表示已廢止的條文**（職程制度 14 處、行政程序法典第 174 條第 2 款）：註移除之後會只剩條號，所以照官方重新公布本《通則》的寫法，在條號之下印「［廢止］」。這 15 個標記是加上去的，不是頁面上的字。
- **保留了的**：公報本身的狀態標示「［廢止］」「［不生效］」，以及以圖片呈現的公式和表格。閱讀頁也顯示同樣的「［廢止］」。
- **PDF**（Chrome 排版）：頁碼核對過，條號、章名和法規名稱的頁碼全部對得上。要準確的頁碼，印 PDF。
- **DOCX**（pandoc，只有溫習版）：總目錄和條文索引是固定的表格，頁碼按這部電腦的 LibreOffice 排版計算；在 Word 裡開，斷行略有不同，頁碼可能差一兩頁。找不到 LibreOffice 時改用 Word 的目錄欄位，開檔後要按「更新欄位」。
- **核對考場版**：`python3 -I tools/verify_plain.py exports/法例文本-純原文-<鍵>.pdf`（有頁碼的加 `--pages`）。PDF 的全部字元要跟預期完全相同（沒有頁碼的版本多出 0、缺少 0；有頁碼的版本多出的恰好是頁碼 1…N，並且每頁最後一行是該頁頁碼），並逐行對位、檢查不得出現的字串、每部從新頁開始、圖片數目和頁面大小。資料改過之後，舊的 PDF 會核對不過，要重新產生。
- **不是官方出版物**：它由公報整合頁面產生，並按你的選擇移除了編者註。能不能帶入考場，**先向大學行政及財政輔助處確認**。憲法收的是公報的 1982 年原文加五次修正案，沒有整合。

各部法例「官方 PDF 是否現行文本」的對照，見 `sources/README.md`。

**考場用的官方文本**：`exports/考場文本-官方網站版/` 裏有三種都來自公報網站、內容沒有改動的版本（A 公報原始 PDF、B 公報網頁列印、C 原文及修改法律的官方 PDF），逐項說明見該資料夾的 `說明.md`。

### 列印學習頁面（瀏覽器 Cmd+P）

速查地圖、公文寫作、路徑表、數字卡和總覽沒有另外的匯出檔案，直接在瀏覽器按 `Cmd+P`（列印，或「儲存為 PDF」）。樣式按 A4 直向設計：

- **不印的**：頂欄、按鈕、輸入欄、筆記、搜尋和篩選列、法例閱讀頁的目錄和工具列、路徑表的「原文 ↗」標籤。路徑表每一天的核取方塊會印出來，可以在紙上打勾；「每日時間模板」在紙上是展開的。
- **表格**：同一列不跨頁，跨頁時每頁重複欄位名。
- **帶著當日範圍進來時**，速查地圖高亮的那幾列照樣印成亮色底，其餘變淡。
- **數字卡**：先按法規、狀態、關鍵詞篩選，再列印；紙上題目和答案一起印（想先自測，把答案那幾行蓋住）。
- **深色主題**印出來仍是白底深字。
- **頁碼**：在列印對話框勾選「頁首和頁尾」。對話框會預選 A4；紙張不同時自己改。

頁數參考（A4）：人員通則速查地圖 7 頁、公文格式積木 11 頁、路徑表 7 頁、總覽 4 頁、課程目錄 3 頁；數字卡全部 700 張約 75 頁。法例原文要印的話用上面的「無標註列印版」（溫習有總目錄和條文頁碼索引；考場版只有原文），不要直接印閱讀頁。

### AI 批改設定

不設定也能用：離線格式檢查在本機做，不連網。要 AI 批改，把 `config/ai.example.json` 複製成 `config/ai.json` 並填上：

```json
{"base_url": "https://……/v1", "api_key": "……", "model": "……", "timeout": 120, "json_mode": false}
```

任何 OpenAI 相容的 `/chat/completions` 接口都可以。金鑰只由伺服器讀取，不會傳給瀏覽器；作文只在按「AI 批改」時才送出。改完設定要重啟伺服器。

## 目錄結構

```
utm-exam-channel/
├── server.py              本機後端（Python 標準庫）
├── start.sh               一鍵啟動
├── README.md
├── .github/workflows/pages.yml   推送到 main 時自動部署到 GitHub Pages
├── config/                ai.example.json（AI 批改的設定範本；自己的 ai.json 有金鑰，不要分享）
├── content/               內容（每個請求即時讀取，改完刷新瀏覽器即可）
│   ├── meta.json          考試身份卡、開卷規則、考試範圍、資料來源
│   ├── index.json         課程清單
│   ├── docs/*.md          速查地圖本文；20 至 22 是公文寫作（14.16）
│   ├── cards.json         數字卡（速查地圖的 381 張；由 build_content.py 產生）
│   ├── cards-law.json     另外八部法規的 319 張題卡（由 verify_cards.py 核對後寫出）
│   ├── laws.json          14 部法例的結構化文本（由 build_laws.py 產生）
│   ├── cloze.json         公文格式挖空 88 題（由 build_cloze.py 產生並核對）
│   ├── plan.json          路徑表（每天可帶 focus：點進速查地圖時要高亮的條號範圍）
│   └── glossary.json      詞庫
├── sources/               官方原文與法例文本，見 sources/README.md
│   ├── html/、txt/、img/  公報頁面（原始 Big5 檔、UTF-8 版）、轉出的純文字、頁內圖片
│   ├── pdf/               公報的原始 PDF（公佈當日文本，中葡對照）及開考通告
│   ├── pdf-from-web/      由公報頁面轉成的列印本（只有中文），逐行核對過
│   ├── MANIFEST.md5       全部檔案的 md5
│   └── writing/           公文寫作（14.16）的格式依據；見 writing/README.md
├── exports/               產生了的列印版（PDF、DOCX 和核對結果），可隨時刪除
├── tools/                 產生與核對工具，見下表
└── static/
    ├── index.html
    ├── style.css
    ├── app.js             前端核心（無框架，hash 路由）
    ├── offline.js         靜態版的資料層：讀建站時寫好的 api/*.json，全庫搜尋和公文格式檢查在瀏覽器裡做（只有靜態版載入）
    ├── drill.js           定位訓練
    ├── laws.js            法例原文庫與匯出面板
    ├── writing.js         公文格式挖空、練習作文
    ├── lawimg/            法例頁面裡以圖片呈現的公式和表格
    ├── img/               課程用的截圖
    └── vendor/            marked 12.0.2（本地引入，見 VENDOR.md 的 sha256）
```

## 工具（`tools/`）

| 檔 | 用途 |
|---|---|
| `build_content.py` | 由速查地圖的內容產生 `cards.json`、`plan.json`、`glossary.json`。**會覆蓋這三個檔案** |
| `build_static.py` | 產生靜態版（GitHub Pages 用）：`python3 -I tools/build_static.py public`。把 `static/` 和 `content/` 寫成不用伺服器的網站（`api/*.json`）；會先清空輸出目錄 |
| `verify_offline.py` | 核對靜態版在瀏覽器裡做的全庫搜尋和公文格式檢查，結果跟 `server.py`、`tools/writing.py` 完全一致（需要 node）。改了任何一邊的規則之後要跑 |
| `verify_plain.py` | 核對考場版（只有原文）的 PDF：字元收支、逐行對位、不得出現的字串、每部從新頁開始、圖片和頁面大小：`python3 -I tools/verify_plain.py exports/法例文本-純原文-<鍵>.pdf`（有頁碼的加 `--pages`；只含幾部法例的加 `--laws id,id`） |
| `browser_check.mjs` | 用無頭 Chrome 把每個分頁走一遍（36 個情境：手機寬度、搜尋、格式檢查、公文骨架的排法、路徑表連動等），有問題以 1 結束：`node tools/browser_check.mjs "<Chrome 的路徑>" [網址前綴]`（線上版傳 `https://smithfung.github.io/utm-exam-channel`）。開啟網址逾時會重試 3 次；Chrome 中途關掉時以 3 結束。電腦會中途睡眠的話，在命令前面加 `caffeinate -i` |
| `make_official_readme.py` | 為 `exports/考場文本-官方網站版/` 產生 `說明.md`（逐項列出用哪一份、頁數、編者註數目，以及 C 每一份要印的頁）：`python3 -I tools/make_official_readme.py exports/考場文本-官方網站版 <poppler 的 bin 目錄>` |
| `build_laws.py` | 由 `sources/` 的公報頁面產生 `content/laws.json`，列出每部法例的條數、缺的條號、編者註數；只用星號加註表示已廢止的條文記在區塊的 `fl` |
| `book_export.py` | 列印版：PDF（Chrome）、DOCX（pandoc＋LibreOffice），兩次排頁碼並核對；`--plain` 是只有原文的考場版（單一 PDF；`--pages` 頁底加頁碼；`--out` 另存指定名字的副本） |
| `verify_cards.py` | 題卡核對：引文原樣出現在來源的指定行、條號／款／項對得上，全部過關才寫出 `cards-law.json`。`--check` 只核對 |
| `verify_focus.py` | 路徑表的 focus 核對：跟當天任務文字對得上，條號範圍貼齊 `laws.json` 的章、節邊界，小節、重點章和 `laws` 列出的法例確實存在 |
| `build_cloze.py` | 產生 `cloze.json`，每題對照 `content/docs/20`、`22` 的原文，對不上就不寫出 |
| `writing.py` | 公文離線格式檢查和 AI 批改 |
| `fetch.py`、`probe.py`、`inspect.py`、`html2txt.py`、`make_print.py`、`pdfcheck.py` | 下載與核對公報頁面和 PDF，見 `sources/README.md` |

## API（全 JSON、全含 `ok`）

| 端點 | 回傳 |
|---|---|
| `GET /api/health` | `version`、`server_now`、`counts{docs, cards, plan_days, glossary, laws, cloze}` |
| `GET /api/meta`、`/api/docs`、`/api/doc?id=`、`/api/plan`、`/api/glossary` | 內容 |
| `GET /api/cards` | `cards`（`cards.json` ＋ `cards-law.json`） |
| `GET /api/cloze` | `cloze` |
| `GET /api/laws` | `built`、`laws`（14 部的目錄資料，不含正文） |
| `GET /api/law?id=` | `law`（含全部正文區塊） |
| `GET /api/law/art?id=&n=[&sec=]` | `art` 和這一條的 `blocks`；`n` 可寫 `79-E` |
| `GET /api/search?q=&law=` | `hits`；多個詞用空格分開，要出現在同一段落（連同所屬的條號、主題和章節） |
| `GET /api/ai` | `ai{configured, model, endpoint}` 或 `{configured: false, reason}`；不含金鑰 |
| `GET /api/export/status?id=`、`/api/export/file?id=&fmt=[&inline=1]` | 匯出工作的進度和核對摘要；下載檔案 |
| `POST /api/export` | `{laws, fmts, plain, pages}` → 匯出工作（`plain: true` 是只有原文的考場版，只有 PDF；`pages: true` 頁底加頁碼） |
| `POST /api/check`、`/api/grade` | `{kind, text, topic[, ai]}` → `check`（離線格式檢查），`grade` 再加 `ai` |
| `/`、`/static/*` | 前端檔案（有路徑前綴檢查） |

POST 一律要帶標頭 `X-UTM: 1`，伺服器也檢查 `Origin`，別的網頁不能呼叫本機伺服器。

## 更新內容

- **改速查地圖**：直接改 `content/docs/*.md`。
- **新增一篇**：把 `.md` 放進 `content/docs/`，再在 `content/index.json` 加一筆 `{id, file, title, group, scope, law, level, order, summary}`。
- **數字卡**：`cards.json` 由 `build_content.py` 產生，每張 `{id, law, cat, q, a, ref}`。另外八部法規的題卡在 `cards-law.json`，多帶 `quote`（原文引句）和 `src`（來源檔和行號）；改了之後跑 `python3 -I tools/verify_cards.py --check content/cards-law.json`。`law` 用 14 部法例的 id 或 `notice`、`cross`。
- **法例文本**：改了來源頁面或 `build_laws.py` 之後，跑 `python3 -I tools/build_laws.py` 重新產生 `laws.json`。
- **挖空題**：題目寫在 `tools/build_cloze.py` 的 `ITEMS`，跑 `python3 -I tools/build_cloze.py` 重新產生並核對。
- **路徑表** `plan.json`：`anchor`（D1 日期）、`stages[].days[]`（`d`、`task`、`output`、`docs`，另有可省略的 `laws`＝沒有速查地圖、只連到法例原文的法規）、`maintain`、`rules`。日期不寫死，由 `anchor` 推算。每天可帶 `focus`：`{"<課程 id>": {"ranges": [[起條, 止條], …], "chapters": [章號, …], "sec": "小節標題"}}`，寫在 `build_content.py` 的 `PLAN` 裡。範圍要跟 `task` 的文字對得上（`build_content.py` 會檢查，對不上就不產生），並且貼齊公報文本的章、節邊界：改了之後跑 `python3 -I tools/verify_focus.py content`。
- **詞庫** `glossary.json`：陣列，每項 `{term, def, ref, doc}`。`term` 同時是速查地圖裡被標成虛線底線的詞。

**改任何條號前，先對照公報原文**（`bo.dsaj.gov.mo`），不要憑印象。

**發布到網站版**：在專案資料夾 `git add -A && git commit -m "說明" && git push`，之後 GitHub Actions 自動部署（見「網站版」）。`config/ai.json`、`exports/`、`public/` 和 `sources/` 的下載檔不會提交。

## 個人進度（只存在此瀏覽器）

| localStorage 鍵 | 內容 |
|---|---|
| `utm.read.v1` | 已讀的速查地圖 |
| `utm.notes.v1` | 各篇筆記 |
| `utm.cards.v1` | 數字卡狀態（`ok`＝已掌握、`again`＝再看看） |
| `utm.cards.ui.v1` | 數字卡的篩選 |
| `utm.plan.v1` | 路徑表打勾 |
| `utm.anchor.v1` | 自訂的 D1 日期 |
| `utm.drill.ui.v2` | 定位訓練的設定（法規、題型、題數、限時） |
| `utm.drill.v1` | 定位訓練紀錄（最近 30 組） |
| `utm.drill.miss.v1` | 常錯條號 |
| `utm.cloze.ui.v1`、`utm.cloze.stat.v1` | 挖空測驗的設定和每題答對／答錯次數 |
| `utm.essay.v1` | 練習作文的草稿 |
| `utm.export.ui.v1` | 匯出面板上次勾選的法例、版本和格式 |
| `utm.examDate` | 筆試日期 |
| `utm.theme` | 深淺色 |

清除進度：在瀏覽器開發工具執行 `Object.keys(localStorage).filter(k => k.startsWith("utm.")).forEach(k => localStorage.removeItem(k))`。

## 資料來源與免責

官方來源列在 `content/meta.json` 的 `sources`。本站是備考用的整理，不是法律意見；有疑問以公報原文為準。P0／P1／P2 的定級、路徑表的排法、詞庫的解釋、題卡的題目和挖空題都是備考教練的判斷；條號和引文則逐條對過公報。AI 的批改只供參考，分數不是官方評分。
