param([string]$Kind)
$ErrorActionPreference='Continue'
$sw=[Diagnostics.Stopwatch]::StartNew()
function L($m){ '{0,8:n2} [{1}] {2}' -f $sw.Elapsed.TotalSeconds,$Kind,$m | Write-Host }
function Procs { @([Diagnostics.Process]::GetProcessesByName('VRChatAlbums')) }
function Main { Procs | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function WaitWindow($sec=60){ $t=$sw.Elapsed.TotalSeconds; while($sw.Elapsed.TotalSeconds-$t -lt $sec){ $m=Main; if($m){return $m}; Start-Sleep -Milliseconds 30 }; L 'NO WINDOW'; return $null }
function CloseApp { $m=Main; if($m){ [void]$m.CloseMainWindow() }; $t=$sw.Elapsed.TotalSeconds; while((Procs).Count -gt 0 -and $sw.Elapsed.TotalSeconds-$t -lt 20){ Start-Sleep -Milliseconds 10 }; if((Procs).Count){ L 'force stop'; Procs | Stop-Process -Force } }
function Ver($p){ if(Test-Path $p){ (Get-Item $p).VersionInfo.FileVersion } else { 'missing' } }
function Alive($id){ [bool](Get-Process -Id $id -ErrorAction SilentlyContinue) }
# 実行ファイルが無い時間を細かく測る
function WatchSwap($exe,$want,$sec=60){
  $t0=$sw.Elapsed.TotalMilliseconds; $missFrom=$null; $miss=0
  while($sw.Elapsed.TotalMilliseconds-$t0 -lt $sec*1000){
    if([IO.File]::Exists($exe)){ if($missFrom){ $miss+=$sw.Elapsed.TotalMilliseconds-$missFrom; $missFrom=$null }
      try{ $v=[Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion }catch{ $v='' }
      if($v -like "$want*"){ return @{ms=[int]($sw.Elapsed.TotalMilliseconds-$t0);missing=[int]$miss} } }
    elseif(-not $missFrom){ $missFrom=$sw.Elapsed.TotalMilliseconds }
  }
  return @{ms=-1;missing=[int]$miss}
}
$lad=$env:LOCALAPPDATA
$old='900.0.0'; $new='900.0.1'
if($Kind -eq 'nsis'){
  $dir="$lad\Programs\vrchat-albums"; $exe="$dir\VRChatAlbums.exe"
  $so=(Get-ChildItem out\nsis-old\*.exe)[0].FullName; $sn=(Get-ChildItem out\nsis-new\*.exe)[0].FullName
  $sn2="$env:TEMP\pending-setup.exe"; Copy-Item $sn $sn2
  function Fresh { CloseApp; $p=Start-Process $so '/S' -PassThru -Wait; L "installed $(Ver $exe)"; Remove-Item -Recurse -Force "$dir.next","$dir.old" -ErrorAction SilentlyContinue }
  function Stage { $t=$sw.Elapsed.TotalSeconds; $p=Start-Process $sn2 '/S --stage-update' -PassThru -Wait -WorkingDirectory $env:TEMP; L ('stage exit={0} took {1:n1}s next={2} files={3}' -f $p.ExitCode,($sw.Elapsed.TotalSeconds-$t),(Ver "$dir.next\VRChatAlbums.exe"),(Get-ChildItem -Recurse -File "$dir.next").Count) }
  Fresh; L ('size {0:n0} MB' -f ((Get-ChildItem -Recurse $dir|Measure-Object Length -Sum).Sum/1MB))
  $t=$sw.Elapsed.TotalSeconds; Start-Process $exe; $m=WaitWindow; L ('plain start to window {0:n1}s' -f ($sw.Elapsed.TotalSeconds-$t)); Start-Sleep 5
  Stage; L "app alive after stage: $(Alive $m.Id)"
  # A: 閉じるだけ
  $c=Start-Process $sn2 "/S --commit-update --wait-pid=$($m.Id)" -PassThru -WorkingDirectory $env:TEMP; $tc=$sw.Elapsed.TotalSeconds
  CloseApp; L ('app gone {0:n2}s after commit spawned' -f ($sw.Elapsed.TotalSeconds-$tc)); $r=WatchSwap $exe $new; L "A close: swapped $($r.ms)ms after app gone, exe missing $($r.missing)ms"; $c.WaitForExit(); L "commit exit=$($c.ExitCode) old exists=$(Test-Path "$dir.old") reg=$((Get-ChildItem HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall|Get-ItemProperty|Where-Object DisplayName -match VRChat).DisplayVersion)"
  $t=$sw.Elapsed.TotalSeconds; Start-Process $exe; $m=WaitWindow; L ('first start of new {0:n1}s' -f ($sw.Elapsed.TotalSeconds-$t)); Start-Sleep 3
  # A2: アプリが終わってから起動（本番と同じ順）
  Fresh; Stage; Start-Process $exe; $m=WaitWindow; Start-Sleep 5; CloseApp; $c=Start-Process $sn2 "/S --commit-update --wait-pid=$($m.Id)" -PassThru -WorkingDirectory $env:TEMP; $r=WatchSwap $exe $new; L "A2 spawn after exit: swapped $($r.ms)ms, exe missing $($r.missing)ms"; $c.WaitForExit()
  # B: 開き直しまで
  Fresh; Stage; Start-Process $exe; $m=WaitWindow; Start-Sleep 5; $t=$sw.Elapsed.TotalSeconds; $c=Start-Process $sn2 "/S --commit-update --relaunch --wait-pid=$($m.Id)" -PassThru -WorkingDirectory $env:TEMP; CloseApp; $tg=$sw.Elapsed.TotalSeconds; $m=WaitWindow; L ('B relaunch: window {0:n1}s after close request, {1:n1}s after gone, ver={2}' -f ($sw.Elapsed.TotalSeconds-$t),($sw.Elapsed.TotalSeconds-$tg),(Ver $exe)); $c.WaitForExit(); Start-Sleep 3
  # C: 閉じてすぐ開き直す
  foreach($d in 0,100,200,300,500,800,1200,2000){
    Fresh; Stage; Start-Process $exe; $m=WaitWindow; Start-Sleep 4; CloseApp
    $c=Start-Process $sn2 "/S --commit-update --wait-pid=$($m.Id)" -PassThru -WorkingDirectory $env:TEMP; Start-Sleep -Milliseconds $d
    $err=''; try{ Start-Process $exe -ErrorAction Stop }catch{ $err=$_.Exception.Message }
    $m=WaitWindow 20; $c.WaitForExit(); Start-Sleep 5
    L "C reopen +${d}ms: err='$err' alive=$(if($m){Alive $m.Id}else{'none'}) exe=$(Ver $exe) next=$(Test-Path "$dir.next") commit=$($c.ExitCode) running=$(if($m){(Get-Process -Id $m.Id -EA 0).MainModule.FileVersionInfo.FileVersion})"
  }
  CloseApp
}
if($Kind -eq 'squirrel'){
  $setup=(Get-ChildItem out\sq-old -Recurse -Filter *.exe)[0].FullName; Get-ChildItem out\sq-new,out\sq-old | ForEach-Object { L "$($_.Name) $([int]($_.Length/1MB))MB" }
  $t=$sw.Elapsed.TotalSeconds; Start-Process $setup '--silent' -Wait; L ('setup {0:n1}s' -f ($sw.Elapsed.TotalSeconds-$t)); Start-Sleep 5
  $root=(Get-ChildItem $lad -Directory | Where-Object { Test-Path "$($_.FullName)\Update.exe" } | Select-Object -First 1).FullName; L "root $root : $((Get-ChildItem $root).Name -join ',')"
  $stub="$root\VRChatAlbums.exe"; if(-not (Main)){ Start-Process $stub }; $m=WaitWindow; Start-Sleep 5
  $t=$sw.Elapsed.TotalSeconds; $p=Start-Process "$root\Update.exe" "--update=$((Resolve-Path out\sq-new).Path)" -PassThru -Wait; L ('background update exit={0} {1:n1}s app alive={2} dirs={3}' -f $p.ExitCode,($sw.Elapsed.TotalSeconds-$t),(Alive $m.Id),((Get-ChildItem $root).Name -join ','))
  CloseApp; $t=$sw.Elapsed.TotalSeconds; Start-Process $stub; $m=WaitWindow; L ('next start {0:n1}s from {1}' -f ($sw.Elapsed.TotalSeconds-$t),$m.MainModule.FileName); CloseApp
}
if($Kind -eq 'velopack'){
  Get-ChildItem out\velo-new | ForEach-Object { L "$($_.Name) $([int]($_.Length/1MB))MB" }
  $setup=(Get-ChildItem out\velo-old\*Setup.exe)[0].FullName
  $t=$sw.Elapsed.TotalSeconds; Start-Process $setup '--silent' -Wait; L ('setup {0:n1}s' -f ($sw.Elapsed.TotalSeconds-$t)); Start-Sleep 3
  $root="$lad\VRChatAlbums"; L "root: $((Get-ChildItem $root).Name -join ',')"; $exe="$root\current\VRChatAlbums.exe"; $stub="$root\VRChatAlbums.exe"
  if(-not (Main)){ Start-Process $stub }; $m=WaitWindow; Start-Sleep 5; CloseApp
  $pkg=(Get-ChildItem out\velo-new\*full.nupkg)[0].FullName; Copy-Item $pkg "$root\packages\"; $pkg="$root\packages\$([IO.Path]::GetFileName($pkg))"
  $p=Start-Process "$root\Update.exe" "--silent apply --norestart --package `"$pkg`"" -PassThru; $r=WatchSwap $exe $new; $p.WaitForExit(); L "apply while closed: swapped $($r.ms)ms, exe missing $($r.missing)ms exit=$($p.ExitCode)"
  $t=$sw.Elapsed.TotalSeconds; Start-Process $stub; $m=WaitWindow; L ('next start {0:n1}s ver={1}' -f ($sw.Elapsed.TotalSeconds-$t),(Ver $exe)); Start-Sleep 5
  $p=Start-Process "$root\Update.exe" "--silent apply --norestart --package `"$pkg`"" -PassThru -Wait; L "apply while running: exit=$($p.ExitCode) app alive=$(Alive $m.Id)"; CloseApp
  Get-ChildItem "$root" -Recurse -Filter *.log | ForEach-Object { Get-Content $_.FullName -Tail 60 }
}
L 'done'
