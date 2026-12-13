#requires -Version 5.1
<#
.SYNOPSIS
  Read-only JOJO node preflight and optionally stage source repositories.
.DESCRIPTION
  Defaults to inspection only. -Apply creates a local workspace and clones missing
  repositories, but never starts services, writes secrets, changes firewall rules,
  runs migrations, or overwrites existing checkouts.
.EXAMPLE
  pwsh -File .\scripts\windows\Prepare-JOJO-Node.ps1 -Role BOSS
.EXAMPLE
  pwsh -File .\scripts\windows\Prepare-JOJO-Node.ps1 -Role TITAN -Apply
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)]
  [ValidateSet('BOSS','TITAN')]
  [string]$Role,
  [string]$WorkspaceRoot='C:\JOJO_WORKSPACE',
  [switch]$Apply
)
$ErrorActionPreference='Stop'
$targetRepos = if ($Role -eq 'BOSS') {
  @('jojo-unified-platform')
} else {
  @('jojo-unified-platform','sovereign-mobile-app')
}
function Get-LocalPort {
  param([int]$Port)
  try {
    return @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue).Count -gt 0
  } catch { return $false }
}
$ports = [ordered]@{}
foreach($p in @(9379,9390,9381,20128,5678,11434,5432,6379,8088)) {
  $ports[[string]$p] = Get-LocalPort $p
}
$disk = Get-PSDrive -Name C -ErrorAction SilentlyContinue
$cmds = [ordered]@{}
foreach($name in @('git','node','npm','pnpm','docker','ollama','pwsh')) {
  $found = Get-Command $name -ErrorAction SilentlyContinue
  $cmds[$name] = [bool]$found
}
$repos = @()
foreach($name in $targetRepos) {
  $path = Join-Path (Join-Path $WorkspaceRoot 'repos') $name
  $status = if(Test-Path (Join-Path $path '.git')) {'existing'} elseif(Test-Path $path) {'path-occupied'} else {'missing'}
  if($Apply -and $status -eq 'missing') {
    if(-not $cmds.git) { $status='blocked-git-not-installed' }
    else {
      New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
      & git clone --depth 1 "https://github.com/Dodgeqtr/$name.git" $path
      if($LASTEXITCODE -eq 0) {$status='cloned'} else {$status='clone-failed-check-git-credentials'}
    }
  }
  $repos += [pscustomobject]@{name=$name; path=$path; status=$status}
}
$report=[ordered]@{
  checked_at=(Get-Date).ToString('o')
  machine=$env:COMPUTERNAME
  role=$Role
  mode=$(if($Apply){'stage-only'}else{'inspect-only'})
  workspace=$WorkspaceRoot
  free_c_gb=$(if($disk){[math]::Round($disk.Free/1GB,2)}else{$null})
  tool_available=$cmds
  listening_ports=$ports
  repositories=$repos
  warning='No live integration or production readiness is implied. Review existing services/ports before deployment. Never put secrets in Git.'
}
$json=$report | ConvertTo-Json -Depth 8
Write-Output $json
if($Apply) {
  New-Item -ItemType Directory -Force -Path (Join-Path $WorkspaceRoot 'reports') | Out-Null
  $file=Join-Path (Join-Path $WorkspaceRoot 'reports') ("preflight-$Role-"+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.json')
  $json | Set-Content -LiteralPath $file -Encoding UTF8
  Write-Output "Saved local report: $file"
}
