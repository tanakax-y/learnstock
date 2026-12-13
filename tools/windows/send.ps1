# LearnStock: エクスプローラーの「送る」から、選んだファイルを LearnStock の受信箱へ送る
# 使い方: install.ps1 で「送る」メニューに登録されます。直接なら  powershell -File send.ps1 <ファイル>...
# トークンは初回に聞き、この PC のユーザーだけが読める形（Windows の DPAPI で暗号化）で保存します。
#   %LOCALAPPDATA%\LearnStock\token.dat   （消すと次回また聞きます）

$ErrorActionPreference = 'Stop'
$IngestUrl = 'https://aowozgaddvxfrmxvhdms.supabase.co/functions/v1/ls-ingest'
$Dir = Join-Path $env:LOCALAPPDATA 'LearnStock'
$TokenFile = Join-Path $Dir 'token.dat'
$TextExt = @('.md', '.markdown', '.txt', '.text', '.html', '.htm', '.csv', '.tsv', '.json', '.vtt', '.srt', '.log', '.xml', '.rst', '.org')

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName Microsoft.VisualBasic
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Show-Msg([string]$text, [string]$icon = 'Information') {
  [void][System.Windows.Forms.MessageBox]::Show($text, 'LearnStock に送る', 'OK', $icon)
}

function Get-Token {
  if (Test-Path $TokenFile) {
    try {
      $sec = Get-Content $TokenFile -Raw | ConvertTo-SecureString
      return [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
    } catch { Remove-Item $TokenFile -Force }
  }
  $t = [Microsoft.VisualBasic.Interaction]::InputBox("LearnStock の「設定 → 共有・取り込み」で発行した取り込みトークン（lsk_ で始まる文字列）を貼り付けてください。`n`nこの PC に暗号化して保存し、次回からは聞きません。", 'LearnStock に送る（初回の設定）', '').Trim()
  if ($t -notmatch '^lsk_[0-9a-f]{48}$') {
    if ($t) { Show-Msg 'トークンの形が違います（lsk_ と 48 文字の英数字）。もう一度やり直してください。' 'Warning' }
    exit 1
  }
  New-Item -ItemType Directory -Force $Dir | Out-Null
  ConvertTo-SecureString $t -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $TokenFile
  return $t
}

# UTF-8 として読めなければ Shift_JIS として読む
function Read-TextFile([string]$path) {
  $bytes = [IO.File]::ReadAllBytes($path)
  try { $s = (New-Object Text.UTF8Encoding($false, $true)).GetString($bytes) }
  catch { $s = [Text.Encoding]::GetEncoding(932).GetString($bytes) }
  return $s.TrimStart([char]0xFEFF)
}

function Send-One([string]$path, [string]$token) {
  $ext = [IO.Path]::GetExtension($path).ToLower()
  $name = [IO.Path]::GetFileNameWithoutExtension($path)
  if ($TextExt -notcontains $ext) { return "× $([IO.Path]::GetFileName($path))：この種類（$ext）は送れません。LearnStock の「追加 → ファイルを選ぶ」を使ってください" }
  if ((Get-Item $path).Length -gt 2.5MB) { return "× $([IO.Path]::GetFileName($path))：大きすぎます（2.5MB まで）" }

  $content = Read-TextFile $path
  $body = @{ via = 'import'; source = 'PC のファイル' }
  if ($ext -in '.html', '.htm') {
    $body.html = $content
  } else {
    $body.text = $content
    $h = [regex]::Match($content, '(?m)^#\s+(.+)$')
    $body.title = if ($h.Success) { $h.Groups[1].Value.Trim() } else { $name }
  }
  if ($name -match '文字起こし|transcript' -or $ext -in '.vtt', '.srt') { $body.kind = 'transcript' }

  $json = $body | ConvertTo-Json -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  try {
    $r = Invoke-RestMethod -Uri $IngestUrl -Method Post -Body $bytes -ContentType 'application/json; charset=utf-8' -Headers @{ 'x-ingest-token' = $token }
    if ($r.duplicate) { return "○ $([IO.Path]::GetFileName($path))（すでにあったので本文を更新）" }
    return "○ $([IO.Path]::GetFileName($path))"
  } catch {
    $msg = $_.ErrorDetails.Message
    if (-not $msg -and $_.Exception.Response) {
      try { $msg = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream(), [Text.Encoding]::UTF8)).ReadToEnd() } catch {}
    }
    try { $msg = ($msg | ConvertFrom-Json).error } catch {}
    if (-not $msg) { $msg = $_.Exception.Message }
    if ($msg -match 'トークン') { Remove-Item $TokenFile -Force -ErrorAction SilentlyContinue; $msg += '（保存していたトークンを消しました。次回もう一度貼り付けてください）' }
    return "× $([IO.Path]::GetFileName($path))：$msg"
  }
}

$files = @($args | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) })
if ($files.Count -eq 0) { Show-Msg 'ファイルを右クリック →「送る」→「LearnStock に送る」で使います。'; exit 0 }
$token = Get-Token
$results = foreach ($f in $files) { Send-One $f $token }
$ok = @($results | Where-Object { $_ -like '○*' }).Count
$head = if ($ok -eq $files.Count) { "LearnStock の受信箱に送りました（$ok 件）。" } else { "$($files.Count) 件中 $ok 件を送りました。" }
Show-Msg ($head + "`n`n" + ($results -join "`n")) $(if ($ok -eq $files.Count) { 'Information' } else { 'Warning' })
