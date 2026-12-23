param([string]$Godot = "godot", [Nullable[int]]$Seed = $null)
$ErrorActionPreference = "Stop"
$cache = Join-Path $PSScriptRoot "../../.tmp/godot-web"
$game = Join-Path $PSScriptRoot "game"
$dist = Join-Path $PSScriptRoot "dist"
$roaming = $env:APPDATA
$local = $env:LOCALAPPDATA
try {
    node --test "$PSScriptRoot/tools/numbers.test.mjs"
    if ($LASTEXITCODE) { throw "Economic number formatting check failed" }
    if (Test-Path "$cache/web.zip") {
        $env:APPDATA = (Resolve-Path $cache).Path
        $env:LOCALAPPDATA = $env:APPDATA
        $templates = Join-Path $cache "Godot/export_templates/4.7.2.stable"
        New-Item -ItemType Directory -Force -Path $templates | Out-Null
        Copy-Item "$cache/web.zip" "$templates/web_nothreads_release.zip" -Force
    }
    if ($null -ne $Seed) {
        New-Item -ItemType Directory -Force -Path "$PSScriptRoot/.cache" | Out-Null
        & $Godot --headless --path $game --script ../tools/generate.gd -- $Seed
        if ($LASTEXITCODE) { throw "Terrain generation failed" }
        node --import tsx "$PSScriptRoot/tools/terrain.mjs"
        if ($LASTEXITCODE) { throw "Map rendering failed" }
    }
    New-Item -ItemType Directory -Force -Path $dist | Out-Null
    & $Godot --headless --path $game --import
    if ($LASTEXITCODE) { throw "Godot import failed" }
    # A GDScript error can abort a test method without setting a nonzero exit code.
    $logDir = Join-Path $PSScriptRoot ".cache"
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $log = Join-Path $logDir "ui-test.log"
    & $Godot --headless --path $game --log-file $log --quit-after 180 --script ../tools/ui_test.gd
    if ($LASTEXITCODE) { throw "Godot UI tests failed" }
    $report = Get-Content -LiteralPath $log -Raw -Encoding UTF8
    if ($report -match 'SCRIPT ERROR' -or $report -notmatch '(?m)^Atlas UI failures: 0\s*$') {
        throw "Godot UI tests failed or did not finish. See $log"
    }
    & $Godot --headless --path $game --export-release Web ../dist/index.html
    if ($LASTEXITCODE) { throw "Godot export failed" }
    node "$PSScriptRoot/tools/bundle.mjs"
    if ($LASTEXITCODE) { throw "World worker build failed" }
    Copy-Item "$PSScriptRoot/web/*" $dist -Force
    Copy-Item "$game/fonts/OFL.txt" "$dist/NanumGothic-OFL.txt" -Force
} finally {
    $env:APPDATA = $roaming
    $env:LOCALAPPDATA = $local
}
