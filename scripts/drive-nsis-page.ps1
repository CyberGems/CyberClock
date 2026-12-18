param(
  [Parameter(Mandatory=$true)][string]$Exe,
  [Parameter(Mandatory=$true)][string]$InstallDir,
  [ValidateSet('checked','unchecked','keep')][string]$Checkbox = 'keep'
)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class NsisPageWin32 {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct STARTUPINFO {
    public int cb;
    public string lpReserved;
    public string lpDesktop;
    public string lpTitle;
    public int dwX;
    public int dwY;
    public int dwXSize;
    public int dwYSize;
    public int dwXCountChars;
    public int dwYCountChars;
    public int dwFillAttribute;
    public int dwFlags;
    public short wShowWindow;
    public short cbReserved2;
    public IntPtr lpReserved2;
    public IntPtr hStdInput;
    public IntPtr hStdOutput;
    public IntPtr hStdError;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct PROCESS_INFORMATION {
    public IntPtr hProcess;
    public IntPtr hThread;
    public int dwProcessId;
    public int dwThreadId;
  }
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumDesktopWindows(IntPtr desktop, EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
  [DllImport("user32.dll")] private static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern bool GetUserObjectInformationW(IntPtr hObj, int nIndex, StringBuilder pvInfo, int nLength, out int needed);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr devmode, uint flags, uint access, IntPtr sa);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool CloseDesktop(IntPtr desktop);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern uint GetExitCodeProcess(IntPtr handle, out uint code);
  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool TerminateProcess(IntPtr handle, uint code);
  public sealed class LaunchedProcess : IDisposable {
    private IntPtr handle;
    public readonly int Id;
    internal LaunchedProcess(IntPtr hProcess, int id) { handle = hProcess; Id = id; }
    public bool HasExited { get { return WaitForSingleObject(handle, 0) == 0; } }
    public bool WaitForExit(int ms) { return WaitForSingleObject(handle, (uint)ms) == 0; }
    public int ExitCode { get { uint code; GetExitCodeProcess(handle, out code); return (int)code; } }
    public void Kill() { TerminateProcess(handle, 1); }
    public void Dispose() {
      if (handle != IntPtr.Zero) { CloseHandle(handle); handle = IntPtr.Zero; }
    }
  }
  public static string Text(IntPtr hwnd) { var sb = new StringBuilder(512); GetWindowText(hwnd, sb, sb.Capacity); return sb.ToString(); }
  public static string Class(IntPtr hwnd) { var sb = new StringBuilder(256); GetClassName(hwnd, sb, sb.Capacity); return sb.ToString(); }
  public static List<IntPtr> Children(IntPtr parent) {
    var list = new List<IntPtr>();
    EnumChildWindows(parent, (h, l) => { list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  public static string WindowStationName() {
    var sb = new StringBuilder(256);
    int needed;
    if (!GetUserObjectInformationW(GetProcessWindowStation(), 2, sb, sb.Capacity * 2, out needed)) {
      throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    return sb.ToString();
  }
  public static IntPtr CreateIsolatedDesktop(string name) {
    IntPtr desktop = CreateDesktopW(name, IntPtr.Zero, IntPtr.Zero, 0, 0x000F01FF, IntPtr.Zero);
    if (desktop == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
    return desktop;
  }
  public static LaunchedProcess LaunchOnDesktop(string exe, string arguments, string desktopPath) {
    var si = new STARTUPINFO();
    si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
    si.lpDesktop = desktopPath;
    var cmd = new StringBuilder("\"" + exe + "\" " + arguments);
    PROCESS_INFORMATION pi;
    if (!CreateProcessW(null, cmd, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) {
      throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    if (pi.hThread != IntPtr.Zero) CloseHandle(pi.hThread);
    return new LaunchedProcess(pi.hProcess, pi.dwProcessId);
  }
}
"@

$process = $null
$desktop = [IntPtr]::Zero
try {
  # Run the installer on a private desktop so foreground keys or mouse input
  # from another window on the shared desktop cannot advance the page.
  $desktopName = "CyberGemsNsis-$PID-$([Guid]::NewGuid().ToString('N'))"
  $desktop = [NsisPageWin32]::CreateIsolatedDesktop($desktopName)
  $desktopPath = [NsisPageWin32]::WindowStationName() + '\' + $desktopName
  $process = [NsisPageWin32]::LaunchOnDesktop($Exe, "/D=$InstallDir", $desktopPath)
  $deadline = (Get-Date).AddSeconds(15)
  $window = [IntPtr]::Zero
  $checkboxHwnd = [IntPtr]::Zero
  while ((Get-Date) -lt $deadline -and $checkboxHwnd -eq [IntPtr]::Zero) {
    if ($process.HasExited) {
      throw "installer exited before showing the checkbox page with code $($process.ExitCode)"
    }
    $windows = New-Object System.Collections.Generic.List[IntPtr]
    [NsisPageWin32]::EnumDesktopWindows($desktop, { param($h,$l) $owner = 0; [NsisPageWin32]::GetWindowThreadProcessId($h, [ref]$owner) | Out-Null; if ($owner -eq $process.Id -and [NsisPageWin32]::IsWindowVisible($h)) { $windows.Add($h) }; return $true }, [IntPtr]::Zero) | Out-Null
    foreach ($w in $windows) {
      foreach ($c in [NsisPageWin32]::Children($w)) {
        if ([NsisPageWin32]::Class($c) -eq 'Button' -and [NsisPageWin32]::GetDlgCtrlID($c) -ge 1200 -and [NsisPageWin32]::Text($c) -ne '') {
          $window = $w
          $checkboxHwnd = $c
          break
        }
      }
      if ($checkboxHwnd -ne [IntPtr]::Zero) { break }
    }
    if ($checkboxHwnd -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 100 }
  }
  if ($checkboxHwnd -eq [IntPtr]::Zero) { throw 'checkbox control did not appear' }
  $installButton = [IntPtr]::Zero
  $buttonDeadline = (Get-Date).AddSeconds(5)
  while ((Get-Date) -lt $buttonDeadline) {
    $installButton = [NsisPageWin32]::GetDlgItem($window, 1)
    if ($installButton -ne [IntPtr]::Zero -and [NsisPageWin32]::IsWindowEnabled($installButton)) { break }
    Start-Sleep -Milliseconds 50
  }
  if ($installButton -eq [IntPtr]::Zero -or ![NsisPageWin32]::IsWindowEnabled($installButton)) {
    throw 'install button did not become enabled'
  }

  $BM_GETCHECK = 0x00F0
  $BM_CLICK = 0x00F5
  $BM_SETCHECK = 0x00F1
  $WM_COMMAND = 0x0111
  $BST_CHECKED = 1
  $BST_UNCHECKED = 0
  $initial = [int][NsisPageWin32]::SendMessage($checkboxHwnd, $BM_GETCHECK, [IntPtr]::Zero, [IntPtr]::Zero)
  Write-Output "INITIAL=$initial"
  $target = $initial
  if ($Checkbox -eq 'checked') { $target = $BST_CHECKED }
  elseif ($Checkbox -eq 'unchecked') { $target = $BST_UNCHECKED }
  if ($target -ne $initial) {
    [NsisPageWin32]::SendMessage($checkboxHwnd, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    $after = [int][NsisPageWin32]::SendMessage($checkboxHwnd, $BM_GETCHECK, [IntPtr]::Zero, [IntPtr]::Zero)
    if ($after -ne $target) {
      # BM_CLICK can be ignored when another window owns activation on the
      # shared desktop; setting the real control state keeps the test honest.
      [NsisPageWin32]::SendMessage($checkboxHwnd, $BM_SETCHECK, [IntPtr]$target, [IntPtr]::Zero) | Out-Null
      $after = [int][NsisPageWin32]::SendMessage($checkboxHwnd, $BM_GETCHECK, [IntPtr]::Zero, [IntPtr]::Zero)
    }
  } else {
    $after = $initial
  }
  Write-Output "AFTER=$after"

  # Post WM_COMMAND(IDOK/BN_CLICKED) directly so the page advances even when
  # the installer window is not the active foreground window.
  [NsisPageWin32]::PostMessage($window, $WM_COMMAND, [IntPtr]1, $installButton) | Out-Null
  if (!$process.WaitForExit(20000)) { throw 'installer did not exit after clicking Install' }
  Write-Output "EXIT=$($process.ExitCode)"
  if ($process.ExitCode -ne 0) { throw "installer exited $($process.ExitCode)" }
} finally {
  if ($process) {
    if (!$process.HasExited) {
      $process.Kill()
      $process.WaitForExit(5000) | Out-Null
    }
    $process.Dispose()
  }
  if ($desktop -ne [IntPtr]::Zero) {
    [NsisPageWin32]::CloseDesktop($desktop) | Out-Null
  }
}
