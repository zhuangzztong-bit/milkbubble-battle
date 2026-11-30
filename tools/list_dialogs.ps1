Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class W {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lp);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
$rows = New-Object System.Collections.ArrayList
$cb = [W+EnumProc]{
  param($h,$l)
  $sb = New-Object System.Text.StringBuilder 256
  [void][W]::GetWindowText($h,$sb,256)
  $t = $sb.ToString()
  $cb2 = New-Object System.Text.StringBuilder 256
  [void][W]::GetClassName($h,$cb2,256)
  $c = $cb2.ToString()
  [uint32]$pid = 0
  [void][W]::GetWindowThreadProcessId($h,[ref]$pid)
  if($c -eq '#32770' -or $t -match '打开|Open|另存|Select|上传'){
    [void]$rows.Add([pscustomobject]@{H=$h;Class=$c;Title=$t;Pid=$pid;Visible=[W]::IsWindowVisible($h)})
  }
  return $true
}
[void][W]::EnumWindows($cb,[IntPtr]::Zero)
$rows | Format-Table -AutoSize | Out-String -Width 200
