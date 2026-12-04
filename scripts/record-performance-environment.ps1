param([Parameter(Mandatory=$true)][ValidateSet('short','sustained','renderer-profile','companion-sustained')][string]$Scenario)
$ErrorActionPreference = 'Stop'
$os = Get-CimInstance Win32_OperatingSystem
$cpus = @(Get-CimInstance Win32_Processor | ForEach-Object {
  [ordered]@{ model = $_.Name.Trim(); cores = $_.NumberOfCores; logicalProcessors = $_.NumberOfLogicalProcessors }
})
$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object {
  [ordered]@{ model = $_.Name; driverVersion = $_.DriverVersion }
})
$commit = (git rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[0-9a-f]{40}$') { throw 'Cannot resolve tested commit' }
$dirty = @(git status --porcelain --untracked-files=normal)
if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve worktree status' }
$nodeVersion = (node --version).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve Node version' }
$electronVersion = (Get-Content node_modules/electron/package.json -Raw | ConvertFrom-Json).version
$appVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
$evidence = [ordered]@{
  schemaVersion = 1
  capturedUtc = [DateTime]::UtcNow.ToString('o')
  scenario = $Scenario
  commit = $commit
  dirty = ($dirty.Count -gt 0)
  appVersion = $appVersion
  electronVersion = $electronVersion
  nodeVersion = $nodeVersion
  os = $os.Caption
  osVersion = $os.Version
  osBuild = $os.BuildNumber
  cpus = $cpus
  totalRamMiB = [math]::Round($os.TotalVisibleMemorySize / 1024, 2)
  availableRamMiB = [math]::Round($os.FreePhysicalMemory / 1024, 2)
  gpus = $gpus
  runnerOs = $env:RUNNER_OS
  runnerArchitecture = $env:RUNNER_ARCH
  runnerImage = $env:ImageOS
  runnerImageVersion = $env:ImageVersion
  runId = $env:GITHUB_RUN_ID
  runAttempt = $env:GITHUB_RUN_ATTEMPT
  workload = if ($Scenario -eq 'short') { '1/2/4/8 loopback sessions; short native operation and timer test' } elseif ($Scenario -eq 'renderer-profile') { 'Paired isolated renderer builds; four loopback sessions; 40 unchanged-label and 40 changing-label IPC samples per variant' } elseif ($Scenario -eq 'companion-sustained') { 'Four intercepted game-like sessions; 125 one-second samples each with panel closed, 5s polling and 1s polling' } else { 'Four loopback sessions; 120 one-second samples visible then 120 hidden' }
}
$json = $evidence | ConvertTo-Json -Depth 6
$json | Set-Content -Path performance-environment.json -Encoding utf8
# Only the explicitly selected, non-identifying fields above are emitted.
Write-Output $json
if ($env:GITHUB_STEP_SUMMARY) {
  @('### Benchmark environment','```json',$json,'```') | Add-Content -Path $env:GITHUB_STEP_SUMMARY
}
