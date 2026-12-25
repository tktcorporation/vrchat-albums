param([string]$Out,[int]$Seconds)
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @"
using System;using System.Text;using System.Runtime.InteropServices;using System.Collections.Generic;
public class W{delegate bool P(IntPtr h,IntPtr l);[DllImport("user32.dll")]static extern bool EnumWindows(P p,IntPtr l);[DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder s,int n);[DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);[DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out R r);struct R{public int l,t,r,b;}
public static string List(){var o=new List<string>();EnumWindows((h,l)=>{if(!IsWindowVisible(h))return true;R r;GetWindowRect(h,out r);if(r.r-r.l<50||r.b-r.t<20)return true;uint p;GetWindowThreadProcessId(h,out p);var s=new StringBuilder(200);GetWindowText(h,s,200);string n="?";try{n=System.Diagnostics.Process.GetProcessById((int)p).ProcessName;}catch{}o.Add(n+"["+p+"]'"+s+"' "+(r.r-r.l)+"x"+(r.b-r.t));return true;},IntPtr.Zero);return string.Join(" | ",o);}}
"@
$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$last=''; $end=(Get-Date).AddSeconds($Seconds); $n=0
while((Get-Date) -lt $end){
  $ms=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $w=[W]::List(); $ps=(Get-Process | Where-Object {$_.ProcessName -match 'VRChatAlbums|vrchat|Setup|old-uninst|Un_A'} | ForEach-Object {"$($_.ProcessName)[$($_.Id)]"}) -join ' '
  $s="W: $w  P: $ps"
  if($s -ne $last){ Add-Content "$Out\log.txt" "$ms $s"; $last=$s }
  $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp)
  try{$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);$bmp.Save("$Out\$ms.jpg",[System.Drawing.Imaging.ImageFormat]::Jpeg)}catch{}
  $g.Dispose();$bmp.Dispose(); Start-Sleep -Milliseconds 120
}
