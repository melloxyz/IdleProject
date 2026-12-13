# Dot-sourced only after exact hosted runner and artifact identity checks.
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REPOSITORY -ne 'melloxyz/IdleProject' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or -not $collected){throw 'Hosted collected Setup transition only'}
if(Get-Process -Name IdleProject -ErrorAction SilentlyContinue){throw 'Existing app process'}
$installRoot=Join-Path $root 'install'
if($installRoot -match '\s' -or (Test-Path -LiteralPath $installRoot)){throw 'Expected fresh short install path'}
$appData=[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
if(-not $appData -or -not (Test-Path -LiteralPath $appData -PathType Container)){throw 'Runner appData unavailable'}
$profile=Join-Path $appData 'IdleProject'
if(Test-Path -LiteralPath $profile){throw 'Existing default IdleProject profile; refuse Setup test'}
$ownedSetupProfile=$true
function Install-HistoricalSetup([string]$Installer,[string]$Digest,[string]$ExpectedVersion){
    if((Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Digest){throw 'Installer hash mismatch'}
    if(Get-Process -Name IdleProject -ErrorAction SilentlyContinue){throw 'App still running before Setup transition'}
    $script:setupProcess=Start-Process -FilePath $Installer -WorkingDirectory $root -ArgumentList @('/S','/currentuser',('/D='+$installRoot)) -PassThru -WindowStyle Hidden
    $null=$setupProcess.Handle
    if(-not $setupProcess.WaitForExit(180000)){throw 'Installer timeout'}
    if($setupProcess.ExitCode -ne 0){throw 'Installer exit code nonzero'}
    $installed=Join-Path $installRoot 'IdleProject.exe'
    if(-not (Test-Path -LiteralPath $installed -PathType Leaf)){throw 'Expected installed executable absent'}
    $file=Get-Item -LiteralPath $installed
    if($file.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected installed executable reparse point'}
    $coreVersion=($ExpectedVersion -split '-',2)[0]
    if($file.VersionInfo.ProductVersion -notmatch ('^'+[regex]::Escape($coreVersion)+'(?:\.0)?(?:[-+].*)?$')){throw 'Installed executable version mismatch'}
    if((Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Digest){throw 'Installer changed'}
    return $installed
}
# Call immediately after ordinary baseline launch and expected native profile creation.
function Assert-HistoricalSetupProfile {
    if(-not(Test-Path -LiteralPath $profile -PathType Container)){throw 'Expected default Setup workspace absent'}
    $p=Get-Item -LiteralPath $profile
    if($p.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected Setup profile reparse point'}
}
# Invoke only on the dedicated disposable hosted VM after both normal application shutdowns.
function Remove-HistoricalSetupProfile {
    if(-not $ownedSetupProfile){throw 'No ownership evidence for Setup profile'}
    if(Get-Process -Name IdleProject -ErrorAction SilentlyContinue){throw 'App process remains'}
    if([IO.Path]::GetFullPath($profile) -ine (Join-Path ([IO.Path]::GetFullPath($appData)) 'IdleProject')){throw 'Unexpected Setup profile path'}
    if(-not(Test-Path -LiteralPath $profile)){return}
    if((Get-Item -LiteralPath $profile).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected Setup profile root reparse point'}
    if(@(Get-ChildItem -LiteralPath $profile -Recurse -Force|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}).Count){throw 'Unexpected Setup profile reparse point'}
    Remove-Item -LiteralPath $profile -Recurse -Force
    if(Test-Path -LiteralPath $profile){throw 'Setup fixture profile remains'}
}
