# LearnStock（まなびストック）設計書

> 読んだもの・読もうとしたものを「ストック」し、AIが要約・用語・クイズ・つながり・時系列に整理し、
> 復習と記録で「何を学んだか／まだか」が見える個人用の学習アプリ。

最終更新: 2026-12-13

---

## 1. 解決したい課題

| 課題 | いまの状態 | このアプリでの解決 |
|---|---|---|
| 読み切れない | 日経・SmartNews・LINE・Gartner・YouTube・NewsPicks をブックマークしても積読になる | 共有した瞬間にストックし、AIが「一言・3行・要点・詳しく」の4段階に要約。スキマ時間は要約だけで「消化」できる |
| 断片化する | 記事同士の関係や、話題がどう進化してきたかが頭に残らない | 記事↔記事の関係（続報・背景・反論…）、トピック別の時系列（年表）と「ここまでの流れ」をAIが更新 |
| 何を学んだか分からない | 読んだ記憶はあるが説明できない | 用語・概念・フレームワークを背景込みで「ワード帳」に蓄積、クイズと間隔反復で定着、習熟度で見える化 |
| 続かない | 学習ログがばらばら | XP・レベル・連続日数・今日のリング・バッジ・ヒートマップ。LifeLog / LifeDashboard に自動で記録 |
| 形式が単調 | 文字を読むだけ | 一枚もの（図解サマリー）・ポッドキャスト（2人の対話＋読み上げ）・画像・深掘り解説を生成 |

## 2. 利用シーン

- **PC（じっくり）**: 受信箱の処理、記事の詳しい要約と原文、トピックの年表と流れ、知識マップ、深掘り解説・一枚もの作成、週次ふりかえり。
- **iPhone（スキマ時間）**: 共有シートで送る → 「サクッと」モードで要約をスワイプ消化、1分クイズ、ワード3つ、ポッドキャストを聞く。

## 3. 全体構成

```
┌──────────── 入口 ────────────┐
│ iPhone 共有シート（ショートカット）│──┐
│ メール（Gmail ラベル → Apps Script）│──┤  POST (x-ingest-token)
│ Google Drive フォルダ（Apps Script）│──┤
│ ブックマークレット（PC）            │──┘
└───────────────────────────────┘   ▼
                           Supabase Edge Function  ls-ingest
                                     │ insert
                                     ▼
┌────────────── Supabase（既存プロジェクト） ──────────────┐
│ ls_* テーブル（RLS: user_id = auth.uid()）                │
│ ls-fetch（記事/RSS取得プロキシ） ls-ai（AIキーをサーバー保管）│
│ ls_daily_stats ビュー → LifeDashboard から参照             │
│ tb_daily_values（LifeLog）へ日次の値を書き込み              │
└──────────────────────────────────────────────────────┘
                     ▲ 同期（push/pull・最終更新優先）
┌──────────── LearnStock PWA（このリポジトリの app/）────────────┐
│ ビルド不要の静的サイト（Preact+htm, ESモジュール）            │
│ IndexedDB にローカル保存 → オフラインでも読める・復習できる     │
│ AI処理パイプライン（Claude / ChatGPT / Gemini を切替）          │
└──────────────────────────────────────────────────────┘
```

### 技術選定の理由

- **PWA（ホーム画面に追加）**: 1つのコードで Web と iPhone を両方カバー。App Store 審査不要。
  iOS の PWA は Web Share Target 非対応のため、共有は「ショートカット」で受ける（後述）。
  将来ネイティブの共有拡張が欲しくなったら Capacitor で包む。
- **ビルド不要**: Node が無い環境でもファイルを置くだけで動く。GitHub Pages / Cloudflare Pages / Netlify にそのまま置ける。
  ライブラリは jsDelivr からバージョン固定で読み込み、Service Worker がキャッシュする。
- **ローカルファースト + Supabase 同期**: iPhone のホーム画面アプリと Safari は保存領域が別なので、
  端末間の共有は Supabase を正とする。オフラインでもローカルで動き、つながったら同期。
- **既存 Supabase に同居**: LifeLog（`tb_*`）・LifeDashboard（`ld_*`）と同じプロジェクト・同じユーザーにすることで、
  学習ログを SQL で直接つなげられる。テーブル接頭辞は `ls_`。取り込みトークンは既存と同じ「SHA-256 ハッシュだけ保存」方式。

## 4. データモデル

すべてのテーブルに `id uuid`, `user_id uuid default auth.uid()`, `created_at`, `updated_at`, `deleted boolean` を持つ（同期用）。

