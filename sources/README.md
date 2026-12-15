# sources — 官方原文、官方 PDF 與列印本

下載日 2026-12-13（`helaw/lei-2-2022.pdf` 為 2026-12-14；`career/` 的四份和 `cpa/lei-27-2024.pdf`、`cpa/dl-110-99.pdf` 為 2026-12-15）。來源是澳門特別行政區公報網站（`bo.dsaj.gov.mo`）、中國人大網（`npc.gov.cn`）和澳門旅遊大學網站。每個檔案的 md5 列在 `MANIFEST.md5`（193 個檔）。

三種東西要分清楚：

| 類別 | 位置 | 性質 |
|---|---|---|
| 官方頁面 | `html/` | 公報網頁的原始檔（Big5）和轉成 UTF-8 的版本。多數法規的頁面是**整合文本**（已加入其後的修改，帶公報的編者註） |
| 官方 PDF | `pdf/<法規>/` | 公報的「《公報》原始 PDF 版本」：**公佈當日**的文本，中葡對照。其後有修改的法規，這份就不是現行文本 |
| 由官方頁面轉成的列印本 | `pdf-from-web/` | 我用公報頁面的正文產生的 PDF（只有中文，A4）。不是官方發佈的檔案；文字與頁面逐行核對過 |

## 資料夾

| 資料夾 | 內容 |
|---|---|
| `html/<法規>/` | 原始下載。公報頁面的原始檔副檔名是 `.asp`（**Big5 編碼**，用一般文字編輯器打開會亂碼）；同一路徑下的 `*.utf8.html` 是同一頁轉成 UTF-8 的版本。`*-print.asp` 是同一頁的「列印模式」（網址加 `?printer=1`） |
| `txt/` | 由 `html/` 轉出的 UTF-8 純文字，以及我的核實筆記 `notes-*.md` |
| `pdf/` | `aviso006_cn.pdf` 是開考通告 006/UTM-ADJ/2026；`pdf/<法規>/` 是各法規的公報原始 PDF |
| `pdf-from-web/` | 由官方頁面轉成的列印本（下有詳表），以及核對結果 `_report.json` |
| `img/` | 頁面裡以圖片呈現的內容：人員通則的表二（`tab2.jpg`）和第 100、102 條的公式；通則第 176、178 條的公式（`csstatute/`） |
| `writing/` | 公文寫作（14.16）的格式依據，有自己的說明檔和 md5 清單，見 `writing/README.md` |

## 逐部對照（考試範圍 14 項）

「官方 PDF 是否現行」是按公報頁首的修改註記判斷的。「列印用哪一份」是我的建議，能不能帶入考場見最後一節。

