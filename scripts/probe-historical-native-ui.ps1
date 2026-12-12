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
function Find-Control([string[]]$Names,[string]$Kind,[bool]$NativeDialog=$false) {
    $appProcess.Refresh()
    $controlType = switch ($Kind) {
        'Button' { [System.Windows.Automation.ControlType]::Button }
        'TabItem' { [System.Windows.Automation.ControlType]::TabItem }
        default { throw 'Unsupported accessible control type' }
    }
    $p = [System.Windows.Automation.PropertyCondition]::new($ae::ProcessIdProperty,$appProcess.Id)
    $windows = if ($NativeDialog) {
        $ae::RootElement.FindAll($children,$p) | Where-Object { $_.Current.ClassName -eq '#32770' }
    } else {
        $ae::FromHandle($appProcess.MainWindowHandle)
    }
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
    if (-not (Test-Path -LiteralPath $profile -PathType Container)) { throw 'Portable profile not created' }
    $steps.Add('ordinary-launch')
    $stage = 'settings'
    Click-Named @('Configurações','Settings')
    Click-Named @('Extensões','Extensions') 'TabItem'
    $steps.Add('extensions-tab')
    $stage = 'file-picker'
    Click-Named @('Instalar ou atualizar','Install or update')
    $cancel = Wait-Until { Find-Control @('Cancel','Cancelar') 'Button' $true } 'native file dialog cancel'
    Invoke-Control $cancel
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
