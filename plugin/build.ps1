# Flowline - one command: dependencies, plugin build, installer.
#   powershell -ExecutionPolicy Bypass -File build.ps1
# Output: dist\Flowline-Setup-<version>.exe
# Build files go to C:\lfbuild on purpose (outside OneDrive: hundreds of MB).

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$work = "C:\lfbuild"
$deps = "$work\vcpkg_installed"
$build = "$work\plugin"

function Find-Tool($candidates, $name) {
    foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
    throw "$name nije pronađen. Instalirajte ga (vidi README.md)."
}

# Visual Studio (C++ workload) and the vcpkg that ships with it
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vs = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw "Visual Studio sa C++ alatima nije pronađen." }
$vsMajor = (& $vswhere -latest -products * -property catalog_productLineVersion)
$vcpkg = Find-Tool @("$vs\VC\vcpkg\vcpkg.exe", (Get-Command vcpkg -ErrorAction SilentlyContinue).Source) "vcpkg"
$iscc = Find-Tool @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") "Inno Setup 6"
$generator = switch ($vsMajor) { "2026" { "Visual Studio 18 2026" } "2022" { "Visual Studio 17 2022" } default { "Visual Studio 18 2026" } }

New-Item -ItemType Directory -Force $work | Out-Null

Write-Host "1/4 Zavisnosti (libdatachannel, Opus)..." -ForegroundColor Cyan
Push-Location $root
& $vcpkg install --triplet x64-windows-static --x-install-root=$deps
if ($LASTEXITCODE -ne 0) { throw "vcpkg install nije uspeo" }
Pop-Location

Write-Host "2/4 CMake konfiguracija..." -ForegroundColor Cyan
cmake -S $root -B $build -G $generator -A x64 -DCMAKE_PREFIX_PATH="$deps\x64-windows-static"
if ($LASTEXITCODE -ne 0) { throw "CMake konfiguracija nije uspela" }

Write-Host "3/4 Build (VST3 + Standalone)..." -ForegroundColor Cyan
foreach ($t in "LeFlowLive_VST3", "LeFlowLive_Standalone") {
    cmake --build $build --config Release --target $t --parallel
    if ($LASTEXITCODE -ne 0) { throw "Build $t nije uspeo" }
}

Write-Host "4/4 Installer..." -ForegroundColor Cyan
# the version comes from project(... VERSION x.y.z) in CMakeLists.txt, same as the plugin's
$version = [regex]::Match((Get-Content "$root\CMakeLists.txt" -Raw), 'project\(LeFlowLive VERSION ([0-9.]+)').Groups[1].Value
& $iscc "/DBuildDir=$build\LeFlowLive_artefacts\Release" "/DAppVersion=$version" "$root\installer\flowline.iss"
if ($LASTEXITCODE -ne 0) { throw "Installer nije napravljen" }

Write-Host ""
Write-Host "Gotovo:" -ForegroundColor Green
Get-ChildItem "$root\dist\*.exe" | ForEach-Object { Write-Host "  $($_.FullName)" }
