# Press CyberClock's tray icon by posting the message Explorer posts.
#
# A native click is the only thing that creates the tray popup (right button) or
# reveals the clock (left button), and UI Automation on the notification-area
# toolbar is unreliable: the shell realizes its icons lazily and one enumeration
# often comes back without the icon. The `tray-icon` crate (behind Tauri's tray)
# owns a hidden `tray_icon_app` window instead, and turns WM_USER_TRAYICON (6002)
# + WM_LBUTTONUP / WM_RBUTTONUP into `TrayIconEvent::Click { button, Up }` — the
# same event the real click produces. Posting that message drives the shipped
# handler without depending on the toolbar's accessibility tree.
#
# Usage: pwsh -NoProfile -File scripts/press-tray-icon.ps1 [-Button Left|Right] [-ProcessName cyberclock]
param(
  [ValidateSet('Left', 'Right')]
  [string]$Button = 'Right',
  [string]$ProcessName = 'cyberclock'
)

Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class CyberClockTray {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetClassName(IntPtr hWnd, StringBuilder buf, int max);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")]
  public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

  public static List<IntPtr> TrayWindows(uint wantedPid) {
    var found = new List<IntPtr>();
    EnumWindows((h, l) => {
      var sb = new StringBuilder(256);
      GetClassName(h, sb, sb.Capacity);
      if (sb.ToString() != "tray_icon_app") return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid == wantedPid) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@

$process = Get-Process -Name $ProcessName -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $process) { throw "no $ProcessName process is running" }

$windows = [CyberClockTray]::TrayWindows([uint32]$process.Id)
if ($windows.Count -eq 0) { throw "no tray_icon_app window belongs to $ProcessName (pid $($process.Id))" }

$WM_USER_TRAYICON = 6002
# The MouseButtonState::Up events are the ones the shipped handlers match.
$buttonMessage = if ($Button -eq 'Left') { 0x0202 } else { 0x0205 }
foreach ($hwnd in $windows) {
  $posted = [CyberClockTray]::PostMessage($hwnd, $WM_USER_TRAYICON, [IntPtr]::Zero, [IntPtr]$buttonMessage)
  if (-not $posted) { throw "PostMessage failed for window $hwnd" }
}
"pressed $($Button.ToLower()) tray icon of $ProcessName (pid $($process.Id), $($windows.Count) window(s))"
