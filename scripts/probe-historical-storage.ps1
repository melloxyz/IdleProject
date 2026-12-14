# Hosted Windows removal transition using exact binaries and the Windows accessibility API.
param([Parameter(Mandatory)][string]$Artifact,[Parameter(Mandatory)][string]$Manifest,
      [Parameter(Mandatory)][string]$Report,[Parameter(Mandatory)][string]$Candidate,
      [Parameter(Mandatory)][string]$CandidateCommit,[Parameter(Mandatory)][string]$CandidateHash,
      [Parameter(Mandatory)][string]$BaselineTag,[Parameter(Mandatory)][string]$BaselineCommit,
      [ValidateSet('win-portable','win-setup')][string]$Target='win-portable')
$ErrorActionPreference = 'Stop'
# The caller must be a disposable, same-repository hosted Windows job.
$collected=($env:GITHUB_WORKFLOW -eq 'Build distribution' -and $env:GITHUB_EVENT_NAME -eq 'workflow_dispatch' -and $env:GITHUB_REF -eq 'refs/heads/feat/as4-distribution-security') -or ($env:GITHUB_WORKFLOW -eq 'Release' -and $env:GITHUB_EVENT_NAME -in @('push','workflow_dispatch') -and $env:GITHUB_REF -match '^refs/tags/v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$')
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'melloxyz/IdleProject' -or $env:RUNNER_OS -ne 'Windows' -or
    $env:RUNNER_ARCH -ne 'X64' -or (-not $collected)) { throw 'Disposable hosted Windows historical runner required' }
