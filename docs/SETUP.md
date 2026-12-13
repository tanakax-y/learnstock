# LearnStock（まなびストック）セットアップ手順

アプリ本体は `app/` フォルダだけで動く静的な Web アプリ（PWA）です。ビルドは不要です。
Supabase は「端末間の同期」「メール・iPhone・Drive からの取り込み」「URL 本文の取得」「サーバー側 AI」のために使います。
Supabase なしでも、1台の端末の中だけで試せます。

---

## 0. まず手元で試す（5分）

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

ブラウザで http://localhost:8787/ を開き、「サンプルを入れて試す」を押すと、要約・クイズ・用語・年表・実績の画面をひと通り触れます（サンプルは設定 → データ からまとめて消せます）。

AI に整理させるには、設定 → AI で Claude / ChatGPT / Gemini のどれかの API キーを入れます。キーはその端末のブラウザにだけ保存されます。

---

## 1. 公開する（iPhone で使うために必要）

iPhone のホーム画面に置くには HTTPS で公開する必要があります。`app/` フォルダをそのまま置くだけです。

| 置き場所 | やり方 |
|---|---|
| GitHub Pages | リポジトリに `app/` の中身を置き、Settings → Pages で公開 |
| Cloudflare Pages / Netlify | `app/` フォルダをドラッグ＆ドロップ（ビルドコマンドなし） |

公開した URL を iPhone の Safari で開き、共有ボタン →「ホーム画面に追加」。

> 自分専用のアプリなので、URL は人に教えないでください。データ自体は Supabase のログインと RLS で守られています。

---

## 2. Supabase（LifeLog と同じプロジェクトを使えます）

> **作者の環境では 2026/12/13 に適用済み**です（テーブル・関数3つとも）。残りはアプリでのログインだけです（AI をサーバー経由で使う場合は 2-3 の Secrets も）。

### 2-1. テーブルを作る
`supabase/migrations/20261213000000_learnstock.sql` を SQL Editor で実行します（または `supabase db push`）。

- 作るのは `ls_` で始まるテーブルと、LifeDash 用のビュー `ls_daily_stats` だけです。`tb_*`（LifeLog）・`ld_*`（LifeDashboard）には触れません。
- すべてのテーブルに RLS（本人の行だけ読み書き可）を付けています。

### 2-2. Edge Functions をデプロイ

```powershell
supabase functions deploy ls-ingest --no-verify-jwt
```
```powershell
supabase functions deploy ls-fetch --no-verify-jwt   # ログイン確認は関数の中で行う
```
```powershell
supabase functions deploy ls-ai --no-verify-jwt      # 同上
```

| 関数 | 役割 | 認証 |
|---|---|---|
| ls-ingest | iPhone ショートカット・ブックマークレット・Gmail・Drive から資料を受け取る | 取り込みトークン（`x-ingest-token`） |
| ls-fetch | URL の本文・RSS を取得（ブラウザの CORS 制限を回避） | ログイン中のユーザー |
| ls-ai | AI をサーバー側で呼ぶ（端末にキーを置かない運用） | ログイン中のユーザー |

### 2-3. サーバー側 AI を使う場合だけ: キーを Secrets に

```powershell
supabase secrets set ANTHROPIC_API_KEY=（あなたのキー）
```

任意で `OPENAI_API_KEY`（画像・ChatGPT）、`GEMINI_API_KEY`（YouTube 動画の直接要約・画像）、`LS_ANTHROPIC_MODEL`（既定 `claude-opus-5-5`）、`LS_EFFORT`（既定 `medium`）。
Edge Functions には実行時間の上限があります。長い資料で時間切れになる場合は `LS_ANTHROPIC_MODEL=claude-sonnet-5-5` にすると速くなります。

### 2-4. ログインの設定
Authentication → URL Configuration の Redirect URLs に、公開した URL を追加します（メールのリンクでログインする場合）。
LifeLog と同じアカウントでログインすると、学習ログを LifeLog に書き込めます。

### 2-5. アプリ側
設定 → 同期 に Project URL と anon（publishable）キーを入れてログイン →「今すぐ同期」。

---

## 3. ほかのアプリから送る

設定 → 共有・取り込み で **取り込みトークン** を発行します（平文は1回だけ表示。DB にはハッシュだけ保存）。
同じ画面に、トークンと URL を埋め込んだ手順・スクリプトが表示されます。

