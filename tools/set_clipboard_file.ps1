param([string]$Path = 'D:\creator\milkbubble-v2\milkbubble-v2-deploy.zip')
Add-Type -AssemblyName System.Windows.Forms
$col = New-Object System.Collections.Specialized.StringCollection
[void]$col.Add($Path)
[System.Windows.Forms.Clipboard]::SetFileDropList($col)
Start-Sleep -Milliseconds 300
$got = [System.Windows.Forms.Clipboard]::GetFileDropList()
if ($got.Count -gt 0) { "clipboard OK: " + $got[0] } else { "clipboard EMPTY" }