| 範圍 | 法規 | 官方頁面 | `html/` | 官方 PDF（頁數） | PDF 是否現行 | 列印用 |
|---|---|---|---|---|---|---|
| 14.1 | 中華人民共和國憲法 | [公報頁](https://bo.dsaj.gov.mo/bo/i/1999/constituicaocn/)、[中國人大網](http://www.npc.gov.cn/npc/c191/c505/201905/t20190521_263492.html) | `constitution/` | 沒有（頁面不提供） | — | `pdf-from-web/constitution-npc*.pdf`；另一版 `constitution-bo*.pdf`，兩版分別見下 |
| 14.2 | 澳門特別行政區基本法 | [公報頁](https://bo.dsaj.gov.mo/bo/i/1999/leibasicacn/) | `basiclaw/` | 沒有（頁面不提供） | — | `pdf-from-web/basiclaw*.pdf` |
| 14.3 | 行政程序法典（第 57/99/M 號法令核准） | [codpa001.asp](https://bo.dsaj.gov.mo/bo/i/99/41/codpacn/codpa001.asp) | `cpa/` | `cpa/dl-57-99.pdf`（51，掃描） | 否：1999 年文本，不含其後的修改 | `pdf-from-web/cpa*.pdf` |
| 14.4 | 高等教育制度（第 10/2017 號法律） | [lei10_cn.asp](https://bo.dsaj.gov.mo/bo/i/2017/32/lei10_cn.asp) | `helaw/` | `helaw/lei-10-2017.pdf`（26） | 否：經第 2/2022 號法律修改 | `pdf-from-web/helaw*.pdf` |
| 14.5 | 高等教育規章（第 18/2018 號行政法規） | [regadm18_cn.asp](https://bo.dsaj.gov.mo/bo/i/2018/32/regadm18_cn.asp) | `hereg/` | `hereg/rega-18-2018.pdf`（24） | 是（沒有修改註記） | 官方 PDF |
| 14.6 | 澳門旅遊大學法律制度（第 4/2024 號法律） | [lei04_cn.asp](https://bo.dsaj.gov.mo/bo/i/2024/08/lei04_cn.asp) | `utm-law/` | `utm-law/lei-4-2024.pdf`（6） | 是（沒有修改註記） | 官方 PDF |
| 14.7 | 澳門旅遊大學章程（第 11/2024 號行政法規） | [regadm11_cn.asp](https://bo.dsaj.gov.mo/bo/i/2024/13/regadm11_cn.asp) | `utm-charter/` | `utm-charter/rega-11-2024.pdf`（27） | 是（沒有修改註記） | 官方 PDF |
| 14.8 | 澳門旅遊大學人員通則（第 207/2026 號行政長官批示核准） | [despce_cn.asp](https://bo.dsaj.gov.mo/bo/i/2026/35/despce_cn.asp) | `utm-staff/` | `utm-staff/despce-207-2026.pdf`（118）；表二的中文單頁 `despce-207-2026-an-cn.pdf`（1） | 是（沒有修改註記） | 官方 PDF |
| 14.9 | 公共採購法（第 10/2025 號法律） | [lei10_cn.asp](https://bo.dsaj.gov.mo/bo/i/2025/30/lei10_cn.asp) | `proc-law/` | `proc-law/lei-10-2025.pdf`（62） | 是（沒有修改註記） | 官方 PDF |
| 14.10 | 公共採購法施行細則（第 19/2026 號行政法規） | [regadm19_cn.asp](https://bo.dsaj.gov.mo/bo/i/2026/28/regadm19_cn.asp) | `proc-reg/` | `proc-reg/rega-19-2026.pdf`（30） | 是（沒有修改註記） | 官方 PDF |
| 14.11 | 現行《澳門公共行政工作人員通則》（第 87/89/M 號法令核准） | [estatuto_cn.asp](https://bo.dsaj.gov.mo/bo/i/89/51/estatuto_cn.asp)（整合頁）、[第 24/2026 號批示](https://bo.dsaj.gov.mo/bo/i/2026/04/despce_cn.asp#24)、[第 9/2026 號法律](https://bo.dsaj.gov.mo/bo/i/2026/30/lei09_cn.asp) | `csstatute/` | `dl-87-89.pdf`（96，1989 年掃描）；`despce-24-2026.pdf`（164）；`lei-9-2026.pdf`（6） | 1989 年本：否。重新公布本：**差一條**，見下 | `pdf-from-web/csstatute*.pdf`；或官方 PDF 兩份合用，見下 |
| 14.12 | 現行《公務人員職程制度》（第 14/2009 號法律） | [lei14_cn.asp](https://bo.dsaj.gov.mo/bo/i/2009/31/lei14_cn.asp) | `career/` | `career/lei-14-2009.pdf`（50） | 否：經第 12/2015、第 4/2017、第 2/2021、第 1/2023 號法律修改 | `pdf-from-web/career*.pdf` |
| 14.13 | 公共行政工作人員的工作表現評核一般制度（第 31/2004 號行政法規） | [regadm31_cn.asp](https://bo.dsaj.gov.mo/bo/i/2004/34/regadm31_cn.asp) | `eval31/` | `eval31/rega-31-2004.pdf`（14） | 是（沒有修改註記） | 官方 PDF |
| 14.14 | 公共行政工作人員工作表現評核原則（第 8/2004 號法律） | [lei08_cn.asp](https://bo.dsaj.gov.mo/bo/i/2004/33/lei08_cn.asp) | `eval8/` | `eval8/lei-8-2004.pdf`（4） | 是（沒有修改註記） | 官方 PDF |
| — | 第 237/2025 號行政長官批示（不在考試範圍） | [despce_cn.asp](https://bo.dsaj.gov.mo/bo/i/2025/47/despce_cn.asp#237) | `utm-237/` | `utm-237/despce-237-2025.pdf`（1） | 是 | — |
| 14.16 | 公文寫作（建議書、報告書、公函、宣傳文案）的格式依據：第 5/98/M 號法令、三封真實公函、行政公職局出版的三份出版物、政府及澳旅大新聞稿。由另一個工作流下載，不在 17 項考試範圍的 14 項法例之內 | 見 `writing/README.md` | `writing/`（獨立資料夾） | `writing/pdf/`（第 5/98/M 號法令的原始 PDF 是 1998 年的純圖像 PDF，沒有文字層） | — | 閉卷，不需要法例文本 |
| — | 開考通告 006/UTM-ADJ/2026 | 見 `content/meta.json` 的 `sources` | `pdf/` | `pdf/aviso006_cn.pdf` | — | — |
| — | 勞動關係法（第 7/2008 號法律；只為核實第 18 條） | [lei07_cn.asp](https://bo.dsaj.gov.mo/bo/i/2008/33/lei07_cn.asp) | `labor-law/` | — | — | — |

官方 PDF 的網址格式是 `https://images.bo.dsaj.gov.mo//bo/i/<年>/<期>/<類型>-<編號>-<年>.pdf`（類型：法律 `lei`、行政法規 `rega`、行政長官批示 `despce`、法令 `dl`）。

### 《通則》要注意的三份文本

1. **`dl-87-89.pdf`**：1989 年 12 月 21 日公報的掃描本，之後經過十多次修改，只能當歷史文本。
2. **`despce-24-2026.pdf`**：第 24/2026 號行政長官批示（2026 年 1 月 29 日，公報第 4 期副刊）把法令（附件一）和《通則》全文（附件二）重新公布，是乾淨的官方文本。《通則》由 PDF 第 7 頁開始，到第 164 頁上半（同一頁下半已是第 25/2026 號批示）。
3. **`lei-9-2026.pdf`**：第 9/2026 號法律（2026 年 7 月 27 日公佈，翌日生效）第二條修改了《通則》第 92 條（因成為母親而缺勤）。這次修改在重新公布之後，所以**重新公布本的第 92 條（第 47 頁）是舊文本**。用官方 PDF 的話，兩份要一起帶。

考試範圍寫的是「現行《澳門公共行政工作人員通則》」，所以第 92 條要用新的。公報網頁的整合頁已加入這次修改。

## 由官方頁面轉成的列印本（`pdf-from-web/`）

每份有兩個版本：`<名稱>.pdf` 沒有頁碼，`<名稱>-頁碼.pdf` 頁腳只有頁碼。另有 `<名稱>.html`，是產生 PDF 用的網頁（已移除 script、樣式連結和事件屬性，加上列印樣式）。

| 檔 | 來源頁面 | 頁數 | 內容 |
|---|---|---|---|
| `cpa*.pdf` | `codpa001.asp?printer=1` | 37 | 176 條。公報的整合文本，帶編者註（「已廢止」「經適應化處理」等） |
| `helaw*.pdf` | `lei10_cn.asp?printer=1` | 18 | 65 條。帶「* 已更改 - 請查閱：第 2/2022 號法律」編者註 |
| `career*.pdf` | `lei14_cn.asp?printer=1` | 42 | 82 條及附件各表。表二有 17 欄，原頁面的欄寬在 A4 上會把說明欄擠成一行一字，這份改用自動欄寬 |
| `basiclaw*.pdf` | `leibasicacn/default.asp?printer=1` | 18 | 序言、四章 145 條、附件一至三（附件一、二已含 2012 年修正案）。在附件三之後結束；公報頁面其後還有區旗、區徽圖案和通往第 5/1999 號行政長官公告的連結，不屬於基本法本文，沒有收錄 |
| `constitution-bo*.pdf` | `constituicaocn/default.asp?printer=1` | 27 | 公報頁：1982 年原文（138 條），後面依次附 1988、1993、1999、2004、2018 年五次修正案。**沒有整合**，查一條現行條文要自己對照修正案 |
| `constitution-npc*.pdf` | 中國人大網 | 15 | 2018 年修正後的整合文本（143 條），**簡體字** |
| `csstatute*.pdf` | `estatuto_cn.asp?printer=1` | 95 | 公報整合頁：358 個條號（已廢止的標示「［廢止］」）、7 張表、第 176 和 178 條的 3 張公式圖。第 92 條是新的。帶編者註；頁首有公報的「本法規的內容已被第 24/2026 號行政長官批示重新公布」 |

**怎樣核對的**：把來源頁面的正文逐行在 PDF 抽出的文字中依序對位，再比對每個字的出現次數（見 `tools/make_print.py` 的 `verify`）。結果在 `_report.json`：14 份都是「有段落缺失 0、整行找不到 0、PDF 少了的字 0」，多出來的只有頁碼和表格裡的數字。另外抽頁目視檢查過版面。

**官方 PDF 也核對過**：公報頁面上出現的每一個條號（`tools/pdfcheck.py`），都能在對應的 PDF 裡找到。兩份掃描本看過首頁，確認是第 57/99/M 號法令和第 87/89/M 號法令。有兩份 PDF 的第一頁頂部帶有上一份文件的結尾（第 4/2024 號法律、第 207/2026 號批示），這是公報按頁切割的結果，正文從該頁下方開始，內容完整。

## 已知缺陷

- **公報的編者註**：整合頁面帶有「* 已更改 - 請查閱：第 X 號法律」「已廢止」等紅字或星號。這些不是法律條文，但由頁面轉成的列印本會連同印出。
- **人員通則的表格**：公報頁面裡的表一至表九是圖片，所以純文字版沒有這些表。只下載了表二和兩條公式；列印用官方 PDF。
- **通則的純文字版**：`txt/csstatute.txt` 沒有公式圖（公式在 `img/csstatute/`）。
- **行政程序法典**：`codpa001.asp` 是經第 27/2024 號法律適應化處理後的整合頁面（12 項適應化處理在頁面裡已經套用，頁面沒有為此加註；清單在該法律的官方 PDF 第 56–57 頁，附件二第一百零四項）；核准法典的第 57/99/M 號法令本身，第 2 條已廢止、第 3 條不生效（見 `declei57.asp`），法典第 174 條第 2 款經第 110/99/M 號法令廢止（頁面有註）。`cpa/dl-57-99.pdf` 和 `cpa/dl-110-99.pdf` 是 1999 年的掃描件，沒有文字層。
- **純文字版**：是我的轉檔，可能漏掉排版；引用時以 `html/` 的官方頁面為準。
- **沒有下載的**：第 74/99/M 號法令（工程採購）的全文，只讀了第 10/2025 號法律第 146、147 條對它的修改。
- **修改法律的原始 PDF**：只用來整理考場文本（見下），網站的條文仍取自整合頁面。已有：高等教育制度的 `helaw/lei-2-2022.pdf`；職程制度的 `career/lei-12-2015.pdf`、`lei-4-2017.pdf`、`lei-2-2021.pdf`、`lei-1-2023.pdf`；行政程序法典的 `cpa/dl-110-99.pdf`、`lei-27-2024.pdf`。公報的「原始 PDF」按該期《公報》的頁碼切出來，前後的法規或附件也在同一份 PDF 裡。

## 考場用的列印本

通告只允許攜帶考試範圍內的紙本法例文本，而且除原文外不得有任何文字或非文字的標註或註釋。所以：

- 不要印 `txt/`（轉檔，可能有缺失），也不要印速查地圖（不是法例文本）。
- 官方 PDF 是中葡對照的，A4 雙面列印即可。
- 由網頁轉的列印本只有中文、頁數較少，但不是官方發佈的檔案，而且帶有公報的編者註。
- 網站「法例」分頁的匯出面板可以產生移除了編者註的版本（`exports/`），同樣不是官方發佈的檔案：溫習版帶統一總目錄和條文頁碼索引；考場版只有法例原文（沒有目錄和索引，頁碼可選，單一 PDF）。公報只用星號加註表示已廢止的條文，考場版和閱讀頁照官方《通則》的寫法標「［廢止］」。
- 考場用的三種官方版本（A 公報原始 PDF、B 公報網頁列印、C 原文及修改法律的官方 PDF）已整理在 `exports/考場文本-官方網站版/`，逐項說明和每份要印的頁見該資料夾的 `說明.md`。
- **向大學行政及財政輔助處確認三件事**：公報整合頁面的列印本可否使用（連同編者註，或移除編者註的版本）；憲法可否用中國人大網的簡體文本；通則是否要同時帶第 9/2026 號法律。

## 工具（在上兩層的 `tools/`，跟下載內容分開放）

| 檔 | 用途 |
|---|---|
| `fetch.py` | 下載單一網址到指定檔案（不覆蓋），回報大小和 md5：`python3 -I fetch.py <網址> <輸出檔>` |
| `probe.py` | 下載公報頁面到各自的新目錄，解碼存檔，列出頁首文字和 PDF 連結：`python3 -I probe.py <id>=<網址> …` |
| `inspect.py` | 概覽一個已下載的頁面：頁首註記、章節、條數、結尾 |
| `html2txt.py` | 把公報的 HTML 轉成純文字：`python3 -I html2txt.py 輸入.html 輸出.txt` |
| `make_print.py`、`print-jobs.json` | 由官方頁面產生列印本並逐行核對。在專案根目錄執行 `python3 -I tools/make_print.py tools/print-jobs.json sources/pdf-from-web`（需要 Chrome 和 pdftotext）；加 `--verify-only` 只核對、不重新產生 |
| `pdfcheck.py` | 官方 PDF 與公報網頁的條號對照：`python3 -I pdfcheck.py <名稱> <pdf> <頁面.utf8.html> …` |
| `build_content.py` | 由速查地圖的內容產生 `content/cards.json`、`plan.json`、`glossary.json`。**會覆蓋這三個檔案**：如果直接改過 JSON，先備份 |
| `build_laws.py` | 把 `html/` 裡 14 部法例的公報頁面轉成結構化的 `content/laws.json`（條、章、表格、圖），標出編者註。網站「法例」分頁和列印版都讀這個檔 |
| `verify_cards.py` | 題卡核對：引文要原樣出現在 `txt/` 的指定行，條號、款、項要對得上；全部過關才寫出 `content/cards-law.json` |
| `verify_focus.py` | 路徑表當日條號範圍的核對：跟任務文字對得上，範圍貼齊 `laws.json` 的章、節邊界：`python3 -I tools/verify_focus.py content` |
| `build_cloze.py` | 公文格式挖空題：每題對照 `content/docs/20`、`22` 的原文，產生 `content/cloze.json` |
| `book_export.py` | 無標註列印版：PDF（Chrome）和 DOCX（pandoc、LibreOffice），總目錄和條文頁碼索引的頁碼都核對過 |
