[CmdletBinding()]
param(
    [Nullable[int]]$Flash,
    [Nullable[int]]$Pro
)

$ErrorActionPreference = 'Stop'
if ($null -eq $Flash -and $null -eq $Pro) {
    throw 'Provide -Flash, -Pro, or both. Official tiers are 3 and 5; allowed range is 1-16.'
}
foreach ($item in @(@{ Name = 'Flash'; Value = $Flash }, @{ Name = 'Pro'; Value = $Pro })) {
    if ($null -ne $item.Value -and ($item.Value -lt 1 -or $item.Value -gt 16)) {
        throw "$($item.Name) candidates must be between 1 and 16."
    }
}

$pluginRoot = Split-Path -Parent $PSScriptRoot
$python = Join-Path $pluginRoot '.venv\Scripts\python.exe'
$configurator = Join-Path $pluginRoot 'python\configure_candidates.py'
$config = Join-Path $env:USERPROFILE '.dsh\turbo-agent\turbo-agent.yaml'

$arguments = @($configurator, '--config', $config)
if ($null -ne $Flash) { $arguments += @('--flash', [string]$Flash) }
if ($null -ne $Pro) { $arguments += @('--pro', [string]$Pro) }

& $python @arguments
if ($LASTEXITCODE -ne 0) {
    throw "Candidate configuration failed with exit code $LASTEXITCODE."
}
Write-Host 'TurboAgent will reload automatically.' -ForegroundColor Green
