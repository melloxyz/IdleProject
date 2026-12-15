# Hosted live Mod transition pilot; NOT full artifact-security acceptance evidence.
# Uses the actual published Portable executable and the Windows accessibility API.
param([Parameter(Mandatory)][string]$Artifact,[Parameter(Mandatory)][string]$Manifest,
      [Parameter(Mandatory)][string]$Report,[Parameter(Mandatory)][string]$Candidate,
      [Parameter(Mandatory)][string]$CandidateCommit,[Parameter(Mandatory)][string]$CandidateHash,
      [Parameter(Mandatory)][string]$BaselineTag,[Parameter(Mandatory)][string]$BaselineCommit,
      [ValidateSet('win-portable','win-setup')][string]$Target='win-portable')
$ErrorActionPreference = 'Stop'
# The caller must be a disposable, same-repository hosted Windows job.
$pilot=$env:GITHUB_WORKFLOW -eq 'Historical live Mod feasibility' -and $env:GITHUB_EVENT_NAME -eq 'pull_request' -and $env:GITHUB_HEAD_REF -eq 'feat/as4-distribution-security'
$collected=($env:GITHUB_WORKFLOW -eq 'Build distribution' -and $env:GITHUB_EVENT_NAME -eq 'workflow_dispatch' -and $env:GITHUB_REF -eq 'refs/heads/feat/as4-distribution-security') -or ($env:GITHUB_WORKFLOW -eq 'Release' -and $env:GITHUB_EVENT_NAME -in @('push','workflow_dispatch') -and $env:GITHUB_REF -match '^refs/tags/v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$')
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:GITHUB_REPOSITORY -ne 'melloxyz/IdleProject' -or $env:RUNNER_OS -ne 'Windows' -or
    $env:RUNNER_ARCH -ne 'X64' -or (-not $pilot -and -not $collected)) { throw 'Disposable hosted Windows historical runner required' }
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
if((Get-FileHash -LiteralPath $Candidate).Hash.ToLowerInvariant() -ne $candidateHash){throw 'Candidate hash mismatch'}
$root = Join-Path $shortTemp ('ipu-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $root | Out-Null
$exe = Join-Path $root $oldName
Copy-Item -LiteralPath $Artifact -Destination $exe
if ((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -ne $hash) { throw 'Staged artifact mismatch' }
$profile = Join-Path $root 'IdleProject-data'
$oldStaged=$exe;$nextStaged=$null;$ownedSetupProfile=$false;$setupProcess=$null
$stage = 'initialize'
$primaryFailureStage=$null
$primaryFailure=$null
$certThumb=$null
$server=$null
$fixtureRoot=$null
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
        'Edit' { [System.Windows.Automation.ControlType]::Edit }
        'MenuItem' { [System.Windows.Automation.ControlType]::MenuItem }
        'ComboBox' { [System.Windows.Automation.ControlType]::ComboBox }
        'ListItem' { [System.Windows.Automation.ControlType]::ListItem }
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
    . (Join-Path $PSScriptRoot 'historical-live-mod-tls.ps1')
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
    $stage='create-closed-accounts'
    function Set-Edit([string[]]$Names,[string]$Value) {
      $control=Wait-Until { Find-Control $Names 'Edit' } 'editable control'
      $pattern=$null
      if(-not $control.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)){throw 'Missing value pattern'}
      $pattern.SetValue($Value)
    }
    Click-Named @('Adicionar por URL','Add by URL')
    Set-Edit @('Nome da aba','Tab name') 'AS4 Mod fixture'
    Set-Edit @('URL base','Base URL') 'https://127.0.0.1:44333/'
    Click-Named @('Criar','Create')
    foreach($letter in @('A','B')){
      Click-Named @('Adicionar conta','Add account')
      Set-Edit @('Nome de exibição','Display name') ('AS4 Fixture '+$letter)
      Click-Named @('Criar','Create')
      $null=Wait-Until { Find-Control @('AS4 Fixture '+$letter) 'Button' } 'closed account created'
    }
    $steps.Add('closed-accounts-created')
    $stage='old-live-accounts'
    Start-LiveAccounts 'old'
    $stage='install-picker'
    Click-Named @('Configurações','Settings')
    Click-Named @('Extensões','Extensions') 'TabItem'
    Click-Named @('Instalar ou atualizar','Install or update')
    $dialog=Wait-Until {
      $found=@([HistoricalNativeDialog]::Find($mainWindow,$appProcess.Id))
      if($found.Count -eq 1){$found[0]}
    } 'owned file picker'
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public static class ModPickerControls {
 public delegate bool CB(IntPtr h,IntPtr l);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, CB f, IntPtr l);
 [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder b,int n);
 public static string Class(IntPtr h){var b=new StringBuilder(256);GetClassName(h,b,256);return b.ToString();}
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,string l);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,StringBuilder b);
 public static string Text(IntPtr h){var b=new StringBuilder(8192);SendMessage(h,0x000d,(IntPtr)b.Capacity,b);return b.ToString();}
 public static IntPtr Unique(IntPtr dialog,string cls,int id){
  var a=new List<IntPtr>();EnumChildWindows(dialog,delegate(IntPtr h,IntPtr l){if(Class(h)==cls&&GetDlgCtrlID(h)==id&&IsWindowVisible(h)&&IsWindowEnabled(h))a.Add(h);return true;},IntPtr.Zero);
  return a.Count==1?a[0]:IntPtr.Zero;
 }
 public static bool Pick(IntPtr dialog,string file){
  var e=Unique(dialog,"Edit",1148);var b=Unique(dialog,"Button",1);
  if(e==IntPtr.Zero||b==IntPtr.Zero||GetParent(b)!=dialog)return false;
  SendMessage(e,0x000c,IntPtr.Zero,file);
  if(Text(e)!=file)return false;
  return PostMessage(b,0x00f5,IntPtr.Zero,IntPtr.Zero);
 }
 public static string[] ReadText(IntPtr p){var a=new List<string>();EnumChildWindows(p,delegate(IntPtr h,IntPtr l){if(IsWindowVisible(h)&&(Class(h)=="Static"||Class(h)=="Button"))a.Add("id="+GetDlgCtrlID(h)+" class="+Class(h)+" text="+Text(h));return true;},IntPtr.Zero);return a.ToArray();}
 public static bool Confirm(IntPtr dialog,string name){
   var a=new List<IntPtr>();EnumChildWindows(dialog,delegate(IntPtr h,IntPtr l){if(Class(h)=="Button"&&Text(h)==name&&IsWindowVisible(h)&&IsWindowEnabled(h))a.Add(h);return true;},IntPtr.Zero);
   return a.Count==1&&PostMessage(a[0],0x00f5,IntPtr.Zero,IntPtr.Zero);
 }
 public static void Inspect(IntPtr p){EnumChildWindows(p,delegate(IntPtr h,IntPtr l){if(IsWindowVisible(h))Console.WriteLine("NATIVE_CHILD class="+Class(h)+" id="+GetDlgCtrlID(h)+" parentClass="+Class(GetParent(h))+" parentId="+GetDlgCtrlID(GetParent(h))+" enabled="+IsWindowEnabled(h));return true;},IntPtr.Zero);}
}
"@

    if((Get-FileHash -LiteralPath $fixture).Hash.ToLowerInvariant() -ne $packageHash){throw 'Unexpected package'}
    if(-not [ModPickerControls]::Pick($dialog,$fixture)){throw 'Native filename selection failed'}
    $null=Wait-Until { -not [HistoricalNativeDialog]::IsWindow($dialog) } 'picker closed'
    $steps.Add('package-file-selected')
    $stage='review-dialog'
    $review=Wait-Until {
      $found=@([HistoricalNativeDialog]::Find($mainWindow,$appProcess.Id))
      if($found.Count -eq 1){$found[0]}
    } 'owned review dialog'
    function Confirm-Review([IntPtr]$Dialog,[string[]]$Expected,[bool]$Accept=$true){
      $owned=@([HistoricalNativeDialog]::Find($mainWindow,$appProcess.Id))
      if($owned.Count -ne 1 -or $owned[0] -ne $Dialog){throw 'Review ownership changed'}
      $title=[ModPickerControls]::Text($Dialog)
      $expectedTitles=if($stage -like 'candidate-*'){@('Mods')}else{@('Extensões','Extensions')}
      if($title -notin $expectedTitles){throw 'Unexpected review title'}
      $ui=$ae::FromHandle($Dialog)
      $txt=@($ui.FindAll($desc,[System.Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty,[System.Windows.Automation.ControlType]::Text))|ForEach-Object {$_.Current.Name}) -join [Environment]::NewLine
      foreach($v in $Expected){if(-not $txt.Contains($v)){throw ('Expected review detail absent: '+$v)}}
      if($title -eq 'Mods'){
        $labels=if($Accept){@('Confirm','Confirmar')}else{@('Cancel','Cancelar')}
        $buttons=@($ui.FindAll($desc,[System.Windows.Automation.PropertyCondition]::new($ae::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button))|Where-Object {$_.Current.Name -cin $labels -and $_.Current.IsEnabled -and -not $_.Current.IsOffscreen})
        if($buttons.Count -ne 1){throw 'Unexpected review action'}
        $label=$buttons[0].Current.Name
      }else{
        $label=if($title -eq 'Extensions'){if($Accept){'Confirm'}else{'Cancel'}}else{if($Accept){'Confirmar'}else{'Cancelar'}}
      }
      if(-not [ModPickerControls]::Confirm($Dialog,$label)){throw 'Review action failed'}
      $null=Wait-Until { -not [HistoricalNativeDialog]::IsWindow($Dialog) } 'review closed'
    }
    Confirm-Review $review @('example.as4-probe','1.0.0','https://127.0.0.1:44333','panel.render','AS4 synthetic panel')
    $regPath=Join-Path $profile 'extensions.registry.json'
    function Registry-Entry {
      if(-not (Test-Path -LiteralPath $regPath)){return}
      $envelope=Get-Content -LiteralPath $regPath -Raw|ConvertFrom-Json
      $sha=[Security.Cryptography.SHA256]::Create()
      $h=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes([string]$envelope.payload)))).Replace('-','').ToLowerInvariant()
      if($envelope.format -ne 1 -or $h -ne $envelope.sha256){throw 'Registry integrity mismatch'}
      $entries=@($envelope.payload|ConvertFrom-Json)
      $entry=@($entries|Where-Object {$_.id -eq 'example.as4-probe'})
      if($entry.Count -eq 1){return $entry[0]}
    }
    $entry=Wait-Until { Registry-Entry } 'actual Mod installed'
    if(@($entry.consents).Count -ne 0){throw 'Install unexpectedly granted consent'}
    $steps.Add('installed-without-consent')
    $stage='grant-A'
    $combo=Wait-Until {Find-Control @('Escopo','Scope') 'ComboBox'} 'account selector'
    $pat=$null
    if(-not $combo.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pat)){throw 'Missing select value pattern'}
    Write-Host ('SELECT_CURRENT '+$pat.Current.Value+' readonly='+$pat.Current.IsReadOnly)
    if($pat.Current.Value -notmatch '^AS4 Fixture A'){throw 'Expected A selected'}
    Click-Named @('Ativar painel','Enable panel')
    $review=Wait-Until {
      $found=@([HistoricalNativeDialog]::Find($mainWindow,$appProcess.Id))
      if($found.Count -eq 1){$found[0]}
    } 'owned A consent dialog'
    Confirm-Review $review @('example.as4-probe','AS4 Fixture A','https://127.0.0.1:44333','panel.render')
    $entry=Wait-Until { $v=Registry-Entry;if($v -and @($v.consents).Count -eq 1){$v} } 'actual consent persisted'
    $a=$entry.consents[0]
    if($a.origin -ne 'https://127.0.0.1:44333' -or @($a.permissions).Count -ne 1 -or $a.permissions[0] -ne 'panel.render'){throw 'Unexpected consent'}
    $steps.Add('A-consent-persisted')
    function Select-Account([string]$Letter,[bool]$Enabled){
      $combo=Wait-Until {Find-Control @('Escopo','Scope') 'ComboBox'} 'account selector'
      $pat=$null
      if(-not $combo.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$pat)){throw 'Missing expand pattern'}
      $suffix=if($Enabled){@('Ativado','Enabled')}else{@('Desativado','Disabled')}
      $labels=@($suffix|ForEach-Object {'AS4 Fixture '+$Letter+' '+[char]0x00b7+' '+$_})
      $current=$null
      if($combo.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$current) -and $current.Current.Value -in $labels){
        Write-Host ('ACCOUNT_SELECTED '+$Letter+' already-current')
        return
      }
      Write-Host ('ACCOUNT_SELECT '+$Letter)
      $pat.Expand()
      $option=Wait-Until {Find-Control $labels 'ListItem'} 'exact account option'
      $selection=$null
      if(-not $option.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selection)){throw 'Missing account selection pattern'}
      $selection.Select()
      $null=Wait-Until {
        $c=Find-Control @('Escopo','Scope') 'ComboBox'
        $v=$null
        if($c -and $c.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$v)){ $v.Current.Value -in $labels }
      } 'selected account value'
      $p=$null
      if($combo.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$p) -and $p.Current.ExpandCollapseState -eq [System.Windows.Automation.ExpandCollapseState]::Expanded){$p.Collapse()}
    }
    function Grant([string]$Letter,[bool]$Accept=$true){
      Click-Named @('Ativar painel','Enable panel')
      $dlg=Wait-Until {
        $found=@([HistoricalNativeDialog]::Find($mainWindow,$appProcess.Id))
        if($found.Count -eq 1){$found[0]}
      } 'owned consent dialog'
      Confirm-Review $dlg @('example.as4-probe',('AS4 Fixture '+$Letter),'https://127.0.0.1:44333','panel.render') $Accept
    }
    function Assert-Consents([string[]]$Expected){
      $v=Registry-Entry
      if(-not $v -or $v.digest -ne $installedDigest){throw 'Registry package identity changed'}
      $actual=@($v.consents|ForEach-Object {$_.accountId}|Sort-Object)
      $expectedSorted=@($Expected|Sort-Object)
      if(($actual -join ',') -ne ($expectedSorted -join ',')){throw 'Consent identity mismatch'}
      foreach($c in $v.consents){if($c.origin -ne 'https://127.0.0.1:44333' -or @($c.permissions).Count -ne 1 -or $c.permissions[0] -ne 'panel.render'){throw 'Consent scope mismatch'}}
    }
    $installedDigest=$entry.digest
    if($installedDigest -ne $packageHash){throw 'Installed package digest mismatch'}
    $stage='grant-B'
    Select-Account B $false
    Grant B
    $entry=Wait-Until { $v=Registry-Entry;if($v -and @($v.consents).Count -eq 2){$v} } 'second consent persisted'
    $b=@($entry.consents|Where-Object {$_.accountId -ne $a.accountId})
    if($b.Count -ne 1){throw 'Neighbor identity mismatch'}
    $b=$b[0]
    Assert-Consents @($a.accountId,$b.accountId)
    $steps.Add('independent-A-B-consents')
    $stage='old-live-positive'
    Select-Account B $true
    Assert-LivePanel $true
    Select-Account A $true
    Assert-LivePanel $true
    $steps.Add('old-live-A-B-positive')
    $stage='revoke-A'
    Select-Account A $true
    Click-Named @('Desativar','Disable')
    $null=Wait-Until { $v=Registry-Entry; $v -and @($v.consents).Count -eq 1 -and $v.consents[0].accountId -eq $b.accountId } 'A revoked B retained'
    Assert-Consents @($b.accountId)
    $steps.Add('old-A-revoked-B-retained')
    $stage='old-live-revoked'
    Select-Account A $false
    Assert-LivePanel $false
    Select-Account B $true
    Assert-LivePanel $true
    $steps.Add('old-live-A-denied-B-positive')
    $stage='old-close-live-accounts'
    Click-Named @('Salvar','Save')
    $null=Wait-Until {Find-Control @('Parar esta aba','Stop this tab') 'Button'} 'fixture tab stop action'
    Click-Named @('Parar esta aba','Stop this tab')
    # The published application's normal tab-stop action closes both account views.
    # Re-open the ordinary settings UI and verify B's prior live capability is gone
    # while its explicit consent remains. The candidate must separately start A/B.
    Click-Named @('Configurações','Settings')
    Click-Named @('Extensões','Extensions') 'TabItem'
    Select-Account B $true
    Assert-LivePanel $false
    Assert-Consents @($b.accountId)
    Click-Named @('Salvar','Save')
    $steps.Add('old-live-accounts-closed')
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
    Start-LiveAccounts 'next'
    Click-Named @('Mods')
    Click-Named @('Instalados','Installed')
    $null=Wait-Until {Find-Control @('Escopo','Scope') 'ComboBox'} 'candidate extension list'
    Assert-Consents @($b.accountId)
    Select-Account B $true
    $null=Wait-Until {Find-Control @('Desativar','Disable') 'Button'} 'neighbor enabled'
    Select-Account A $false
    $null=Wait-Until {Find-Control @('Ativar painel','Enable panel') 'Button'} 'revoked account disabled'
    Assert-LivePanel $false
    Select-Account B $true
    Assert-LivePanel $true
    Select-Account A $false
    Assert-LivePanel $false
    $steps.Add('candidate-A-disabled-B-enabled')
    $steps.Add('candidate-live-A-denied-B-positive')
    $stage='candidate-cancel'
    Grant A $false
    $null=Wait-Until {Find-Control @('Ativar painel','Enable panel') 'Button'} 'cancel retained disabled state'
    Assert-Consents @($b.accountId)
    Assert-LivePanel $false
    $steps.Add('candidate-cancel-no-consent')
    $stage='candidate-explicit-reconsent'
    Grant A $true
    $null=Wait-Until { $v=Registry-Entry; $v -and @($v.consents).Count -eq 2 } 'explicit reconsent persisted'
    Assert-Consents @($a.accountId,$b.accountId)
    Assert-LivePanel $true
    Select-Account B $true
    Assert-LivePanel $true
    $steps.Add('candidate-explicit-A-reconsent')
    $steps.Add('candidate-live-A-B-positive')
    if($collected){
      $stage='candidate-explicit-quit-active'
      Click-Named @('Voltar ao jogo','Return to game')
      $null=Wait-Until {Find-Control @('Configurações','Settings') 'Button'} 'settings reopened from live accounts'
      Click-Named @('Configurações','Settings')
      Click-Named @('Sair','Quit')
      $steps.Add('candidate-explicit-quit-active')
    }else{
      $stage='candidate-close-live-accounts'
      Click-Named @('Voltar ao jogo','Return to game')
      $null=Wait-Until {Find-Control @('Parar esta aba','Stop this tab') 'Button'} 'candidate fixture tab stop action'
      Click-Named @('Parar esta aba','Stop this tab')
      Click-Named @('Mods')
      Click-Named @('Instalados','Installed')
      Select-Account A $true
      Assert-LivePanel $false
      Select-Account B $true
      Assert-LivePanel $false
      Assert-Consents @($a.accountId,$b.accountId)
      Click-Named @('Voltar ao jogo','Return to game')
      $steps.Add('candidate-live-accounts-closed')
      $stage='candidate-shutdown'
      if(-not $appProcess.CloseMainWindow()){throw 'Candidate normal close failed'}
    }
    if(-not $appProcess.WaitForExit(30000)){
      $ownedDialogs=@([HistoricalNativeDialog]::Find($mainWindow,$appProcess.Id))
      Write-Host ('SHUTDOWN_DIAGNOSTIC ownedNativeDialogs='+$ownedDialogs.Count)
      throw 'Candidate did not shut down normally'
    }
    if($appProcess.ExitCode -ne 0){throw 'Candidate exit code nonzero'}
    if(-not $launcher.WaitForExit(30000) -or $launcher.ExitCode -ne 0){throw 'Candidate launcher shutdown failed'}
    $null=Wait-Until { -not (Get-Process -Name IdleProject -ErrorAction SilentlyContinue) } 'candidate processes exited'
    if($setup -and (Get-FileHash -LiteralPath $nextExe).Hash.ToLowerInvariant() -ne $nextInstalledHash){throw 'Candidate installed executable changed'}
    $steps.Add('candidate-graceful-shutdown')
    Assert-Consents @($a.accountId,$b.accountId)
    if((Get-FileHash -LiteralPath $nextStaged).Hash.ToLowerInvariant() -ne $candidateHash -or (Get-FileHash -LiteralPath $candidate).Hash.ToLowerInvariant() -ne $candidateHash -or (Get-FileHash -LiteralPath $oldStaged).Hash.ToLowerInvariant() -ne $hash -or (Get-FileHash -LiteralPath $Artifact).Hash.ToLowerInvariant() -ne $hash){throw 'Artifact changed'}
    $afterCommit=git rev-parse HEAD
    if($LASTEXITCODE -ne 0 -or $afterCommit -ne $sourceCommit){throw 'Probe source changed'}
    $afterStatus=git status --porcelain --untracked-files=all
    if($LASTEXITCODE -ne 0 -or $afterStatus){throw 'Probe checkout changed'}
    $stage = 'complete'
} catch {
    $primaryFailureStage=$stage
    $primaryFailure=$_.Exception.Message
    Write-Host ('PRIMARY_FAILURE_STAGE '+$primaryFailureStage)
    Write-Host ('PRIMARY_FAILURE '+$primaryFailure)
    throw
} finally {
    if ($appProcess -and -not $appProcess.HasExited) {
        [void]$appProcess.CloseMainWindow()
        if(-not $appProcess.WaitForExit(15000)){Write-Warning ('Owned disposable app still running PID '+$appProcess.Id)}
    }
    $cleanupFailed=$false
    if ($fixtureRoot -and (Test-Path -LiteralPath $fixtureRoot)) {
      [IO.File]::WriteAllText((Join-Path $fixtureRoot 'stop.txt'),'stop')
    }
    if ($server -and -not $server.WaitForExit(5000)) { $cleanupFailed=$true }
    $trustRemoved=$false
    if($certThumb){
      $certPath='Cert:\LocalMachine\Root\'+$certThumb
      try {
        if(Test-Path -LiteralPath $certPath){Remove-Item -LiteralPath $certPath -Force}
        $trustRemoved=-not (Test-Path -LiteralPath $certPath)
        if(-not $trustRemoved){$cleanupFailed=$true}
      } catch {$cleanupFailed=$true}
    }
    if($fixtureRoot){
      foreach($file in @('ca.key','leaf.key')){
        $key=Join-Path $fixtureRoot $file
        try{if(Test-Path -LiteralPath $key){Remove-Item -LiteralPath $key -Force}}catch{$cleanupFailed=$true}
      }
    }
    if(($stage -eq 'complete' -and -not $trustRemoved) -or ($appProcess -and -not $appProcess.HasExited) -or ($launcher -and -not $launcher.HasExited)){$cleanupFailed=$true}
    if($setup -and $setupProcess -and -not $setupProcess.HasExited){$cleanupFailed=$true}
    if($setup -and $ownedSetupProfile -and -not $cleanupFailed){
      try{Remove-HistoricalSetupProfile}catch{$cleanupFailed=$true}
    }
    if($cleanupFailed){$stage='cleanup-failed'}
    # This is intentionally a different suite; it cannot satisfy any release gate.
    $notRun=@('other-native-formats','full-artifact-gate','candidate-explicit-quit-with-live-https-mods')
    if($collected){$notRun=@('other-native-formats','full-artifact-gate')}
    if($CandidateCommit -ne $sourceCommit){$notRun=@('final-candidate-build')+$notRun}
    $result = [ordered]@{schemaVersion=1; suite='historical-native-mod-live-transition-feasibility'; status=$(if($stage -eq 'complete'){'pass'}else{'failed'}); stage=$stage; baselineVersion=$tag.Substring(1); baselineCommit=$commit; baselineSha256=$hash; probeSourceCommit=$sourceCommit; platform='win32'; arch='x64'; target=$Target;method=$method; completed=@($steps.ToArray()); notRun=$notRun; candidateCommit=$CandidateCommit; candidateVersion=$version; candidateSha256=$candidateHash; installedDigest=$installedDigest; tlsTrustRemoved=$trustRemoved; primaryFailureStage=$primaryFailureStage; cleanupFailed=$cleanupFailed}
    if($collected -and $stage -eq 'complete' -and -not $cleanupFailed){
        $proof=[ordered]@{}
        foreach($key in $result.Keys){if($key -ne 'notRun'){$proof[$key]=$result[$key]}}
        $proof.suite='historical-mod-transition'
        $destination=Join-Path (Split-Path -Parent $Report) 'revocation.json'
        $stream=[IO.File]::Open($destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try{
            $bytes=[Text.Encoding]::UTF8.GetBytes(($proof|ConvertTo-Json -Depth 4))
            $stream.Write($bytes,0,$bytes.Length)
        }finally{$stream.Dispose()}
    }
    $result | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $Report -Encoding utf8
    Write-Output "Historical live Mod feasibility stage: $stage"
    if($stage -eq 'cleanup-failed' -and -not $primaryFailureStage){throw 'Disposable cleanup failed'}

}
