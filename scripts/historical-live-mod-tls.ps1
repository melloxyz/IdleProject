# Only dot-sourced by the guarded hosted live Mod pilot.
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_WORKFLOW -ne 'Historical live Mod feasibility' -or $env:GITHUB_REPOSITORY -ne 'melloxyz/IdleProject' -or $env:GITHUB_HEAD_REF -ne 'feat/as4-distribution-security' -or $env:GITHUB_EVENT_NAME -ne 'pull_request' -or $env:RUNNER_OS -ne 'Windows'){throw 'Hosted pilot only'}
$stage='https-fixture'
$fixtureRoot=Join-Path $root 'tls'
New-Item -ItemType Directory -Path $fixtureRoot|Out-Null
$openssl=Get-Command openssl.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1 -ExpandProperty Source
if(-not (Test-Path -LiteralPath $openssl -PathType Leaf)){throw 'OpenSSL executable missing'}
$caKey=Join-Path $fixtureRoot 'ca.key'
$caPem=Join-Path $fixtureRoot 'ca.pem'
$caDer=Join-Path $fixtureRoot 'ca.cer'
$leafKey=Join-Path $fixtureRoot 'leaf.key'
$leafCsr=Join-Path $fixtureRoot 'leaf.csr'
$leafPem=Join-Path $fixtureRoot 'leaf.pem'
$ext=Join-Path $fixtureRoot 'leaf.ext'
$cn='AS4 disposable '+[guid]::NewGuid().ToString('N')
[IO.File]::WriteAllLines($ext,@('basicConstraints=critical,CA:FALSE','keyUsage=critical,digitalSignature,keyEncipherment','extendedKeyUsage=serverAuth','subjectAltName=IP:127.0.0.1'),[Text.Encoding]::ASCII)
$priorErrorPreference=$ErrorActionPreference
try {
  $ErrorActionPreference='Continue'
  & $openssl req -x509 -newkey rsa:2048 -nodes -keyout $caKey -out $caPem -days 1 -subj "/CN=$cn" -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign' 2>&1 | Out-Null
  if($LASTEXITCODE){throw 'CA generation failed'}
  & $openssl req -new -newkey rsa:2048 -nodes -keyout $leafKey -out $leafCsr -subj '/CN=127.0.0.1' 2>&1 | Out-Null
  if($LASTEXITCODE){throw 'Leaf generation failed'}
  & $openssl x509 -req -in $leafCsr -CA $caPem -CAkey $caKey -CAcreateserial -days 1 -out $leafPem -extfile $ext 2>&1|Out-Null
  if($LASTEXITCODE){throw 'Leaf signing failed'}
  & $openssl verify -CAfile $caPem -purpose sslserver -verify_ip 127.0.0.1 $leafPem
  if($LASTEXITCODE){throw 'Leaf chain verification failed'}
  & $openssl x509 -in $caPem -outform DER -out $caDer
  if($LASTEXITCODE){throw 'CA encoding failed'}
}finally{$ErrorActionPreference=$priorErrorPreference}
Remove-Item -LiteralPath $caKey -Force
# The runner is a dedicated ephemeral VM. Never change trust on a workstation.
# LocalMachine avoids interactive CurrentUser root-approval UI; only the fresh
# synthetic CA is installed, and its signing key has already been destroyed.
$stage='https-trust-install'
Write-Host 'TLS_STAGE trust-install'
$principal=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Disposable runner administrator required'}
$cert=[Security.Cryptography.X509Certificates.X509Certificate2]::new($caDer)
$certThumb=$cert.Thumbprint
if($certThumb -notmatch '^[0-9A-F]{40}$'){throw 'Invalid CA thumbprint'}
$certPath='Cert:\LocalMachine\Root\'+$certThumb
if(Test-Path -LiteralPath $certPath){$certThumb=$null;throw 'Unexpected existing synthetic CA'}
$certUtil=Join-Path $env:SystemRoot 'System32\certutil.exe'
if(-not(Test-Path -LiteralPath $certUtil -PathType Leaf)){throw 'Windows certutil missing'}
$install=Start-Process -FilePath $certUtil -ArgumentList @('-addstore','Root',('"{0}"' -f $caDer)) -WindowStyle Hidden -PassThru
$null=$install.Handle
if(-not $install.WaitForExit(30000)){
  $install.Kill()
  if(-not $install.WaitForExit(5000)){throw 'Owned certificate installer did not exit'}
  throw 'Certificate installation timed out'
}
if($install.ExitCode -ne 0 -or -not(Test-Path -LiteralPath $certPath)){throw 'Certificate installation failed'}
$trusted=Get-Item -LiteralPath $certPath
if($trusted.Thumbprint -ne $certThumb -or $trusted.HasPrivateKey){throw 'Unexpected trusted certificate'}
$steps.Add('disposable-ca-installed')
$stage='https-server-start'
Write-Host 'TLS_STAGE server-start'
$fixtureScript=Join-Path $PSScriptRoot 'historical-live-mod-fixture.mjs'
node $fixtureScript package $fixtureRoot
if($LASTEXITCODE){throw 'Fixture package generation failed'}
$fixture=Join-Path $fixtureRoot 'synthetic.idleext'
$packageHash=(Get-FileHash -LiteralPath $fixture).Hash.ToLowerInvariant()
$nodeExe=Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1 -ExpandProperty Source
$server=Start-Process -FilePath $nodeExe -ArgumentList @(('"{0}"' -f $fixtureScript),'serve',('"{0}"' -f $fixtureRoot)) -PassThru -WindowStyle Hidden
$null=$server.Handle
$null=Wait-Until {if($server.HasExited){throw 'HTTPS server exited'};Test-Path -LiteralPath (Join-Path $fixtureRoot 'ready.txt')} 'loopback HTTPS ready'
Write-Host 'TLS_STAGE server-ready'
function Start-LiveAccounts([string]$Prefix){
  foreach($letter in @('A','B')){
    $phase=$Prefix+'-'+$letter
    Write-Host ("TLS_STAGE receipt-"+$phase)
    [IO.File]::WriteAllText((Join-Path $fixtureRoot 'phase.txt'),$phase,[Text.Encoding]::ASCII)
    Click-Named @('AS4 Fixture '+$letter)
    Click-Named @('Iniciar','Start') 'MenuItem'
    $receipt=Join-Path $fixtureRoot ($phase+'.json')
    $null=Wait-Until {Test-Path -LiteralPath $receipt} ('HTTPS receipt '+$phase) 45
    $r=Get-Content -LiteralPath $receipt -Raw|ConvertFrom-Json
    if($r.phase -ne $phase -or $r.secure -ne $true -or $r.isolatedCookie -ne $true -or $r.ok -ne $true){throw 'HTTPS receipt mismatch'}
    $steps.Add('https-'+$phase)
  }
}
function Assert-LivePanel([bool]$Present){
  $expected=if($Present){'present'}else{'absent'}
  Write-Host ('PANEL_EXPECT '+$expected)
  function Read-PanelState {
    $w=$ae::FromHandle($mainWindow)
    $all=$w.FindAll($desc,[System.Windows.Automation.Condition]::TrueCondition)
    $title=@($all|Where-Object {$_.Current.Name -eq 'AS4 live panel receipt'})
    $body=@($all|Where-Object {$_.Current.Name -eq 'Synthetic capability visible'})
    $absent=@($all|Where-Object {$_.Current.Name -in @('Nenhum painel suportado','No supported panel')})
    $visibleTitle=@($title|Where-Object {-not $_.Current.IsOffscreen}).Count
    $visibleBody=@($body|Where-Object {-not $_.Current.IsOffscreen}).Count
    if($Present -and $title.Count -gt 0 -and $body.Count -gt 0 -and ($visibleTitle -eq 0 -or $visibleBody -eq 0)){
      foreach($element in @($title+$body)){
        $scroll=$null
        if($element.Current.IsOffscreen -and $element.TryGetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)){$scroll.ScrollIntoView()}
      }
    }
    [pscustomobject]@{title=$title.Count;body=$body.Count;absent=$absent.Count;visibleTitle=$visibleTitle;visibleBody=$visibleBody}
  }
  function Panel-State {
    $v=Read-PanelState
    if($Present){return ($v.visibleTitle -ge 1 -and $v.visibleBody -ge 1 -and $v.absent -eq 0)}
    # Offscreen content is still content; never accept a hidden retained panel.
    return ($v.title -eq 0 -and $v.body -eq 0 -and $v.absent -ge 1)
  }
  try{
    $null=Wait-Until {Panel-State} ('live panel '+$expected)
    for($i=0;$i -lt 4;$i++){Start-Sleep -Milliseconds 250;if(-not (Panel-State)){throw 'Live panel state unstable'}}
    Write-Host ('PANEL_PASS '+$expected)
  }catch{
    $v=Read-PanelState
    Write-Host ('PANEL_COUNTS '+($v|ConvertTo-Json -Compress))
    throw
  }
}
