[CmdletBinding()]
param(
    [string]$DshCmd = 'dsh',
    [string]$Profile = 'web'
)

$ErrorActionPreference = 'Stop'
$pluginRoot = Split-Path -Parent $PSScriptRoot
$python = (Get-Command python -ErrorAction Stop).Source
$venv = Join-Path $pluginRoot '.venv'
$venvPython = Join-Path $venv 'Scripts\python.exe'

if (-not (Test-Path -LiteralPath $venvPython)) {
    & $python -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw 'Failed to create the Python virtual environment.' }
}

& $venvPython -m pip install --disable-pip-version-check --no-input -r (Join-Path $pluginRoot 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Failed to install TurboAgent dependencies.' }

$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$runtimeDir = Join-Path $dshHome 'turbo-agent'
$runtimeConfig = Join-Path $runtimeDir 'turbo-agent.yaml'
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
if (-not (Test-Path -LiteralPath $runtimeConfig)) {
    Copy-Item -LiteralPath (Join-Path $pluginRoot 'turbo-agent.yaml') -Destination $runtimeConfig
}

& $DshCmd plugin --profile $Profile add $pluginRoot
if ($LASTEXITCODE -ne 0) { throw 'DeepSeek Harness rejected the plugin installation.' }

Write-Host 'DSH TurboAgent installed. Restart DeepSeek Harness, then select provider TurboAgent Verified.' -ForegroundColor Green
