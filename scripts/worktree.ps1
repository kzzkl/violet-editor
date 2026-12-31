<#
.SYNOPSIS
    Manage isolated git worktrees for parallel AI agent slices in violet-editor.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/worktree.ps1 -Action New -Slice fe-2 -Slug material-pro
    powershell -ExecutionPolicy Bypass -File scripts/worktree.ps1 -Action List
    powershell -ExecutionPolicy Bypass -File scripts/worktree.ps1 -Action Remove -Slice fe-2 -DeleteBranch
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("New", "List", "Remove")]
    [string]$Action,

    [string]$Slice,
    [string]$Slug,
    [string]$BaseRef = "main",
    [switch]$SkipInstall,
    [switch]$DeleteBranch,
    [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ParentDir = Split-Path -Parent $RepoRoot

function Normalize-Token([string]$Value) {
    return ($Value.Trim().ToLowerInvariant() -replace '[^a-z0-9-]+', '-').Trim('-')
}

if ($Action -eq "List") {
    & git -C $RepoRoot worktree list
    exit $LASTEXITCODE
}

if ([string]::IsNullOrWhiteSpace($Slice)) {
    throw "Parameter -Slice is required for Action '$Action' (e.g. -Slice fe-4)."
}

$SliceToken = Normalize-Token $Slice
$WorktreePath = Join-Path $ParentDir ("violet-wt-" + $SliceToken)

if ($Action -eq "New") {
    $SlugToken = if ([string]::IsNullOrWhiteSpace($Slug)) { "slice" } else { Normalize-Token $Slug }
    $BranchName = "feat/$SliceToken-$SlugToken"

    if (Test-Path $WorktreePath) {
        throw "Worktree directory already exists: $WorktreePath"
    }

    Write-Host "==> Creating worktree '$WorktreePath' on branch '$BranchName' from '$BaseRef'" -ForegroundColor Cyan
    & git -C $RepoRoot worktree add -b $BranchName $WorktreePath $BaseRef
    if ($LASTEXITCODE -ne 0) {
        throw "git worktree add failed."
    }

    if (-not $SkipInstall) {
        $FrontendDir = Join-Path $WorktreePath "frontend"
        if (Test-Path (Join-Path $FrontendDir "package.json")) {
            Write-Host "==> Installing frontend dependencies via pnpm.cmd --prefer-offline" -ForegroundColor Cyan
            Push-Location $FrontendDir
            try {
                & pnpm.cmd install --prefer-offline
                if ($LASTEXITCODE -ne 0) {
                    Write-Warning "pnpm.cmd install --prefer-offline returned exit code $LASTEXITCODE."
                }
            }
            finally {
                Pop-Location
            }
        }
    }

    Write-Host ""
    Write-Host "[PASS] Worktree ready:" -ForegroundColor Green
    Write-Host "  Path:   $WorktreePath"
    Write-Host "  Branch: $BranchName"
    Write-Host "  Rule:   Do not edit docs/memory/status.md or docs/roadmap.md on parallel worker branches; update them when integrating into main."
    exit 0
}

if ($Action -eq "Remove") {
    $BranchToDelete = $null
    if ($DeleteBranch -and (Test-Path $WorktreePath)) {
        $BranchToDelete = (& git -C $WorktreePath branch --show-current).Trim()
    }

    if (Test-Path $WorktreePath) {
        Write-Host "==> Removing worktree '$WorktreePath'" -ForegroundColor Cyan
        $RemoveArgs = @("-C", $RepoRoot, "worktree", "remove")
        if ($Force) { $RemoveArgs += "--force" }
        $RemoveArgs += $WorktreePath
        & git @RemoveArgs
        if ($LASTEXITCODE -ne 0) {
            throw "git worktree remove failed. Pass -Force if you intentionally want to discard uncommitted edits."
        }
    } else {
        Write-Warning "Worktree path does not exist: $WorktreePath"
    }

    & git -C $RepoRoot worktree prune

    if ($DeleteBranch -and -not [string]::IsNullOrWhiteSpace($BranchToDelete) -and $BranchToDelete -ne "main") {
        Write-Host "==> Deleting branch '$BranchToDelete'" -ForegroundColor Cyan
        $DeleteFlag = if ($Force) { "-D" } else { "-d" }
        & git -C $RepoRoot branch $DeleteFlag $BranchToDelete
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Could not delete branch '$BranchToDelete' (it may not be merged yet)."
        }
    }

    Write-Host "[PASS] Cleanup complete." -ForegroundColor Green
    exit 0
}
