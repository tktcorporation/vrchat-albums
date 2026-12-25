$ErrorActionPreference='Continue'
Add-Type -Path playwright/win-mouse.cs
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public class K { [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
 public static void Chord(byte a, byte b){ keybd_event(a,0,0,UIntPtr.Zero); keybd_event(b,0,0,UIntPtr.Zero); keybd_event(b,0,2,UIntPtr.Zero); keybd_event(a,0,2,UIntPtr.Zero);} 
 public static void Tap(byte a){ keybd_event(a,0,0,UIntPtr.Zero); keybd_event(a,0,2,UIntPtr.Zero);} }
'@
New-Item -ItemType Directory -Force out | Out-Null
$dir="$env:LOCALAPPDATA\Programs\vrchat-albums"; $data="$env:APPDATA\VRChatAlbums"; $pend="$env:LOCALAPPDATA\vrchat-albums-updater"
function Shot($n){ $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$b.Size); $i.Save("$pwd\out\$n.png") }
function Exe { Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter VRChatAlbums.exe -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Ver { (Exe).VersionInfo.ProductVersion }
function Procs { @(Get-Process VRChatAlbums -ErrorAction SilentlyContinue).Count }
function Install036 {
  Start-Process old\VRChatAlbums-Setup-0.36.0.exe -ArgumentList '/S' -Wait; Start-Sleep 5
  $script:dir=(Exe).DirectoryName; Write-Host "installed $(Ver) at $dir"
  Get-Content "$dir\resources\app-update.yml"
  "provider: generic`nurl: http://127.0.0.1:8099/`nupdaterCacheDirName: vrchat-albums-updater" | Set-Content "$dir\resources\app-update.yml"
}
function Launch($tag) {
  Start-Process (Exe).FullName; $t=Get-Date
  for($i=0;$i -lt 60;$i++){ Start-Sleep 2; if (Get-ChildItem "$pend\pending\*.exe" -ErrorAction SilentlyContinue | Where-Object Name -notlike 'temp*'){ break } }
  Start-Sleep 4; Write-Host "$tag downloaded after $([int]((Get-Date)-$t).TotalSeconds)s:"; Get-ChildItem "$pend\pending" -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Name) $($_.Length)" }
  Shot "$tag-running"; Get-ChildItem $env:APPDATA -Directory | Where-Object Name -like '*rchat*' | ForEach-Object FullName; Get-Content "$data\logs\app.log" -Tail 15 -ErrorAction SilentlyContinue
}
function WaitVer($tag){ for($i=0;$i -lt 45;$i++){ Start-Sleep 2; if((Ver) -like '0.36.1*' -and -not (Get-Process *Setup*,*installer* -ErrorAction SilentlyContinue)){break} }; Write-Host "RESULT $tag version=$(Ver) procs=$(Procs) after $($i*2)s" }
$server=Start-Process node -ArgumentList '-e',"`"const h=require('http'),f=require('fs');h.createServer((q,s)=>{const p='dist/'+decodeURIComponent(q.url.split('?')[0].slice(1));if(!f.existsSync(p)){s.writeHead(404).end();return}const z=f.statSync(p).size;const r=/bytes=(\d+)-(\d*)/.exec(q.headers.range||'');if(r){const a=+r[1],b=r[2]?+r[2]:z-1;s.writeHead(206,{'content-range':'bytes '+a+'-'+b+'/'+z,'content-length':b-a+1});f.createReadStream(p,{start:a,end:b}).pipe(s)}else{s.writeHead(200,{'content-length':z});f.createReadStream(p).pipe(s)}}).listen(8099)`"" -PassThru -NoNewWindow
New-Item -ItemType Directory -Force $data,photos,logs | Out-Null
function Settings($bg){ $v=[regex]::Match((Get-Content src/v2/constants/terms/version.ts -Raw),"'([\d.]+)'").Groups[1].Value
 $j=@{termsAccepted=$true;termsVersion=$v;logFilesDir="$pwd\logs";vrchatPhotoDir="$pwd\photos";migrationNoticeShown=$true;backgroundFileCreateFlag=$bg}|ConvertTo-Json; [IO.File]::WriteAllText("$data\v0-settings.json",$j) }
# A: ふつうに使っている
Settings $false; Install036; Launch 'A'
[K]::Chord(0x12,0x73); Start-Sleep 3; Shot 'A-after-altf4'; WaitVer 'A altf4'
Start-Process (Exe).FullName; Start-Sleep 12; Shot 'A-new'; Write-Host "A relaunch version=$(Ver) procs=$(Procs)"
Get-Process VRChatAlbums -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3
# B: 閉じても動き続ける設定
Remove-Item -Recurse -Force "$pend\pending" -ErrorAction SilentlyContinue
Settings $true; Install036; Launch 'B'
[K]::Chord(0x12,0x73); Start-Sleep 15; Write-Host "B after altf4 version=$(Ver) procs=$(Procs)"; Shot 'B-after-altf4'
# トレイ: Win+B で通知領域へ移り、隠れているアイコンの一覧から右クリックのメニューを開く
[K]::Chord(0x5B,0x42); Start-Sleep 1; Shot 'B-tray0'; [K]::Tap(0x0D); Start-Sleep 2; Shot 'B-tray1'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::RootElement
$all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,(New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button)))
foreach($e in $all){ $n=$e.Current.Name; if($n){ $r=$e.Current.BoundingRectangle; Write-Host "btn '$n' $($r.X),$($r.Y),$($r.Width)x$($r.Height)"; if($n -match 'VRChat'){ $hit=$r } } }
if($hit){ [WinMouse]::RightClick([int]($hit.X+$hit.Width/2),[int]($hit.Y+$hit.Height/2)); Start-Sleep 2; Shot 'B-menu'; [K]::Tap(0x26); Start-Sleep 1; Shot 'B-menu2'; [K]::Tap(0x0D) }
WaitVer 'B tray-quit'; Shot 'B-end'
Get-Content "$data\logs\app.log" -Tail 40 -ErrorAction SilentlyContinue
Stop-Process $server.Id -ErrorAction SilentlyContinue; exit 0