### iPhone（共有シート）
1. ショートカット App で「＋」から新規作成し、タイトルの「⌄」→「名称変更」で「LearnStock に送る」
2. 「URL の内容を取得」を追加: URL = `https://<project>.supabase.co/functions/v1/ls-ingest`、「⌄」を開いて方法 POST
3. ヘッダ `x-ingest-token` = トークン、本文 JSON: `text` = ショートカットの入力（キーボード上の候補から選ぶ）、`via` = `share`
4. 「ショートカットの入力」を選ぶと先頭に「共有シート から … を受け取る」ブロックが出るので、受け取る種類を URL・テキスト・Safari Web ページの3つにする
   （新しい iOS ではタイトルのメニューに「詳細」が無く、この方法で共有シートに出ます）
5. 初回送信時の「… supabase.co へ送信することを許可しますか?」は「常に許可」で次回から確認なし
6. 日経などの有料記事は、先頭に「Web ページで JavaScript を実行」を入れて
   `completion({url: location.href, title: document.title, text: document.body.innerText})` の結果を送ると、ログイン中に見えている全文で要約できます。

SmartNews・LINE ニュース・YouTube・NewsPicks アプリからも、共有 → このショートカットで送れます。

### PC（ブックマークレット）
設定画面の「本文ごと送る」をブックマークの URL に貼ります。選択範囲があればそこだけ送ります。
サイトの制限で動かないときは「開いて追加」を使います。

### Gmail
`app/integrations/gmail.gs` を Apps Script に貼り、`setup` を1回実行。
`あなたのアドレス+learn@gmail.com` 宛て（転送も可）、または「LearnStock」ラベルを付けたメールを5分ごとに取り込みます。

### Google Drive
`app/integrations/drive.gs` を Apps Script に貼り、`setup` を1回実行。
マイドライブの「LearnStock 取り込み」フォルダに入れた HTML・Markdown・テキスト・字幕・Google ドキュメントを15分ごとに取り込み、「取り込み済み」に移します。
ためてある調査 HTML は、このフォルダに移す（コピーする）だけでまとめて取り込めます。

---

## 4. LifeLog・LifeDash との連携

- 設定 → LifeLog で「LifeLog に書き込む」をオンにし、項目ごとにルールを作ります。
  - 例: 「AI勉強」（テキスト）← まとめの1行 ／「朝単語」（チェック）← 英単語カードの復習 10 枚以上 ／「読書」（テキスト）← 消化した記事数
  - チェック項目は目標に届いた日だけ `1` を書き、手入力した値は消しません。テキスト項目は `📚 LearnStock:` の1行だけを置き換えます。
- LifeDash からは `ls_daily_stats`（日ごとの XP・消化した記事・復習枚数・正答・新しい用語など）を読めば、学習量のグラフを出せます。

---

## 5. AI の費用の目安

1本の記事（本文 1 万字前後）を整理する1回あたりの目安です（入力 約1万トークン、出力 約4千トークン）。AI が考える量（effort）によって出力が増え、これより高くなることがあります。

| モデル | 1本あたり |
|---|---|
| Claude Opus 5.5（既定） | 約 0.12 ドル |
| Claude Sonnet 5.5 | 約 0.06 ドル |
| Claude Haiku 5.5 | 約 0.003 ドル |

Opus 5.5 / Sonnet 5.5 では、安全性の判定で回答が断られたときに別のモデルへ自動で切り替える「サーバー側フォールバック」を有効にしています（不要なら `app/js/ai.js` と `supabase/functions/ls-ai/index.ts` の `fallbacks` を外してください）。

---

## 6. データとセキュリティ

- データはまず端末の IndexedDB に保存され、ログイン中は Supabase と同期します（後から書いたほうが優先）。
- ブラウザに保存した API キーは同期されません。端末ごとに入れるか、サーバー経由（ls-ai）を使ってください。
- 取り込みトークンは設定画面からいつでも無効にできます。
- 設定 → データ から全データを JSON で書き出せます。

### PC の Chrome（右クリック）と Windows の「送る」
`tools/README.md` を参照。アプリの「設定 → 共有・取り込み」の 5・6 にも導入手順があります。
