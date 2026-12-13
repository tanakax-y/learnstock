# LearnStock に送るための小道具

どちらも送り先は Supabase の Edge Function `ls-ingest` で、LearnStock の「設定 → 共有・取り込み」で発行した**取り込みトークン**（`lsk_…`）を使います。
リポジトリにはトークンは入っていません（それぞれの PC に保存します）。

## chrome-extension/ — Chrome の右クリック
- ページ（本文ごと）・選んだ文章（「抜粋」として別の資料）・リンク先を送ります。ツールバーのボタンでもページを送れます。
- 導入: アプリの設定画面から ZIP をダウンロード（`app/downloads/learnstock-chrome.zip`。GitHub Actions が公開時に作ります）→ 展開 →
  `chrome://extensions` → デベロッパー モード → 「パッケージ化されていない拡張機能を読み込む」。
- トークンと送り先は拡張機能のオプション画面で設定（`chrome.storage.local`。同期しません）。

## windows/ — エクスプローラーの「送る」
- `install.ps1` が `send.ps1` を `%LOCALAPPDATA%\LearnStock\` に置き、右クリックの項目（`HKCU\Software\Classes\*\shell\LearnStock`。Shift＋右クリックで直接出る）と「送る」フォルダのショートカットを作ります（管理者権限不要）。
- Windows 11 の短い右クリックメニューに出すには署名付きのパッケージが必要なため、ここでは対応していません。
- 文字のファイル（.md .txt .html .vtt .srt .csv .json など、2.5MB まで）を送ります。UTF-8 でなければ Shift_JIS として読みます。
- トークンは初回に聞き、DPAPI で暗号化して `%LOCALAPPDATA%\LearnStock\token.dat` に保存。無効と言われたら消して次回聞き直します。
- 削除: `powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall`