if($CandidateCommit -cnotmatch '^[a-f0-9]{40}$' -or $CandidateHash -cnotmatch '^[a-f0-9]{64}$' -or $BaselineCommit -cnotmatch '^[a-f0-9]{40}$' -or $BaselineTag -cnotmatch '^v[0-9]+\.[0-9]+\.[0-9]+$'){throw 'Invalid artifact identity'}
$sourceCommit=(git rev-parse HEAD)
if($LASTEXITCODE -ne 0 -or $sourceCommit -cnotmatch '^[a-f0-9]{40}$'){throw 'Invalid checkout identity'}
$dirty=git status --porcelain --untracked-files=all
if($LASTEXITCODE -ne 0 -or $dirty){throw 'Clean source required'}
if($collected -and ($CandidateCommit -ne $sourceCommit -or $sourceCommit -ne $env:GITHUB_SHA)){throw 'Collected candidate must match exact source'}
git merge-base --is-ancestor $CandidateCommit $sourceCommit
if($LASTEXITCODE){throw 'Candidate source not an ancestor of probe'}
$tag=$BaselineTag
$commit=$BaselineCommit
if((git rev-parse "refs/tags/$tag^{commit}") -ne $commit -or $LASTEXITCODE){throw 'Baseline identity mismatch'}
git merge-base --is-ancestor $commit $CandidateCommit
if($LASTEXITCODE -or $commit -eq $CandidateCommit){throw 'Invalid baseline ancestry'}
$version=(Get-Content package.json -Raw|ConvertFrom-Json).version
$versionPolicy="import { compareVersions,releaseChannel } from './scripts/release-policy.mjs'; if (releaseChannel(process.argv[1]) !== 'stable' || compareVersions(process.argv[2],process.argv[1]) <= 0) process.exit(1)"
node --input-type=module -e $versionPolicy ($tag.Substring(1)) $version
if($LASTEXITCODE -ne 0){throw 'Expected earlier stable baseline'}
$builtVersion=(git show ($CandidateCommit+':package.json')|Out-String|ConvertFrom-Json).version
if($LASTEXITCODE -ne 0 -or $builtVersion -cne $version){throw 'Candidate version mismatch'}
if($collected -and $env:GITHUB_WORKFLOW -eq 'Release' -and $env:GITHUB_REF -cne ('refs/tags/v'+$version)){throw 'Release tag mismatch'}
$setup=$Target -eq 'win-setup'
if($setup -and -not $collected){throw 'Setup requires a collected hosted build'}
$method=if($setup){'nsis-installed'}else{'portable-launcher'}
$suffix=if($setup){'setup'}else{'portable'}
$oldName='IdleProject-'+$tag.Substring(1)+'-'+$suffix+'-x64.exe'
$nextName='IdleProject-'+$version+'-'+$suffix+'-x64.exe'
if([IO.Path]::GetFileName($Artifact) -cne $oldName -or [IO.Path]::GetFileName($Candidate) -cne $nextName){throw 'Unexpected artifact filename'}
node scripts/release-trust.mjs verify $Artifact $Manifest $tag $commit
if ($LASTEXITCODE -ne 0) { throw 'Baseline attestation failed' }
$hash = (Get-FileHash -LiteralPath $Artifact -Algorithm SHA256).Hash.ToLowerInvariant()
if (Get-Process -Name IdleProject -ErrorAction SilentlyContinue) { throw 'Existing app process' }
$shortTemp = node -p "require('node:fs').realpathSync.native(process.env.RUNNER_TEMP)"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $shortTemp -PathType Container) -or $shortTemp.Length -gt 30) { throw 'Short runner temp required' }
$env:TEMP=$shortTemp; $env:TMP=$shortTemp
$reportFolder=if($setup){'ip-storage-evidence-setup'}else{'ip-storage-evidence'}
$reportDir=Join-Path $env:RUNNER_TEMP $reportFolder
$storageReport=Join-Path $reportDir 'storage.json'
if((Test-Path -LiteralPath $storageReport) -or ((Get-Item -LiteralPath $reportDir).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unsafe storage evidence destination'}
if([IO.Path]::GetFullPath($Report) -ine (Join-Path ([IO.Path]::GetFullPath($reportDir)) 'feasibility.json') -or -not (Test-Path -LiteralPath $reportDir -PathType Container) -or (Test-Path -LiteralPath $Report)){throw 'Unexpected historical storage report location'}
if((Get-FileHash -LiteralPath $Candidate).Hash.ToLowerInvariant() -ne $candidateHash){throw 'Candidate hash mismatch'}
$root = Join-Path $shortTemp ('ipu-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $root | Out-Null
$exe = Join-Path $root $oldName
Copy-Item -LiteralPath $Artifact -Destination $exe
if ((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -ne $hash) { throw 'Staged artifact mismatch' }
$profile = Join-Path $root 'IdleProject-data'
$oldStaged=$exe;$nextStaged=$null;$ownedSetupProfile=$false;$setupProcess=$null
$stage = 'initialize'
$launcher = $null
$appProcess = $null
$reader=$null;$server=$null;$fixtureRoot=$null;$copyRoot=$null;$primaryFailure=$null;$cleanupFailed=$false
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
        'Edit' { [System.Windows.Automation.ControlType]::Edit }
        'MenuItem' { [System.Windows.Automation.ControlType]::MenuItem }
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
    if ($matches.Count -gt 1 -and ($Names -contains 'Adicionar conta' -or $Names -contains 'Add account')) {
        $matches=@($matches|Where-Object {$_.Current.ClassName -match '(^| )w-full( |$)' -and $_.Current.ClassName -match 'button--secondary'})
    }
    if ($matches.Count -eq 1) { return $matches[0] }
    return $null
}
function Invoke-Control($Control) {
    $pattern = $null
    if ($Control.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)) { $pattern.Invoke(); return }
    if ($Control.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)) { $pattern.Select(); return }
    Write-Host ('CONTROL_UNSUPPORTED '+$Control.Current.ControlType.ProgrammaticName+' '+$Control.Current.Name+' class='+$Control.Current.ClassName+' patterns='+($Control.GetSupportedPatterns().ProgrammaticName -join ','))
    if ($Control.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $Control.Current.Name -match '^AS4 Fixture [ABC]$' -and $Control.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$pattern)) {
        if($pattern.Current.ExpandCollapseState -ne [System.Windows.Automation.ExpandCollapseState]::Collapsed){throw 'Account menu not collapsed'}
        $pattern.Expand()
        return
    }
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
    $stage='reader-preflight'
    $readerElectron=node -p "require('electron/package.json').version"
    if($LASTEXITCODE -ne 0 -or $readerElectron -cnotmatch '^[0-9]+\.[0-9]+\.[0-9]+$'){throw 'Invalid independent reader Electron version'}
    # Electron can be lazily installed; electron-builder does not guarantee a stock dist.
    # Use the locked dependency's own resolver, including its checksum-verified installation.
    $resolved=@(node -p "require('electron')")
    if($LASTEXITCODE -ne 0 -or $resolved.Count -lt 1){throw 'Independent reader Electron resolution failed'}
    $engine=$resolved[-1].Trim()
    $packagePath=node -p "require('node:fs').realpathSync(require.resolve('electron/package.json'))"
    if($LASTEXITCODE -ne 0){throw 'Electron package resolution failed'}
    $expectedEngine=Join-Path (Split-Path -Parent $packagePath) 'dist\electron.exe'
    if(-not(Test-Path -LiteralPath $engine -PathType Leaf) -or -not(Test-Path -LiteralPath $expectedEngine -PathType Leaf)){throw 'Stock Electron executable missing'}
    $actualEngine=node -p "require('node:fs').realpathSync(process.argv[1])" $engine
    if($LASTEXITCODE -ne 0 -or $actualEngine -ine $expectedEngine){throw 'Independent reader executable identity mismatch'}
    $engine=$actualEngine
    Write-Host ('STOCK_READER_READY Electron '+$readerElectron)
    if($setup){
      $stage='baseline-setup-install'
      . (Join-Path $PSScriptRoot 'historical-setup-adapter.ps1')
      $exe=Install-HistoricalSetup $oldStaged $hash ($tag.Substring(1))
      $oldInstalledHash=(Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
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
    if($setup){if($appProcess.Id -ne $launcher.Id -or $appProcess.Path -ine $exe){throw 'Unexpected installed app identity'};Assert-HistoricalSetupProfile}
    if (-not (Test-Path -LiteralPath $profile -PathType Container)) { throw 'Expected native profile not created' }
    $steps.Add('ordinary-launch')
    $stage = 'fixture-server'
    $fixtureRoot = Join-Path $root 'fixture'
    New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
    $serverPath = Join-Path $PSScriptRoot 'historical-storage-fixture.mjs'
    $node=Get-Command node.exe -CommandType Application -ErrorAction Stop|Select-Object -First 1 -ExpandProperty Source
    $server = Start-Process -FilePath $node -ArgumentList @('"'+$serverPath+'"','"'+$fixtureRoot+'"') -WindowStyle Hidden -PassThru
    $null = $server.Handle
    $port = Wait-Until { if(Test-Path -LiteralPath (Join-Path $fixtureRoot 'port.txt')){[int](Get-Content -LiteralPath (Join-Path $fixtureRoot 'port.txt') -Raw)} } 'fixture port'
    if($port -lt 1 -or $port -gt 65535){throw 'Invalid fixture port'}
    function Set-Edit([string[]]$Names,[string]$Value) {
        $control = Wait-Until { Find-Control $Names 'Edit' } 'editable control'
        $pattern=$null
        if(-not $control.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)){throw 'Missing value pattern'}
        $pattern.SetValue($Value)
    }
    function Account-Action([string]$Name,[string[]]$Labels){
        Click-Named @($Name)
        Click-Named $Labels 'MenuItem'
    }
    function Create-Account([string]$Name){
        Click-Named @('Adicionar conta','Add account')
        Set-Edit @('Nome de exibição','Display name') $Name
        Click-Named @('Criar','Create')
        $null=Wait-Until { Find-Control @($Name) 'Button' } 'account menu created'
    }
    function Phase([string]$Name,[string]$Account){
        $stageFile=Join-Path $fixtureRoot 'phase.txt'
        [IO.File]::WriteAllText($stageFile,$Name,[Text.Encoding]::ASCII)
        Account-Action $Account @('Iniciar','Start')
        $reportFile=Join-Path $fixtureRoot ($Name+'.json')
        $null=Wait-Until { Test-Path -LiteralPath $reportFile } ('fixture '+$Name) 45
        $result=Get-Content -LiteralPath $reportFile -Raw|ConvertFrom-Json
        if($result.phase -ne $Name -or $result.ok -ne $true -or $result.storage -ne $true -or $result.cookie -ne $true){throw ('Fixture failed '+$Name)}
        $steps.Add($Name)
        Write-Output ('FIXTURE_PASS '+$Name)
        Account-Action $Account @('Fechar painel','Close panel')
        $null=Wait-Until { -not (Find-Control @('Fechar painel','Close panel') 'MenuItem') } 'panel close acknowledged'
    }
    function Partition-Ids {
        $dir=Join-Path $profile 'Partitions'
        if(Test-Path -LiteralPath $dir){Get-ChildItem -LiteralPath $dir -Directory | ForEach-Object {if($_.Name -match '^idleproject-account-([a-f0-9-]{36})$'){$Matches[1]}}}
    }
    $stage='create-tab'
    Click-Named @('Adicionar por URL','Add by URL')
    Set-Edit @('Nome da aba','Tab name') 'AS4 synthetic tab'
    Set-Edit @('URL base','Base URL') ('http://127.0.0.1:'+$port+'/')
    Click-Named @('Criar','Create')
    $null=Wait-Until { Find-Control @('Adicionar conta','Add account') 'Button' } 'game tab created'
    $ids=@{}
    foreach($letter in @('A','B','C')){
        $stage='seed-'+$letter
        $before=@(Partition-Ids)
        $name='AS4 Fixture '+$letter
        Create-Account $name
        Phase ('seed-'+$letter) $name
        $after=@(Partition-Ids)
        $new=@($after|Where-Object{$_ -notin $before})
        if($new.Count -ne 1){throw 'Expected distinct native partition'}
        $ids[$letter]=$new[0]
    }
    $stage='delete-A'
    Account-Action 'AS4 Fixture A' @('Excluir conta','Delete account')
    Click-Named @('Confirmar','Confirm')
    $null=Wait-Until { -not (Find-Control @('Confirmar','Confirm') 'Button') } 'delete acknowledgement'
    if(Find-Control @('AS4 Fixture A') 'Button'){throw 'Deleted account still visible'}
    $journal=Join-Path $profile 'workspace.retired-accounts.json'
    $j=Get-Content -LiteralPath $journal -Raw|ConvertFrom-Json
    $retired=@($j.entries|Where-Object{$_[0] -eq $ids.A -and $_[1] -eq 'cleared'})
    if($retired.Count -ne 1){throw 'Completed retirement missing'}
    $steps.Add('delete-A-acknowledged')
    $stage='clear-C'
    Account-Action 'AS4 Fixture C' @('Limpar sessão','Clear session')
    Click-Named @('Confirmar','Confirm')
    $null=Wait-Until { -not (Find-Control @('Confirmar','Confirm') 'Button') } 'clear acknowledgement'
    Phase 'empty-C' 'AS4 Fixture C'
    $stage='neighbor'
    Phase 'check-B' 'AS4 Fixture B'
    $stage='shutdown'

    if (-not $appProcess.CloseMainWindow()) { throw 'Normal window close failed' }
    if (-not $appProcess.WaitForExit(30000) -or $appProcess.ExitCode -ne 0) { throw 'App did not shut down normally' }
    if (-not $launcher.WaitForExit(30000) -or $launcher.ExitCode -ne 0) { throw 'Launcher did not shut down normally' }
    $null = Wait-Until { -not (Get-Process -Name IdleProject -ErrorAction SilentlyContinue) } 'all app processes exited'
    $steps.Add('graceful-shutdown')
    if ((Get-FileHash -LiteralPath $oldStaged).Hash.ToLowerInvariant() -ne $hash -or
        (Get-FileHash -LiteralPath $Artifact).Hash.ToLowerInvariant() -ne $hash) { throw 'Artifact changed' }
    if($setup -and (Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -ne $oldInstalledHash){throw 'Baseline installed executable changed'}
    $steps.Add('baseline-graceful-shutdown')
    $stage='candidate-identity'
    if((Get-FileHash -LiteralPath $candidate).Hash.ToLowerInvariant() -ne $candidateHash){throw 'Candidate hash mismatch'}
    $nextExe=Join-Path $root $nextName
    Copy-Item -LiteralPath $candidate -Destination $nextExe
    if((Get-FileHash -LiteralPath $nextExe).Hash.ToLowerInvariant() -ne $candidateHash){throw 'Staged candidate mismatch'}
    $nextStaged=$nextExe
    if($setup){
      $stage='candidate-setup-install'
      $nextExe=Install-HistoricalSetup $nextStaged $candidateHash $version
      $nextInstalledHash=(Get-FileHash -LiteralPath $nextExe).Hash.ToLowerInvariant()
      Assert-HistoricalSetupProfile
    }
    $stage='candidate-launch'
    $launcher=Start-Process -FilePath $nextExe -WorkingDirectory $root -ArgumentList '--force-renderer-accessibility' -PassThru
    $appProcess=Wait-Until {
        $found=@(Get-Process -Name IdleProject -ErrorAction SilentlyContinue|Where-Object {$_.MainWindowHandle -ne 0})
        if($found.Count -eq 1){$found[0]}
    } 'candidate window' 90
    $mainWindow=$appProcess.MainWindowHandle
    $null=$appProcess.Handle
    $null=$launcher.Handle
    if($setup){if($appProcess.Id -ne $launcher.Id -or $appProcess.Path -ine $nextExe){throw 'Unexpected candidate installed app identity'};Assert-HistoricalSetupProfile}
    $null=Wait-Until { Find-Control @('AS4 Fixture B') 'Button' } 'retained neighbor account' 45
    $matchesA=($ae::FromHandle($mainWindow)).FindAll($desc,[System.Windows.Automation.PropertyCondition]::new($ae::NameProperty,'AS4 Fixture A'))
    if($matchesA.Count -ne 0){throw 'Retired account returned in candidate'}
    $j=Get-Content -LiteralPath $journal -Raw|ConvertFrom-Json
    if(@($j.entries|Where-Object {$_[0] -eq $ids.A -and $_[1] -eq 'cleared'}).Count -ne 1){throw 'Candidate lost retirement record'}
    $steps.Add('candidate-retired-identity-absent')
    $stage='candidate-clear-C'
    Phase 'after-empty-C' 'AS4 Fixture C'
    $stage='candidate-neighbor-B'
    Phase 'after-check-B' 'AS4 Fixture B'
    $stage='candidate-shutdown'
    if(-not $appProcess.CloseMainWindow()){throw 'Candidate normal close failed'}
    if(-not $appProcess.WaitForExit(30000) -or $appProcess.ExitCode -ne 0){throw 'Candidate did not shut down normally'}
    if(-not $launcher.WaitForExit(30000) -or $launcher.ExitCode -ne 0){throw 'Candidate launcher shutdown failed'}
    $null=Wait-Until { -not (Get-Process -Name IdleProject -ErrorAction SilentlyContinue) } 'candidate processes exited'
    if($setup -and (Get-FileHash -LiteralPath $nextExe).Hash.ToLowerInvariant() -ne $nextInstalledHash){throw 'Candidate installed executable changed'}
    $steps.Add('candidate-graceful-shutdown')
    if((Get-FileHash -LiteralPath $nextStaged).Hash.ToLowerInvariant() -ne $candidateHash -or (Get-FileHash -LiteralPath $candidate).Hash.ToLowerInvariant() -ne $candidateHash){throw 'Candidate artifact changed'}
    if((Get-FileHash -LiteralPath $oldStaged).Hash.ToLowerInvariant() -ne $hash -or (Get-FileHash -LiteralPath $Artifact).Hash.ToLowerInvariant() -ne $hash){throw 'Old artifact changed'}
    $stage='copy-partitions'
    $copyRoot=Join-Path $shortTemp ('ipd-'+[guid]::NewGuid().ToString('N').Substring(0,8))
    New-Item -ItemType Directory -Path $copyRoot|Out-Null
    $source=$profile
    $destination=$copyRoot
    function Inventory([string]$Path){
      $items=@(Get-ChildItem -LiteralPath $Path -Recurse -Force)
      if(@($items|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}).Count){throw 'Unexpected reparse point'}
      $rows=@($items|Where-Object {-not $_.PSIsContainer}|ForEach-Object {
        $_.FullName.Substring($Path.Length)+'|'+$_.Length+'|'+(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
      }|Sort-Object)
      return ($rows -join [Environment]::NewLine)
    }
    $before=Inventory $source
    if(-not $before){throw 'Empty source profile inventory'}
    Get-ChildItem -LiteralPath $source -Force | ForEach-Object {Copy-Item -LiteralPath $_.FullName -Destination $destination -Recurse -Force}
    if((Inventory $destination) -ne $before){throw 'Copied profile inventory mismatch'}
    $steps.Add('partition-copy-exact')

    $script=Join-Path $PSScriptRoot 'historical-storage-reader.cjs'
    foreach($pair in @(@('audit-empty-A','A'),@('audit-check-B','B'),@('audit-empty-C','C'))){
      $stage=[string]$pair[0]
      [IO.File]::WriteAllText((Join-Path $fixtureRoot 'phase.txt'),$stage,[Text.Encoding]::ASCII)
      $resultPath=Join-Path $fixtureRoot ($stage+'.json')
      $config=Join-Path $fixtureRoot ($stage+'-reader-config.json')
      $configData=@{electronVersion=$readerElectron;root=$copyRoot;origin=('http://127.0.0.1:'+$port+'/');partition=$ids[$pair[1]];report=$resultPath}
      [IO.File]::WriteAllText($config,($configData|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
      $readerArgs=@(('"'+$script+'"'),('"'+$config+'"'))
      $reader=Start-Process -FilePath $engine -ArgumentList $readerArgs -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $fixtureRoot ($stage+'-reader.stdout')) -RedirectStandardError (Join-Path $fixtureRoot ($stage+'-reader.stderr'))
      $null=$reader.Handle
      if(-not $reader.WaitForExit(30000)){throw 'Independent reader timeout'}
      if($reader.ExitCode -ne 0){
        throw ('Independent reader failed exit '+$reader.ExitCode)
      }
      $v=Get-Content -LiteralPath $resultPath -Raw|ConvertFrom-Json
      if($v.phase -ne $stage -or $v.ok -ne $true -or $v.cookie -ne $true -or $v.storage -ne $true){throw 'Independent reader result mismatch'}
      $steps.Add($stage)
      Write-Host ('INDEPENDENT_PARTITION_PASS '+$stage)
    }
    if((Inventory $source) -ne $before){throw 'Original partition inventory changed'}
    $steps.Add('original-partitions-unchanged')
    if(Get-Process -Name IdleProject -ErrorAction SilentlyContinue){throw 'Unexpected app process after independent audit'}
    # Preserve the independent audit before opening the retired partition in the candidate.
    $stage='candidate-empty-A'
    if($setup){Assert-HistoricalSetupProfile}
    foreach($path in @($root,$fixtureRoot,$profile)){
      if((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected candidate verification path'}
    }
    $nonce=[guid]::NewGuid().ToString('N')
    $marker=@{nonce=$nonce;version=$version;origin=('http://127.0.0.1:'+$port+'/');accountId=$ids.A}
    $receipt=Join-Path $fixtureRoot 'candidate-empty-A.json'
    if(Test-Path -LiteralPath $receipt){throw 'Candidate receipt already exists'}
    function Write-ExclusiveText([string]$Path,[string]$Text){
      $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
      try{
        $bytes=[Text.Encoding]::UTF8.GetBytes($Text)
        $stream.Write($bytes,0,$bytes.Length)
      }finally{$stream.Dispose()}
    }
    Write-ExclusiveText (Join-Path $fixtureRoot 'removal-check.json') ($marker|ConvertTo-Json -Compress)
    Write-ExclusiveText (Join-Path $profile '.as4-removal-owner') $nonce
    $env:IDLEPROJECT_VERIFY_RESULT='1'
    $env:IDLEPROJECT_REMOVAL_NONCE=$nonce
    $env:IDLEPROJECT_REMOVAL_ROOT=$root
    if($setup){$env:IDLEPROJECT_VERIFY_PROFILE=$profile}
    try{
      $launcher=Start-Process -FilePath $nextExe -WorkingDirectory $root -ArgumentList @('--verify-isolation','--verify-historical-removal') -PassThru
      $null=$launcher.Handle
      if(-not $launcher.WaitForExit(90000) -or $launcher.ExitCode -ne 0){throw 'Candidate removal inspection failed'}
    }finally{
      $env:IDLEPROJECT_VERIFY_RESULT=$null
      $env:IDLEPROJECT_VERIFY_PROFILE=$null
      $env:IDLEPROJECT_REMOVAL_NONCE=$null
      $env:IDLEPROJECT_REMOVAL_ROOT=$null
    }
    $null=Wait-Until { -not (Get-Process -Name IdleProject -ErrorAction SilentlyContinue) } 'candidate inspection exited'
    $receiptFile=Get-Item -LiteralPath $receipt
    if($receiptFile.Length -gt 1024 -or ($receiptFile.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid candidate receipt file'}
    $receiptText=Get-Content -LiteralPath $receipt -Raw
    if(-not $receiptText.TrimStart().StartsWith('{')){throw 'Expected candidate receipt object'}
    $proof=ConvertFrom-Json -InputObject $receiptText
    if((($proof.PSObject.Properties.Name|Sort-Object) -join ',') -cne 'cookie,nonce,ok,phase,storage,version' -or
       -not $stage.Equals($proof.phase) -or -not $nonce.Equals($proof.nonce) -or -not $version.Equals($proof.version) -or
       -not $true.Equals($proof.ok) -or -not $true.Equals($proof.cookie) -or -not $true.Equals($proof.storage)){throw 'Candidate removal receipt mismatch'}
    if($setup -and (Get-FileHash -LiteralPath $nextExe).Hash.ToLowerInvariant() -ne $nextInstalledHash){throw 'Candidate installed executable changed during audit'}
    if((Get-FileHash -LiteralPath $nextStaged).Hash.ToLowerInvariant() -ne $candidateHash -or (Get-FileHash -LiteralPath $Candidate).Hash.ToLowerInvariant() -ne $candidateHash){throw 'Candidate changed during audit'}
    $steps.Add($stage)
    $afterCommit=git rev-parse HEAD
    if($LASTEXITCODE -ne 0 -or $afterCommit -ne $sourceCommit){throw 'Probe source changed'}
    $afterStatus=git status --porcelain --untracked-files=all
    if($LASTEXITCODE -ne 0 -or $afterStatus){throw 'Probe checkout changed'}
    $stage = 'complete'
}catch{
    $primaryFailure=$stage
    Write-Host ('PRIMARY_FAILURE_STAGE '+$stage)
    throw
}finally{
    if($appProcess -and -not $appProcess.HasExited){
        [void]$appProcess.CloseMainWindow()
        if(-not $appProcess.WaitForExit(15000)){$cleanupFailed=$true}
    }
    if($launcher -and -not $launcher.HasExited){$cleanupFailed=$true}
    if($reader -and -not $reader.HasExited){$cleanupFailed=$true}
    if($fixtureRoot -and (Test-Path -LiteralPath $fixtureRoot)){[IO.File]::WriteAllText((Join-Path $fixtureRoot 'stop.txt'),'stop')}
    if($server -and (-not $server.WaitForExit(5000) -or $server.ExitCode -ne 0)){$cleanupFailed=$true}
    if($setup -and $setupProcess -and -not $setupProcess.HasExited){$cleanupFailed=$true}
    if($setup -and $ownedSetupProfile -and -not $cleanupFailed){
      try{Remove-HistoricalSetupProfile}catch{$cleanupFailed=$true}
    }
    if(-not $cleanupFailed){
      foreach($owned in @($copyRoot,$root)){
        if($owned){
          try{
            $full=[IO.Path]::GetFullPath($owned)
            if([IO.Path]::GetDirectoryName($full) -ine $shortTemp -or [IO.Path]::GetFileName($full) -cnotmatch '^ip[ud]-[a-f0-9]{8}$'){throw 'Unexpected cleanup directory'}
            if(Test-Path -LiteralPath $full){
              if(@(Get-ChildItem -LiteralPath $full -Recurse -Force|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}).Count){throw 'Unexpected reparse point during cleanup'}
              Remove-Item -LiteralPath $full -Recurse -Force
            }
            if(Test-Path -LiteralPath $full){throw 'Disposable directory remains'}
          }catch{$cleanupFailed=$true}
        }
      }
    }
    if($cleanupFailed){$stage='cleanup-failed'}
    $result=[ordered]@{schemaVersion=1;suite='historical-native-deleted-partition-independent-diagnostic';status=$(if($stage -eq 'complete'){'pass'}else{'failed'});stage=$stage;baselineVersion=$tag.Substring(1);baselineCommit=$commit;baselineSha256=$hash;probeSourceCommit=$sourceCommit;platform='win32';arch='x64';target=$Target;method=$method;completed=@($steps.ToArray());notRun=@('removed-account-probe-inside-candidate','live-revocation-transition','full-artifact-gate');candidateCommit=$CandidateCommit;candidateVersion=$version;candidateSha256=$CandidateHash;readerElectron=$readerElectron;primaryFailureStage=$primaryFailure;cleanupFailed=$cleanupFailed}
    if($collected -and $stage -eq 'complete' -and -not $cleanupFailed){
        $proof=[ordered]@{}
        foreach($key in $result.Keys){if($key -ne 'notRun'){$proof[$key]=$result[$key]}}
        $proof.suite='historical-storage-transition'
        $destination=Join-Path (Split-Path -Parent $Report) 'storage.json'
        $stream=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try{
            $bytes=[Text.Encoding]::UTF8.GetBytes(($proof|ConvertTo-Json -Depth 4))
            $stream.Write($bytes,0,$bytes.Length)
        }finally{$stream.Dispose()}
    }
    $result|ConvertTo-Json -Depth 4|Set-Content -LiteralPath $Report -Encoding utf8
    Write-Host ('HISTORICAL_STORAGE_STAGE '+$stage)
    if($cleanupFailed -and -not $primaryFailure){throw 'Disposable storage cleanup failed'}
}
