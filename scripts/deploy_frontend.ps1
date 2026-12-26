$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$target = Join-Path $root 'backend\static'
$stage = Join-Path $root 'backend\static_staging'
$backup = Join-Path $root 'backend\static_previous'
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'Install Node.js and npm first.' }
Push-Location $frontend
try {
    if (Test-Path -LiteralPath 'package-lock.json') { npm ci } else { npm install }
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed. Existing deployment is unchanged.' }
    if (-not (Test-Path -LiteralPath 'dist\index.html')) { throw 'Missing build output.' }
} finally { Pop-Location }
# Validate fixed paths before replacing generated deployment directories.
foreach ($path in @($target, $stage, $backup)) {
    $full = [System.IO.Path]::GetFullPath($path)
    $parent = [System.IO.Path]::GetDirectoryName($full)
    if ($parent -ne (Join-Path $root 'backend')) { throw 'Unexpected deployment path.' }
    if (Test-Path -LiteralPath $path) {
        $item = Get-Item -LiteralPath $path -Force
        if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'Deployment path is a link.' }
    }
}
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
Copy-Item -LiteralPath (Join-Path $frontend 'dist') -Destination $stage -Recurse
if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Recurse -Force }
if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination $backup }
try { Move-Item -LiteralPath $stage -Destination $target }
catch {
    if ((Test-Path -LiteralPath $backup) -and -not (Test-Path -LiteralPath $target)) {
        Move-Item -LiteralPath $backup -Destination $target
    }
    throw
}
Write-Host 'Frontend deployed locally. Debug run_backend.py and open http://127.0.0.1:8000'
