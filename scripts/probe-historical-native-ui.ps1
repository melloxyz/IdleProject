# Disposable hosted feasibility probe, NOT historical security acceptance evidence.
# Uses the actual published Portable executable and the Windows accessibility API.
param([Parameter(Mandatory)][string]$Artifact,[Parameter(Mandatory)][string]$Manifest,
      [Parameter(Mandatory)][string]$Report)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'melloxyz/IdleProject' -or $env:RUNNER_OS -ne 'Windows' -or
    $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_EVENT_NAME -ne 'pull_request') {
    throw 'Hosted Windows PR runner required'
}
$tag = 'v0.4.34'
$commit = '619781e1178fb266033c119c04fff99a7f80a05c'
if ((git rev-parse "refs/tags/$tag^{commit}") -ne $commit -or $LASTEXITCODE -ne 0) { throw 'Baseline identity mismatch' }
if ((git status --porcelain --untracked-files=all) -or $LASTEXITCODE -ne 0) { throw 'Clean source required' }
node scripts/release-trust.mjs verify $Artifact $Manifest $tag $commit
if ($LASTEXITCODE -ne 0) { throw 'Baseline attestation failed' }
$hash = (Get-FileHash -LiteralPath $Artifact -Algorithm SHA256).Hash.ToLowerInvariant()
if (Get-Process -Name IdleProject -ErrorAction SilentlyContinue) { throw 'Existing app process' }
$root = Join-Path $env:RUNNER_TEMP ('ip-ui-pilot-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
$exe = Join-Path $root 'IdleProject-0.4.34-portable-x64.exe'
Copy-Item -LiteralPath $Artifact -Destination $exe
if ((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -ne $hash) { throw 'Staged artifact mismatch' }
$profile = Join-Path $root 'IdleProject-data'
$stage = 'initialize'
$launcher = $null
$appProcess = $null
$steps = [System.Collections.Generic.List[string]]::new()
function Wait-Until([scriptblock]$Probe,[string]$Label,[int]$Seconds=30) {
    $until = [datetime]::UtcNow.AddSeconds($Seconds)
    do {
        $value = & $Probe
        if ($null -ne $value -and $value -ne $false) { return $value }
        Start-Sleep -Milliseconds 250
    } while ([datetime]::UtcNow -lt $until)
    throw "Timeout: $Label"
}
function Find-Control([string[]]$Names,[string]$Kind) {
    $appProcess.Refresh()
    $controlType = switch ($Kind) {
        'Button' { [System.Windows.Automation.ControlType]::Button }
        'TabItem' { [System.Windows.Automation.ControlType]::TabItem }
        default { throw 'Unsupported accessible control type' }
    }
    $windows = @($ae::FromHandle($mainWindow))
    $matches = @()
    foreach ($window in $windows) {
        foreach ($name in $Names) {
            $condition = [System.Windows.Automation.AndCondition]::new(
                [System.Windows.Automation.PropertyCondition]::new($ae::NameProperty,$name),
                [System.Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty,$controlType))
            $found = $window.FindAll($desc,$condition)
            foreach ($control in $found) {
                if ($control.Current.IsEnabled -and -not $control.Current.IsOffscreen) { $matches += $control }
            }
        }
    }
    if ($matches.Count -eq 1) { return $matches[0] }
    return $null
}
function Invoke-Control($Control) {
    $pattern = $null
    if ($Control.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)) { $pattern.Invoke(); return }
    if ($Control.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)) { $pattern.Select(); return }
    throw 'Accessible control has no supported activation pattern'
}
function Click-Named([string[]]$Names,[string]$Kind='Button') {
    $control = Wait-Until { Find-Control $Names $Kind } 'accessible control'
    Invoke-Control $control
}
try {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public static class HistoricalNativeDialog {
 public delegate bool EnumCallback(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumCallback f, IntPtr l);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint command);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 static bool Owned(IntPtr h,IntPtr owner,uint p) {
  uint a,b; GetWindowThreadProcessId(h,out a); GetWindowThreadProcessId(owner,out b);
  var s=new StringBuilder(256); GetClassName(h,s,256);
  return a==p && b==p && GetWindow(h,4)==owner && s.ToString()=="#32770" && IsWindowVisible(h);
 }
 public static IntPtr[] Find(IntPtr owner,uint p) {
  var list=new List<IntPtr>();
  EnumWindows(delegate(IntPtr h,IntPtr l){if(Owned(h,owner,p))list.Add(h);return true;},IntPtr.Zero);
  return list.ToArray();
 }
 public static bool Dismiss(IntPtr h,IntPtr owner,uint p) {
  return Owned(h,owner,p) && PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero);
 }
}
"@
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    $ae = [System.Windows.Automation.AutomationElement]
    $desc = [System.Windows.Automation.TreeScope]::Descendants
    $children = [System.Windows.Automation.TreeScope]::Children
    # Only the runner and its own disposable process are touched.
    # No verification, remote debugging, inspector, or certificate bypass flags.
    foreach ($item in @(Get-ChildItem Env:)) {
        if ($item.Name -match '^(IDLEPROJECT_|ELECTRON_|PORTABLE_EXECUTABLE_DIR$|NODE_OPTIONS$|GH_TOKEN$|GITHUB_TOKEN$|ACTIONS_ID_TOKEN_REQUEST_TOKEN$|ACTIONS_ID_TOKEN_REQUEST_URL$|ACTIONS_RUNTIME_TOKEN$|SYSTEM_ACCESSTOKEN$)') {
            Remove-Item -LiteralPath ("Env:" + $item.Name)
        }
    }
    $stage = 'launch'
    $launcher = Start-Process -FilePath $exe -WorkingDirectory $root -ArgumentList '--force-renderer-accessibility' -PassThru
    $appProcess = Wait-Until {
        $found = @(Get-Process -Name IdleProject -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
        if ($found.Count -eq 1) { $found[0] }
    } 'native window' 90
    $mainWindow = $appProcess.MainWindowHandle
    $null = $appProcess.Handle
    $null = $launcher.Handle
    if (-not (Test-Path -LiteralPath $profile -PathType Container)) { throw 'Portable profile not created' }
    $steps.Add('ordinary-launch')
    $stage = 'settings'
    Click-Named @('Configurações','Settings')
    Click-Named @('Extensões','Extensions') 'TabItem'
    $steps.Add('extensions-tab')
    $stage = 'file-picker'
    Click-Named @('Instalar ou atualizar','Install or update')
    $dialog = Wait-Until {
        $dialogs = @([HistoricalNativeDialog]::Find($mainWindow,$appProcess.Id))
        if ($dialogs.Count -eq 1) { $dialogs[0] }
    } 'owned native file dialog'
    if (-not [HistoricalNativeDialog]::Dismiss($dialog,$mainWindow,$appProcess.Id)) { throw 'Owned dialog close failed' }
    $null = Wait-Until { -not [HistoricalNativeDialog]::IsWindow($dialog) } 'native dialog closed'
    $null = Wait-Until { Find-Control @('Instalar ou atualizar','Install or update') 'Button' } 'extension UI after cancel'
    $steps.Add('native-picker-cancel')
    $stage = 'shutdown'
    if (-not $appProcess.CloseMainWindow()) { throw 'Normal window close failed' }
    if (-not $appProcess.WaitForExit(30000) -or $appProcess.ExitCode -ne 0) { throw 'App did not shut down normally' }
    if (-not $launcher.WaitForExit(30000) -or $launcher.ExitCode -ne 0) { throw 'Launcher did not shut down normally' }
    $null = Wait-Until { -not (Get-Process -Name IdleProject -ErrorAction SilentlyContinue) } 'all app processes exited'
    $steps.Add('graceful-shutdown')
    if ((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -ne $hash -or
        (Get-FileHash -LiteralPath $Artifact).Hash.ToLowerInvariant() -ne $hash) { throw 'Artifact changed' }
    $stage = 'complete'
} finally {
    # This is intentionally a different suite; it cannot satisfy any release gate.
    $result = [ordered]@{schemaVersion=1; suite='historical-native-ui-feasibility'; status=$(if($stage -eq 'complete'){'pass'}else{'failed'}); stage=$stage; baselineVersion=$tag.Substring(1); baselineCommit=$commit; baselineSha256=$hash; probeSourceCommit=(git rev-parse HEAD); platform='win32'; arch='x64'; target='win-portable'; completed=@($steps.ToArray()); notRun=@('remove-session-transition','revocation-transition','candidate-upgrade')}
    $result | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $Report -Encoding utf8
    Write-Output "Historical native UI feasibility stage: $stage"
    # Failure leaves disposable runner files/processes for VM teardown; no kill of unrelated processes.
}
