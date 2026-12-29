"""Exercise runner cleanup blocks with a fake Docker command, without databases."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]


@pytest.mark.parametrize(
    ("mode", "scenario", "expected_error", "expected_status", "removes"),
    [
        ("matrix", "success", False, "passed", 1),
        ("matrix", "remove-failed", True, "failed", 1),
        ("matrix", "body-and-remove-failed", True, "failed", 1),
        ("matrix", "owner-mismatch", True, "failed", 0),
        ("matrix", "absent", False, "passed", 0),
        ("live", "success", False, None, 1),
    ],
    ids=[
        "matrix-success",
        "matrix-remove-failed",
        "matrix-body-and-remove-failed",
        "matrix-owner-mismatch",
        "matrix-absent",
        "live-success",
    ],
)
def test_owned_database_cleanup(
    tmp_path: Path,
    mode: str,
    scenario: str,
    expected_error: bool,
    expected_status: str | None,
    removes: int,
) -> None:
    probe = tmp_path / "cleanup-probe.ps1"
    shutil.copy2(
        ROOT / "scripts/cleanup-ci-mysql.ps1", tmp_path / "cleanup-ci-mysql.ps1"
    )
    probe.write_text(
        r"""
param([string]$Source, [string]$Mode, [string]$Scenario)
$ErrorActionPreference = 'Stop'
$tokens = $null; $parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile(
    $Source, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'Runner parsing failed' }
$matches = @($ast.FindAll({param($node)
    if ($node -isnot [Management.Automation.Language.TryStatementAst]) { return $false }
    if ($Mode -eq 'matrix') {
        return $null -ne $node.Finally -and
            $node.Finally.Extent.Text.Contains(
                '$cleanupClock = [Diagnostics.Stopwatch]::StartNew()')
    }
    return $node.Body.Extent.Text.Contains('throw "container ownership changed"')
}, $true))
if ($matches.Count -ne 1) { throw 'Expected one runner cleanup block' }
$text = if ($Mode -eq 'matrix') {
    $matches[0].Finally.Extent.Text
} else { $matches[0].Body.Extent.Text }
if ($Scenario -eq 'body-and-remove-failed') {
    $catchClause = if ($matches[0].CatchClauses.Count) {
        $matches[0].CatchClauses[0].Extent.Text
    } else { '' }
    $text = '{ try { throw "simulated matrix test failure" } ' +
        $catchClause + ' finally ' + $text + ' }'
}
$script:probeScriptRoot = $PSScriptRoot
# Extracted blocks have no source filename; bind their script root to the copied helper.
$block = [scriptblock]::Create(
    '$PSScriptRoot = $script:probeScriptRoot' + "`n" +
    $text.Substring(1, $text.Length - 2))
$runIdentifier = 'a' * 32; $containerId = 'b' * 64
$containerName = if ($Mode -eq 'matrix') {
    'clsen-mysql-matrix-1234-aaaaaaaaaaaa-8-4'
} else { "clsen-catalog-live-$runIdentifier" }
$containerStarted = $true
$matrixFailure = $null
$script:dockerCommand = [pscustomobject]@{Source='docker'}
$dockerCommand = $script:dockerCommand
$calls = [Collections.Generic.List[string]]::new()
$timings = [Collections.Generic.List[object]]::new()
$startupClock = [Diagnostics.Stopwatch]::new()
$migrationClock = [object]::new(); $testClock = [object]::new()
$version = '8.4'; $testStatus = 'passed'
function Write-MatrixTiming {
    param($Version, $Phase, $Status, $ElapsedSeconds)
    if ($Phase -eq 'cleanup') { $timings.Add(@{phase=$Phase;status=$Status}) }
}
# This mock never invokes an executable, touches a host container or reads credentials.
function docker {
    $parts = @($args | ForEach-Object { [string]$_ })
    $calls.Add(($parts -join ' ')); $global:LASTEXITCODE = 0
    if ($parts[0] -eq 'container') {
        if ($Scenario -ne 'absent') { return $containerId }
        return
    }
    if ($parts[0] -eq 'inspect') {
        if ($Scenario -eq 'absent') { $global:LASTEXITCODE=1; return 'not found' }
        if ($parts[2] -eq '{{.Id}}') { return $containerId }
        $label = if ($Mode -eq 'matrix') {
            'clsen.mysql-matrix.run'
        } else { 'clsen.catalog-live.run' }
        if (-not $parts[2].Contains($label)) {
            throw 'Unexpected ownership label query'
        }
        if ($Scenario -eq 'owner-mismatch') { return 'different-run' }
        return $runIdentifier
    }
    if ($parts[0] -eq 'rm') {
        if ($Scenario -in @('remove-failed', 'body-and-remove-failed')) {
            $global:LASTEXITCODE=1; return 'simulated removal failure'
        }
        return $containerId
    }
    throw 'Unexpected Docker operation'
}
$caught = $false; $caughtError = $null
try { . $block } catch { $caught = $true; $caughtError = $_.Exception.Message }
$status = if ($timings.Count) { $timings[$timings.Count-1].status } else { $null }
@{caught=$caught;error=$caughtError;status=$status;calls=@($calls.ToArray())} |
    ConvertTo-Json -Compress
""",
        encoding="utf-8",
    )
    source = (
        ROOT
        / "scripts"
        / (
            "test-mysql-matrix.ps1"
            if mode == "matrix"
            else "run-product-catalog-live-e2e.ps1"
        )
    )
    completed = subprocess.run(
        [
            "pwsh",
            "-NoProfile",
            "-File",
            str(probe),
            "-Source",
            str(source),
            "-Mode",
            mode,
            "-Scenario",
            scenario,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=30,
        check=False,
    )
    assert completed.returncode == 0, completed.stdout + completed.stderr
    result = json.loads(
        next(
            line
            for line in reversed(completed.stdout.splitlines())
            if line.startswith("{")
        )
    )
    assert result["caught"] is expected_error, result
    assert result["status"] == expected_status, result
    removal_calls = [call for call in result["calls"] if call.startswith("rm ")]
    assert len(removal_calls) == removes
    assert all("--volumes" in call.split() for call in removal_calls)
    if scenario == "body-and-remove-failed":
        assert "simulated matrix test failure" in result["error"], result
        assert "Could not remove the disposable MySQL container." in result["error"], (
            result
        )
