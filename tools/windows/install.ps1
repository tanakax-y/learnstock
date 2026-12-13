# LearnStock: エクスプローラーの右クリックに「LearnStock に送る」を追加する
#   ・Shift＋右クリック（または「その他のオプションを確認」）のいちばん上の段に直接
#   ・「送る」メニューの中にも（複数ファイルをまとめて送るとき用）
#   追加:  powershell -ExecutionPolicy Bypass -File install.ps1
#   削除:  powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
# 管理者権限は不要です（自分のユーザーにだけ入ります）。
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$Dir = Join-Path $env:LOCALAPPDATA 'LearnStock'
$Script = Join-Path $Dir 'send.ps1'
$Link = Join-Path ([Environment]::GetFolderPath('SendTo')) 'LearnStock に送る.lnk'
$RegKey = 'Software\Classes\*\shell\LearnStock'
$RawUrl = 'https://raw.githubusercontent.com/tanakax-y/learnstock/main/tools/windows/send.ps1'

if ($Uninstall) {
  Remove-Item $Link, $Script, (Join-Path $Dir 'token.dat') -Force -ErrorAction SilentlyContinue
  [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($RegKey, $false)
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

# 右クリックの項目（全ファイル。送れない種類は send.ps1 が案内します）
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($RegKey)
$k.SetValue('MUIVerb', 'LearnStock に送る')
$k.SetValue('Icon', $ps)
$k.CreateSubKey('command').SetValue('', "`"$ps`" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Script`" `"%1`"")
$k.Close()

Write-Host '追加しました。'
Write-Host 'ファイルを Shift＋右クリック →「LearnStock に送る」で使えます（右クリック →「その他のオプションを確認」の中にもあります）。'
Write-Host '複数のファイルをまとめて送るときは「送る」→「LearnStock に送る」を使ってください。'
Write-Host '初回だけ、取り込みトークン（lsk_…）を聞かれます。'
