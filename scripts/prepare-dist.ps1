$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root "dist"

if (Test-Path $Dist) { Remove-Item $Dist -Recurse -Force }
New-Item -ItemType Directory -Path $Dist | Out-Null

Copy-Item (Join-Path $Root "index.html") $Dist

foreach ($Folder in @("src", "assets", "vendor\monaco\vs")) {
    $Source = Join-Path $Root $Folder
    if (-not (Test-Path $Source)) { throw "Missing folder: $Folder" }
    $Target = Join-Path $Dist $Folder
    New-Item -ItemType Directory -Path (Split-Path -Parent $Target) -Force | Out-Null
    Copy-Item $Source $Target -Recurse -Force
}

Write-Host "Prepared ashPad frontend at $Dist"
