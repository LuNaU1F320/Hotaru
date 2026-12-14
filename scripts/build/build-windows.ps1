param(
  [switch]$SkipTests,
  [string]$SigningKeyPath = "$PSScriptRoot\..\..\.tauri\hotaru.key"
)

$ErrorActionPreference = "Stop"
$RootDir = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $RootDir

if (-not (Get-Command link.exe -ErrorAction SilentlyContinue)) {
  $vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
  if (Test-Path $vswhere) {
    $vsPath = & $vswhere -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if ($vsPath) {
      $vcvars = Join-Path $vsPath "VC\Auxiliary\Build\vcvars64.bat"
      if (Test-Path $vcvars) {
        Write-Host "[build-windows] Loading MSVC environment from $vcvars"
        cmd /c "`"$vcvars`" && set" | ForEach-Object {
          if ($_ -match "^([^=]+)=(.*)$") {
            [System.Environment]::SetEnvironmentVariable($matches[1], $matches[2])
          }
        }
      }
    }
  }
}

if (-not $SkipTests) {
  Write-Host "[build-windows] Running tests..."
  npm.cmd test
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "[build-windows] Generating NSIS branding assets..."
npm.cmd run nsis:assets
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (Test-Path $SigningKeyPath) {
  $env:TAURI_SIGNING_PRIVATE_KEY = (Resolve-Path $SigningKeyPath).Path
  Write-Host "[build-windows] Using Tauri updater signing key: $env:TAURI_SIGNING_PRIVATE_KEY"
} elseif (-not $env:TAURI_SIGNING_PRIVATE_KEY) {
  Write-Warning "TAURI_SIGNING_PRIVATE_KEY is not set; updater .sig signature will not be generated."
}

Write-Host "[build-windows] Building NSIS installer..."
npx.cmd tauri build --bundles nsis
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$bundleDir = Join-Path $RootDir "src-tauri\target\release\bundle\nsis"
$releaseDir = Join-Path $RootDir "release"
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

$buildVersion = (Get-Content (Join-Path $RootDir "package.json") -Raw | ConvertFrom-Json).version
$exe = Get-ChildItem $bundleDir -Filter "*_${buildVersion}_*-setup.exe" | Select-Object -First 1
$sig = Get-ChildItem $bundleDir -Filter "*_${buildVersion}_*-setup.exe.sig" | Select-Object -First 1

if ($exe) {
  Copy-Item $exe.FullName -Destination (Join-Path $releaseDir $exe.Name) -Force
}

if ($exe -and $sig) {
  Copy-Item $sig.FullName -Destination (Join-Path $releaseDir $sig.Name) -Force
  $pkg = Get-Content (Join-Path $RootDir "package.json") -Raw | ConvertFrom-Json
  $version = $pkg.version
  $sigText = (Get-Content $sig.FullName -Raw).Trim()
  $latest = @{
    version = $version
    notes = "Hotaru v$version Release"
    pub_date = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    platforms = @{
      "windows-x86_64" = @{
        signature = $sigText
        url = "https://github.com/LuNaU1F320/Hotaru/releases/download/v$version/$($exe.Name)"
      }
    }
  } | ConvertTo-Json -Depth 4

  $latestBundlePath = Join-Path $bundleDir "latest.json"
  $latestReleasePath = Join-Path $releaseDir "latest.json"
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($latestBundlePath, $latest, $utf8NoBom)
  [System.IO.File]::WriteAllText($latestReleasePath, $latest, $utf8NoBom)
  Write-Host "[build-windows] Generated updater manifest: $latestReleasePath"
}

Write-Host "[build-windows] Done. Release files staged in: $releaseDir"
