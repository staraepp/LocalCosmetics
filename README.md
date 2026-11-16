LocalCosmetics for Vencord
==========================

Wear any banner, avatar, avatar decoration, nameplate, profile effect, profile
colors, name style and badges on your own Discord client. Only you see it.

INSTALL
  Windows: double-click Install-Windows.bat
  Mac:     right-click Install-Mac.command > Open (the first time, macOS asks you to confirm)

  Keep the installer next to the localCosmetics folder.
  The installer needs git and Node.js 22+. On Windows it installs them with
  winget if they are missing. On Mac it tells you what to install.

  Vencord gets built in a folder called VencordSource in your home folder.
  Your existing Vencord settings, plugins and themes are kept: Vencord stores
  them in its own data folder, which the installer never touches.

AFTER INSTALLING
  Discord > Settings > Vencord > Plugins > turn on LocalCosmetics, then open
  its settings (the cog).

UPDATE
  Run the installer again. Do this when Discord updates and something breaks.

REMOVE
  Open a terminal in the VencordSource folder and run:  pnpm uninject
  Then reinstall normal Vencord from vencord.dev if you still want it.

VESKTOP
  The installer patches the normal Discord app. On Vesktop, run the installer
  until the build finishes, skip the patch step, then point Vesktop's
  "Vencord location" setting at VencordSource/dist.
