#!/bin/bash
# LocalCosmetics installer for macOS.
# Builds Vencord from source with the LocalCosmetics plugin added, then patches Discord.
# Your Vencord settings, enabled plugins and themes are stored separately and are left alone.
# Run it again any time to update.

set -e
cd "$(dirname "$0")"
HERE="$(pwd)"
TARGET="$HOME/VencordSource"

say_step() { printf "\n\033[1m==> %s\033[0m\n" "$1"; }
fail() { printf "\n\033[31m%s\033[0m\n" "$1"; read -r -p "Press Return to close." _; exit 1; }

[ -d "$HERE/localCosmetics" ] || fail "The localCosmetics folder is missing. Keep this installer next to it."

say_step "Checking for git"
if ! xcode-select -p >/dev/null 2>&1 || ! command -v git >/dev/null 2>&1; then
    xcode-select --install >/dev/null 2>&1 || true
    fail "Apple's developer tools (which include git) are being installed. Finish that window, then run this installer again."
fi

say_step "Checking for Node.js 22 or newer"
node_major() { node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0; }
if [ "$(node_major)" -lt 22 ]; then
    if command -v brew >/dev/null 2>&1; then
        brew install node
    else
        open "https://nodejs.org/en/download"
        fail "Node.js 22 or newer is needed. Install it from the page that just opened, then run this installer again."
    fi
fi
[ "$(node_major)" -ge 22 ] || fail "Node.js is still older than 22. Update it, then run this installer again."

if command -v pnpm >/dev/null 2>&1; then
    PNPM=(pnpm)
else
    PNPM=(npx --yes pnpm)
fi

say_step "Getting Vencord"
if [ -d "$TARGET/.git" ]; then
    git -C "$TARGET" pull --ff-only || fail "Could not update $TARGET. If you changed files in there, undo that or delete the folder and run this again."
else
    git clone https://github.com/Vendicated/Vencord "$TARGET"
fi

say_step "Adding LocalCosmetics"
mkdir -p "$TARGET/src/userplugins"
rm -rf "$TARGET/src/userplugins/localCosmetics"
cp -R "$HERE/localCosmetics" "$TARGET/src/userplugins/localCosmetics"

say_step "Building (this takes a minute)"
cd "$TARGET"
"${PNPM[@]}" install --frozen-lockfile
"${PNPM[@]}" build

say_step "Patching Discord"
echo "Quit Discord completely first (Cmd+Q), then press Return."
read -r _
"${PNPM[@]}" inject

printf "\n\033[32mDone.\033[0m Open Discord, go to Settings > Vencord > Plugins and turn on LocalCosmetics.\n"
read -r -p "Press Return to close." _
