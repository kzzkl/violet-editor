<#
.SYNOPSIS
    Unified verification gate for violet-editor (governance, submodule boundary, frontend, native).
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Frontend
    powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Native
    powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -All
#>
[CmdletBinding()]
param(
    [switch]$Frontend,
    [switch]$Native,
    [switch]$All,
    [string]$NativeConfigurePreset = "windows-vs2022",
    [string]$NativeBuildPreset = "windows-msvc-debug",
    [switch]$AllowDirtySubmodule
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Failures = New-Object System.Collections.Generic.List[string]

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Pass([string]$Message) {
    Write-Host "[PASS] $Message" -ForegroundColor Green
}

function Write-Warn([string]$Message) {
    Write-Host "[WARN] $Message" -ForegroundColor Yellow
}

function Add-Failure([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    $Failures.Add($Message)
}

if (-not $Frontend -and -not $Native -and -not $All) {
    $Frontend = $true
}

if ($All) {
    $Frontend = $true
    $Native = $true
}

# 1. Governance & External Memory Integrity
Write-Step "Checking AI governance & external project memory files"
$RequiredFiles = @(
    "AGENTS.md",
    "docs/architecture.md",
    "docs/rpc_protocol.md",
    "docs/ai_guidelines.md",
    "docs/roadmap.md",
    "docs/memory/status.md",
    "docs/memory/engine_requests.md",
    "docs/memory/pitfalls.md",
    "docs/memory/invariants.md",
    "docs/adr/README.md"
)

$MissingFiles = @()
foreach ($RelPath in $RequiredFiles) {
    $FullPath = Join-Path $RepoRoot $RelPath
    if (-not (Test-Path $FullPath)) {
        $MissingFiles += $RelPath
    }
}

if ($MissingFiles.Count -gt 0) {
    Add-Failure ("Missing required memory/governance files: " + ($MissingFiles -join ", "))
} else {
    Write-Pass "All required governance and external memory files are present."
}

$StatusPath = Join-Path $RepoRoot "docs/memory/status.md"
if (Test-Path $StatusPath) {
    $SessionHeaders = @(Select-String -Path $StatusPath -Pattern '^### \d{4}-\d{2}-\d{2}')
    if ($SessionHeaders.Count -gt 10) {
        Write-Warn "docs/memory/status.md has $($SessionHeaders.Count) session log entries (recommended cap: 10). Consider pruning older entries."
    } else {
        Write-Pass "docs/memory/status.md session log size OK ($($SessionHeaders.Count)/10)."
    }
}

# 2. Engine Submodule Isolation Check (ADR-0003)
Write-Step "Checking external/violet-engine submodule boundary (ADR-0003)"
$EngineDir = Join-Path $RepoRoot "external/violet-engine"
# WHY: In isolated git worktrees where submodules are not initialized, external/violet-engine
# exists as an empty directory without a .git marker; running `git -C $EngineDir` would walk
# upward to the parent worktree and falsely flag frontend/ edits as a dirty submodule (P-009).
$EngineGitMarker = Join-Path $EngineDir ".git"
if (Test-Path $EngineGitMarker) {
    $EngineStatus = @(git -C $EngineDir status --porcelain 2>&1)
    if ($LASTEXITCODE -ne 0) {
        Write-Warn "Could not inspect git status inside external/violet-engine: $($EngineStatus -join ' ')"
    } elseif ($EngineStatus.Count -gt 0) {
        if ($AllowDirtySubmodule) {
            Write-Warn "external/violet-engine has uncommitted changes (allowed via -AllowDirtySubmodule)."
        } else {
            Add-Failure "external/violet-engine has uncommitted changes (violates ADR-0003). Revert or pass -AllowDirtySubmodule if intentionally editing engine hooks."
        }
    } else {
        Write-Pass "external/violet-engine working tree is clean."
    }
} else {
    Write-Warn "external/violet-engine submodule is not initialized in this working tree (expected for frontend-only worktrees); skipping engine dirty check."
}

# 3. Frontend Verification
if ($Frontend) {
    Write-Step "Running Frontend verification (frontend/)"
    $FrontendDir = Join-Path $RepoRoot "frontend"
    $PkgJsonPath = Join-Path $FrontendDir "package.json"
    $Pkg = Get-Content $PkgJsonPath -Raw | ConvertFrom-Json
    $ScriptNames = @($Pkg.scripts.PSObject.Properties.Name)

    Push-Location $FrontendDir
    try {
        $RpcCheckScript = Join-Path $RepoRoot "scripts/check_rpc_contract.mjs"
        if (Test-Path $RpcCheckScript) {
            Write-Host "Running: node scripts/check_rpc_contract.mjs"
            & node $RpcCheckScript
            if ($LASTEXITCODE -ne 0) { Add-Failure "RPC contract drift check failed." } else { Write-Pass "RPC contract drift check passed." }
        }

        if ($ScriptNames -contains "lint") {
            Write-Host "Running: pnpm lint"
            & pnpm lint
            if ($LASTEXITCODE -ne 0) { Add-Failure "Frontend lint failed." } else { Write-Pass "Frontend lint passed." }
        } else {
            Write-Warn "No 'lint' script in frontend/package.json yet (tracked in P0-3)."
        }

        Write-Host "Running: pnpm typecheck"
        & pnpm typecheck
        if ($LASTEXITCODE -ne 0) { Add-Failure "Frontend typecheck failed." } else { Write-Pass "Frontend typecheck passed." }

        if ($ScriptNames -contains "test") {
            Write-Host "Running: pnpm test"
            & pnpm test
            if ($LASTEXITCODE -ne 0) { Add-Failure "Frontend unit tests failed." } else { Write-Pass "Frontend unit tests passed." }
        } else {
            Write-Warn "No 'test' script in frontend/package.json yet (tracked in P0-3)."
        }

        Write-Host "Running: pnpm build"
        & pnpm build
        if ($LASTEXITCODE -ne 0) { Add-Failure "Frontend production build failed." } else { Write-Pass "Frontend build passed." }
    }
    finally {
        Pop-Location
    }
}

# 4. Native C++ Verification
if ($Native) {
    Write-Step "Running Native C++ verification ($NativeConfigurePreset / $NativeBuildPreset)"
    Push-Location $RepoRoot
    try {
        Write-Host "Running: cmake --preset $NativeConfigurePreset"
        & cmake --preset $NativeConfigurePreset
        if ($LASTEXITCODE -ne 0) {
            Add-Failure "CMake configure failed for preset '$NativeConfigurePreset'."
        } else {
            Write-Pass "CMake configure passed."
            Write-Host "Running: cmake --build --preset $NativeBuildPreset"
            & cmake --build --preset $NativeBuildPreset
            if ($LASTEXITCODE -ne 0) {
                Add-Failure "CMake build failed for preset '$NativeBuildPreset'."
            } else {
                Write-Pass "Native C++ build passed."
            }
        }

        $CTestFile = Join-Path $RepoRoot "build/CTestTestfile.cmake"
        if (Test-Path $CTestFile) {
            Write-Host "Running: ctest --test-dir build -C Debug --output-on-failure"
            & ctest --test-dir build -C Debug --output-on-failure
            if ($LASTEXITCODE -ne 0) {
                Add-Failure "Native CTest suite failed."
            } else {
                Write-Pass "Native CTest suite passed."
            }
        } else {
            Write-Warn "No CTest target configured yet (tracked in P0-3)."
        }
    }
    finally {
        Pop-Location
    }
}

Write-Host ""
if ($Failures.Count -gt 0) {
    Write-Host "Verification FAILED with $($Failures.Count) error(s):" -ForegroundColor Red
    foreach ($Err in $Failures) {
        Write-Host "  - $Err" -ForegroundColor Red
    }
    exit 1
}

Write-Host "All verification checks PASSED." -ForegroundColor Green
exit 0
