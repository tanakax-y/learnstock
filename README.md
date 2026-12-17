# LearnStock（まなびストック）

読みきれない記事・動画・調査レポートを「ストック」し、AI が **要約・用語・クイズ・つながり・年表** に整理して、
すきま時間の復習と達成感で「学んだこと／まだのこと」を見える化する、自分専用の学習アプリ（Web / iPhone 対応の PWA）。

公開版: https://tanakax-y.github.io/learnstock/ （`app/` を GitHub Actions で GitHub Pages に公開。main に push すると更新されます）

## できること

| 画面 | 内容 |
|---|---|
| 今日 | 今日の3本・復習の数・目標リング・連続日数・レベル・12週の足あと |
| サクッと | スマホ向け。要約をスワイプで読む／5問クイズ／3語の単語カード |
| 受信箱・ライブラリ | 共有で届いた資料、未読・あとで・状態・トピック・出典で絞り込み |
| 資料 | 要約（ひとこと／3分／詳しく）・本文・用語・クイズ・関連資料とトピックの年表・メモ・AI で作る |
| 復習 | 間隔反復（忘れかけた頃に出題）。4択・穴埋め・正誤・一問一答・用語・英単語 |
| 英会話フレーズ | ビジネス英会話（はじめまして・雑談・会議・意見・深い議論・交渉・依頼・オンライン・プレゼン・フォロー）のフレーズカード。毎日数個を AI が作成（未接続なら初期セット約70個から）、日→英／英→日／ミックスで間隔反復。読み上げ（ふつう・ゆっくり）と、話して発音を確かめる音声認識つき |
| ワード | 概念・フレームワーク・用語・英単語を背景つきで蓄積。関連語の図、記事ごとの使われ方の履歴 |
| トピック | 分野の木とカバー率。トピックの「流れ」（時系列の進化・いま・論点・不足している観点） |
| つながりマップ | トピック・用語・資料のネットワーク図 |
| フォロー | サイトの RSS を登録し、新着をひとことで把握 → ストック |
| 質問 | 集めた資料をもとに出典つきで答える |
| 実績 | XP・レベル・バッジ・26週の足あと・流入と消化・トピック別カバー率・週次ふりかえり |
| AI で作る | 一枚もの・2人の掛け合いポッドキャスト・深掘り解説・図解画像 |

取り込み: URL／本文の貼り付け／ファイル（HTML・MD・TXT・VTT・SRT）／iPhone 共有シート／ブックマークレット／Gmail 転送／Google Drive フォルダ。
AI: Claude・ChatGPT・Gemini（端末にキー、または Supabase のサーバー経由）。
連携: Supabase で端末間同期、LifeLog（tb_daily_values）への学習ログ書き込み、LifeDash 用の日次集計ビュー。

## フォルダ

```
app/                 そのまま公開できる PWA（ビルド不要）
  index.html, manifest.webmanifest, sw.js, css/, icons/
  js/                ストア・同期・AI・学習ロジック
  js/views/          画面
  integrations/      Gmail / Drive 用 Apps Script
supabase/
  migrations/        ls_* テーブル・RLS・ls_daily_stats
  functions/         ls-ingest / ls-fetch / ls-ai
docs/DESIGN.md       設計
docs/SETUP.md        セットアップ手順
serve.ps1            ローカル確認用の静的サーバー
```

## はじめ方

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

http://localhost:8787/ を開いて「サンプルを入れて試す」。本番の準備は [docs/SETUP.md](docs/SETUP.md)。
