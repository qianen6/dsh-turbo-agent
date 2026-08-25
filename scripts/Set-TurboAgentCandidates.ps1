[CmdletBinding()]
param(
    [Nullable[int]]$Flash,
    [Nullable[int]]$Pro,
    [Nullable[int]]$Vision,
    [ValidateSet('off', 'low', 'high', 'max')]
    [string]$ReasoningEffort
)

$ErrorActionPreference = 'Stop'
if ($null -eq $Flash -and $null -eq $Pro -and $null -eq $Vision -and [string]::IsNullOrWhiteSpace($ReasoningEffort)) {
    throw 'Provide -Flash, -Pro, -Vision, -ReasoningEffort, or a combination. Candidate range is 1-16.'
}
foreach ($item in @(
    @{ Name = 'Flash'; Value = $Flash },
    @{ Name = 'Pro'; Value = $Pro },
    @{ Name = 'Vision'; Value = $Vision }
)) {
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
if ($null -ne $Vision) { $arguments += @('--vision', [string]$Vision) }
if (-not [string]::IsNullOrWhiteSpace($ReasoningEffort)) {
    $arguments += @('--reasoning', $ReasoningEffort)
}

& $python @arguments
if ($LASTEXITCODE -ne 0) {
    throw "Candidate configuration failed with exit code $LASTEXITCODE."
}
Write-Host 'TurboAgent will reload automatically.' -ForegroundColor Green
