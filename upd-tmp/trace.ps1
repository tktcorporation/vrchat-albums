param([string]$Out,[int]$Seconds)
# プロセスの開始と終了（終了コード付き）を記録する
$re='VRChatAlbums|vrchat|Setup|uninst|Un_|powershell|taskkill|tasklist|cmd\.exe|elevate'
Register-CimIndicationEvent -Query 'SELECT * FROM Win32_ProcessStartTrace' -SourceIdentifier S | Out-Null
Register-CimIndicationEvent -Query 'SELECT * FROM Win32_ProcessStopTrace' -SourceIdentifier E | Out-Null
Add-Content "$Out\trace.txt" "$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) trace on"
$end=(Get-Date).AddSeconds($Seconds)
while((Get-Date) -lt $end){
  $e=Wait-Event -Timeout 1; if(-not $e){continue}
  foreach($x in @(Get-Event)){
    $n=$x.SourceEventArgs.NewEvent; Remove-Event -EventIdentifier $x.EventIdentifier
    if($n.ProcessName -notmatch $re){continue}
    $ms=[DateTimeOffset]::new([DateTime]::FromFileTimeUtc([long]$n.TIME_CREATED)).ToUnixTimeMilliseconds()
    if($x.SourceIdentifier -eq 'S'){ $c=(Get-CimInstance Win32_Process -Filter "ProcessId=$($n.ProcessID)" -ErrorAction SilentlyContinue).CommandLine; Add-Content "$Out\trace.txt" "$ms START $($n.ProcessName)[$($n.ProcessID)] parent=$($n.ParentProcessID) $c" }
    else { Add-Content "$Out\trace.txt" "$ms STOP  $($n.ProcessName)[$($n.ProcessID)] exit=$($n.ExitStatus)" }
  }
}
