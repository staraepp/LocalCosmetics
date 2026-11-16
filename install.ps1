# LocalCosmetics installer for Windows.
# Builds Vencord from source with the LocalCosmetics plugin added, then patches Discord.
# Your Vencord settings, enabled plugins and themes are stored separately and are left alone.
# Run it again any time to update.

$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Target = Join-Path $env:USERPROFILE "VencordSource"
$Plugin = Join-Path $Here "localCosmetics"

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }
function Check($what) { if ($LASTEXITCODE -ne 0) { Fail "$what failed. Scroll up to see why." } }
function Has($name) { return [bool](Get-Command $name -ErrorAction SilentlyContinue) }
function RefreshPath {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function NodeMajor {
    if (-not (Has "node")) { return 0 }
    return [int](node -p "process.versions.node.split('.')[0]")
}
function WingetInstall($id, $label) {
    if (-not (Has "winget")) { Fail "$label is needed and winget is not available to install it. Install $label yourself, then run this again." }
    winget install --id $id -e --accept-source-agreements --accept-package-agreements
    RefreshPath
}

if (-not (Test-Path $Plugin)) { Fail "The localCosmetics folder is missing. Keep this installer next to it." }

Step "Checking for git"
if (-not (Has "git")) { WingetInstall "Git.Git" "Git" }
if (-not (Has "git")) { Fail "Git was installed but is not on PATH yet. Close this window and run the installer again." }

Step "Checking for Node.js 22 or newer"
if ((NodeMajor) -lt 22) { WingetInstall "OpenJS.NodeJS.LTS" "Node.js" }
if ((NodeMajor) -lt 22) { Fail "Node.js 22 or newer is not on PATH yet. Close this window and run the installer again." }

if (Has "pnpm") { function Pnpm { pnpm @args } } else { function Pnpm { npx --yes pnpm @args } }

Step "Getting Vencord"
if (Test-Path (Join-Path $Target ".git")) {
    git -C $Target pull --ff-only
    Check "Updating Vencord"
} else {
    git clone https://github.com/Vendicated/Vencord $Target
    Check "Downloading Vencord"
}

Step "Adding LocalCosmetics"
$UserPlugins = Join-Path $Target "src\userplugins"
$Dest = Join-Path $UserPlugins "localCosmetics"
New-Item -ItemType Directory -Force -Path $UserPlugins | Out-Null
if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
Copy-Item -Recurse $Plugin $Dest

Step "Building (this takes a minute)"
Set-Location $Target
Pnpm install --frozen-lockfile
Check "Installing dependencies"
Pnpm build
Check "Building Vencord"

Step "Patching Discord"
Read-Host "Close Discord completely first (right-click its tray icon > Quit Discord), then press Enter"
Pnpm inject
Check "Patching Discord"

Write-Host "`nDone. Open Discord, go to Settings > Vencord > Plugins and turn on LocalCosmetics." -ForegroundColor Green
