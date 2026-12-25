param([string]$Out)
Add-Type -AssemblyName System.Drawing
$click=[long]((Get-Content "$Out\node.txt" | Where-Object {$_ -match ' click'} | Select-Object -First 1) -split ' ')[0]
Write-Host "== windows"
Get-Content "$Out\log.txt" | ForEach-Object { $i=$_.IndexOf(' '); $t=([long]$_.Substring(0,$i)-$click)/1000; if($t -gt -3){ "{0,7:N2} {1}" -f $t,$_.Substring($i+1) } }
Write-Host "== trace"
Get-Content "$Out\trace.txt" | Sort-Object | ForEach-Object { $i=$_.IndexOf(' '); $t=([long]$_.Substring(0,$i)-$click)/1000; if($t -gt -1){ $l="{0,7:N2} {1}" -f $t,$_.Substring($i+1); "TR "+$l.Substring(0,[Math]::Min(420,$l.Length)) } }
Write-Host "== applogs"
Get-ChildItem $Out -Recurse -Filter *.log | ForEach-Object { Write-Host "-- $($_.FullName)"; Get-Content $_.FullName -Tail 60 | ForEach-Object { $_.Substring(0,[Math]::Min(260,$_.Length)) } }
$files=Get-ChildItem $Out -Filter *.jpg | Sort-Object Name
$want=@(-0.5)+(0..23|ForEach-Object{0.5+$_*0.75})+(20,22,24,26,28,30,33,36,40,45,50)
$w=300;$h=225;$cols=6;$rows=[Math]::Ceiling($want.Count/$cols)
$sheet=New-Object System.Drawing.Bitmap ($w*$cols),($h*$rows);$g=[System.Drawing.Graphics]::FromImage($sheet);$f=New-Object System.Drawing.Font 'Arial',14
$k=0;foreach($t in $want){$x=$files|Sort-Object {[Math]::Abs([long]$_.BaseName-$click-$t*1000)}|Select-Object -First 1;$b=[System.Drawing.Image]::FromFile($x.FullName);$px=($k%$cols)*$w;$py=[Math]::Floor($k/$cols)*$h;$g.DrawImage($b,$px,$py,$w-4,$h-4);$g.DrawString(("{0:N1}" -f (([long]$x.BaseName-$click)/1000)),$f,[System.Drawing.Brushes]::Red,$px+4,$py+4);$b.Dispose();$k++}
$m=New-Object System.IO.MemoryStream;$enc=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|Where-Object{$_.MimeType -eq 'image/jpeg'};$p=New-Object System.Drawing.Imaging.EncoderParameters 1;$p.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,[long]60);$sheet.Save($m,$enc,$p)
$s=[Convert]::ToBase64String($m.ToArray());for($i=0;$i -lt $s.Length;$i+=3000){Write-Host "B64 $($s.Substring($i,[Math]::Min(3000,$s.Length-$i)))"}
