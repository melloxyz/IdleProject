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
$cert=[Security.Cryptography.X509Certificates.X509Certificate2]::new($caDer)
if(Test-Path -LiteralPath ('Cert:\CurrentUser\Root\'+$cert.Thumbprint)){throw 'Unexpected existing synthetic CA'}
$certThumb=$cert.Thumbprint
$certImported=Import-Certificate -FilePath $caDer -CertStoreLocation 'Cert:\CurrentUser\Root'
if($certImported.Thumbprint -ne $certThumb){throw 'Unexpected imported certificate'}
$steps.Add('disposable-ca-installed')
$fixtureScript=Join-Path $PSScriptRoot 'historical-live-mod-fixture.mjs'
node $fixtureScript package $fixtureRoot
if($LASTEXITCODE){throw 'Fixture package generation failed'}
$fixture=Join-Path $fixtureRoot 'synthetic.idleext'
$packageHash=(Get-FileHash -LiteralPath $fixture).Hash.ToLowerInvariant()
$nodeExe=Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1 -ExpandProperty Source
$server=Start-Process -FilePath $nodeExe -ArgumentList @(('"{0}"' -f $fixtureScript),'serve',('"{0}"' -f $fixtureRoot)) -PassThru -WindowStyle Hidden
$null=$server.Handle
$null=Wait-Until {if($server.HasExited){throw 'HTTPS server exited'};Test-Path -LiteralPath (Join-Path $fixtureRoot 'ready.txt')} 'loopback HTTPS ready'
function Start-LiveAccounts([string]$Prefix){
  foreach($letter in @('A','B')){
    $phase=$Prefix+'-'+$letter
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
  function Panel-State {
    $w=$ae::FromHandle($mainWindow)
    $texts=@($w.FindAll($desc,[System.Windows.Automation.Condition]::TrueCondition)|Where-Object {-not $_.Current.IsOffscreen}|ForEach-Object {$_.Current.Name})
    $title=@($texts|Where-Object {$_ -eq 'AS4 live panel receipt'}).Count
    $body=@($texts|Where-Object {$_ -eq 'Synthetic capability visible'}).Count
    $absent=@($texts|Where-Object {$_ -in @('Nenhum painel suportado','No supported panel')}).Count
    if($Present){return ($title -ge 1 -and $body -ge 1 -and $absent -eq 0)}
    return ($title -eq 0 -and $body -eq 0 -and $absent -ge 1)
  }
  $null=Wait-Until {Panel-State} 'live panel state'
  for($i=0;$i -lt 4;$i++){Start-Sleep -Milliseconds 250;if(-not (Panel-State)){throw 'Live panel state unstable'}}
}