| テーブル | 役割 | 主な列 |
|---|---|---|
| `ls_items` | ストックした資料（記事・動画・文字起こし・調査・メモ） | kind, title, url, source, via, published_at, captured_at, lang, status(queued/processing/ready/error), state(new/skimmed/read/studied/archived), later, summary(jsonb: tldr/short/points/detail_md/why_it_matters/questions), tags[], topic_ids[], term_ids[], importance, est_minutes, note, ai_meta |
| `ls_bodies` | 本文（重いので分離） | text, truncated |
| `ls_topics` | トピックの木（AI > 生成AI > エージェント） | name, parent_id, description, evolution(jsonb: 流れ・フェーズ・論点・次に見るべき点), evolution_at |
| `ls_terms` | 用語・概念・フレームワーク・人物・企業・英単語 | name, aliases[], reading, kind, definition, background, example, why_important, meaning_ja, contexts(jsonb: 記事ごとの使われ方と日付), related_names(jsonb), item_ids[], starred, first_seen_at |
| `ls_links` | つながり（記事↔記事、用語↔用語） | from_type, from_id, to_type, to_id, type(follow_up/background/contrast/example/same_topic/deeper/broader/narrower/related/part/synonym), reason |
| `ls_timeline` | 資料に出てきた日付つきの出来事 | date, event, item_id, topic_id |
| `ls_cards` | クイズ・暗記カード | item_id, term_id, topic_id, type(mcq/qa/cloze/tf/term/en), question, answer, choices[], explanation, srs(jsonb: due/interval/ease/reps/lapses/last) |
| `ls_reviews` | 解答ログ | card_id, rating(1-4), correct, ms |
| `ls_activity` | 学習ログ（LifeLog 連携の元） | type, ref_id, xp, day, meta |
| `ls_feeds` / `ls_feed_entries` | フォローするサイト（RSS）とその記事 | url, site_url, overview_md / title, url, digest, importance, status |
| `ls_creations` | 生成物（一枚もの・ポッドキャスト台本・画像・深掘り・週次まとめ） | kind, ref_type, ref_id, title, data(jsonb) |
| `ls_ingest_tokens` | 共有・メール・Drive 取り込み用トークン（ハッシュのみ） | token_hash, label, last_used_at |

`ls_daily_stats`（ビュー）: 日ごとの 記事消化数・復習枚数・正答数・新しい用語数・XP。LifeDashboard から読む。

## 5. AI 処理パイプライン

ストックされた資料は `status = queued` で入り、アプリを開くと自動で処理（設定でオフ可）。

1. **本文取得**: 本文が無ければ `ls-fetch` で HTML を取り、Readability で本文抽出。
   日経など有料記事は、iPhone ショートカットの「Webページで JavaScript を実行」でログイン済みページの本文ごと送る。
   YouTube は文字起こしを取り込むか、Gemini 設定時は動画URLを直接要約。
2. **候補の絞り込み（ローカル）**: 文字バイグラムの類似度で既存資料から関連候補を最大25件選ぶ。
3. **AI 1回の呼び出し**で JSON を得る:
   要約4段階・重要度・タグ・トピックのパス・用語（定義/背景/例/この記事での使われ方/関連語）・クイズ6〜10問・
   候補との関係（続報/背景/反論/具体例/同テーマ/詳説と理由）・本文中の日付つき出来事。
4. **マージ**: トピックは既存名を優先して木に統合、用語は名前・別名で同一視して「使われ方の履歴」を追記（重複を作らない）、
   新しい用語には暗記カードを自動追加、関係はリンクに、出来事は年表に。
5. **トピックの「ここまでの流れ」**は、トピック画面で資料が増えたときに再生成（時系列の要約・フェーズ・論点・次に見るべき点）。

プロバイダ: Claude（既定 `claude-opus-5-5`、設定で Sonnet 5.5 / Haiku 5.5 に変更可）/ OpenAI / Gemini。
キーはブラウザに保存する（個人用）か、`ls-ai` Edge Function の Secrets に置いて端末にキーを持たない運用を選べる。

## 6. 学習と定着

- **4段階の消化**: 未読 → 要約を読んだ（スキマで消化）→ 読了 → 学習済（クイズ回答済）。「あとでじっくり」フラグ。
- **間隔反復**: Anki 型（もう一度 / 難しい / 普通 / 簡単）。4択・正誤は正誤から自動評価。間隔21日以上で「習熟」。
- **ワード帳**: 気になる言葉を入力 → AI が定義・背景・例・関連語を作成して保存。関連語はチップから1タップで追加。
  用語ページに「どの記事で、いつ、どう使われたか」の履歴が並ぶ（言葉の時系列）。
- **英語**: 英語の資料からは英単語を抽出（意味・例文・読み上げ）。英→日／日→英カード。今後の拡張は §10。

## 7. 見える化と習慣化

