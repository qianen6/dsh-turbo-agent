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
& $venvPython (Join-Path $pluginRoot 'python\configure_candidates.py') `
    --config $runtimeConfig --ensure-current-schema
if ($LASTEXITCODE -ne 0) { throw 'Failed to migrate the TurboAgent runtime configuration.' }

$presetSource = Join-Path $pluginRoot 'preset\turbo-agent'
$presetTarget = Join-Path $dshHome '.agent-presets\turbo-agent'
New-Item -ItemType Directory -Force -Path $presetTarget | Out-Null
Copy-Item -Path (Join-Path $presetSource '*') -Destination $presetTarget -Recurse -Force

& $DshCmd plugin --profile $Profile add $pluginRoot
if ($LASTEXITCODE -ne 0) { throw 'DeepSeek Harness rejected the plugin installation.' }

Write-Host 'DSH TurboAgent installed. Restart Harness, then select TurboAgent 模式.' -ForegroundColor Green
