# LearnStock: エクスプローラーの右クリック「送る」に「LearnStock に送る」を追加する
#   追加:  powershell -ExecutionPolicy Bypass -File install.ps1
#   削除:  powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
# 管理者権限は不要です（自分のユーザーにだけ入ります）。
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$Dir = Join-Path $env:LOCALAPPDATA 'LearnStock'
$Script = Join-Path $Dir 'send.ps1'
$Link = Join-Path ([Environment]::GetFolderPath('SendTo')) 'LearnStock に送る.lnk'
$RawUrl = 'https://raw.githubusercontent.com/tanakax-y/learnstock/main/tools/windows/send.ps1'

if ($Uninstall) {
  Remove-Item $Link, $Script, (Join-Path $Dir 'token.dat') -Force -ErrorAction SilentlyContinue
  Write-Host '「LearnStock に送る」を削除しました（保存していたトークンも消しました）。'
  exit 0
}

New-Item -ItemType Directory -Force $Dir | Out-Null
$local = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'send.ps1' } else { '' }
if ($local -and (Test-Path $local)) {
  Copy-Item $local $Script -Force
} else {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $RawUrl -OutFile $Script -UseBasicParsing
}

$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($Link)
$sc.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Script`""
$sc.WindowStyle = 7
$sc.Description = '選んだファイルを LearnStock の受信箱へ送ります'
$sc.Save()

Write-Host '追加しました。'
Write-Host 'ファイルを右クリック →「その他のオプションを確認」→「送る」→「LearnStock に送る」で使えます。'
Write-Host '初回だけ、取り込みトークン（lsk_…）を聞かれます。'