- 今日の3つのリング（記事・復習・ワード）、連続日数、レベルと称号、XP。
- ヒートマップ（26週）、週ごとの「流入 vs 消化」（積読が増えているか減っているか）。
- トピックごとのカバー率（読んだ資料／全体、習熟した用語／全体）＝「何を学んだか・まだか」。
- バッジ（初めの一歩、7日連続、100本消化、用語50語習熟、受信箱ゼロ など）。
- 週次ふりかえり（AI）: 今週学んだこと・つながり・穴・来週やること。
- **LifeLog 連携**: 選んだ日次項目へ、数値（記事数・復習枚数・新しい用語数・XP）や達成チェックを書き込む。
  テキスト項目は「📚 LearnStock: …」の1行だけを置き換え、手で書いた内容は消さない。

## 8. 取り込み経路

| 経路 | 仕組み | 用途 |
|---|---|---|
| iPhone 共有シート | ショートカット「LearnStockに送る」→ `ls-ingest` | 日経・SmartNews・LINE・YouTube・NewsPicks のアプリ/ Safari から |
| メール | 自分宛て `+learn` アドレス → Gmail フィルタでラベル → Apps Script が5分ごとに送信 | メールで届くニュースレター、Gartner の配信 |
| Google Drive | 指定フォルダに置いた HTML/MD/TXT/Googleドキュメントを Apps Script が1時間ごとに送信し、取り込み済みフォルダへ移動 | AIに作らせた調査レポート、文字起こし |
| アプリ内 | URL・本文貼り付け・ファイル（MD/HTML/TXT/VTT/SRT、複数可） | PC での一括取り込み、iPhone の「ファイル」経由で Drive から |
| フォロー | サイトの RSS を登録 → 新着を AI がひとことで要約、サイトごとの最近の動き | 「ざっくり把握」 |
| ブックマークレット | PC のブラウザで選択範囲・本文ごと送る | 有料記事の本文 |

## 9. 画面

| 画面 | 内容 |
|---|---|
| 今日 | リング、連続日数、今日の3本、期限の復習、受信箱の状況、最近覚えた言葉 |
| 受信箱 | 処理待ち・処理中・失敗、要約済みで未読のもの |
| ライブラリ | 全資料。状態・種類・ソース・トピック・検索で絞り込み |
| 資料 | 要約／原文／用語／クイズ／つながり（関係と年表）／生成／メモ |
| サクッと | 要約カードをスワイプで消化、1分クイズ、ワード3つ |
| 復習 | 期限のカードを解く（4択・正誤・穴埋め・一問一答） |
| ワード帳 | 種類別・気になる・英単語。用語ページに関連語マップと使われ方の履歴 |
| トピック | 木構造とカバー率。トピックページに「ここまでの流れ」、年表、主要用語 |
| 時系列マップ | テーマの候補（頻出ワード・トピック・ユースケース・タグ）→ 出来事の年表（月・年ごとの密度、種類・重要度・一次情報で絞り込み）。テーマは creations（kind: chrono）に保存し同期。アプリを開いている間、新しい資料（30分ほどまとめて）・フォロー新着（6時間ごとに取得）・Web 検索の一次情報（既定1日1回。Claude / Gemini のみ）で増分更新 |
| マップ | トピック・用語のつながりを力学グラフで表示 |
| フォロー | RSS の新着とひとこと要約、サイトの最近の動き |
| 質問 | ストック全体に質問（関連資料を引いて回答、出典つき） |
| 実績 | レベル、バッジ、ヒートマップ、流入と消化、カバー率 |
| 設定 | AI、Supabase、LifeLog 連携、目標、データの書き出し |

## 10. ロードマップ

- **Phase 1（このリポジトリ）**: 上記すべての MVP。ローカル + Supabase 同期。
- **Phase 2**: サーバー常駐処理（`ls-ingest` 受信時に Edge Function で AI 処理まで完了）、RSS の定期取得（cron）、
  埋め込み（pgvector）による関連検索、Supabase Storage に画像・音声を保存、Realtime 同期。
- **Phase 3（英語）**: 英語記事の精読モード（段落対訳・音読・シャドーイング用の読み上げ速度調整）、
  CEFR レベル判定、単語の発音・例文の自動追加、LifeLog の「朝単語／夜単語」への自動チェック、Studyplus 記録との突合。
- **Phase 4**: Capacitor で iOS ネイティブ化（共有拡張・ウィジェット・通知でのリマインド）。

## 11. セキュリティとプライバシー

- RLS で自分の行だけ読める。取り込みトークンはハッシュのみ保存、いつでも失効可能。
- AI キーは「ブラウザ保存（個人端末用）」か「サーバー保管（`ls-ai`）」を選択。共有端末ではサーバー保管を使う。
- 本文は個人の学習目的でのみ保存（有料記事の再配布はしない）。生成物を外部公開しない前提。
