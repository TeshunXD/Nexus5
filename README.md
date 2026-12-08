# Nexus Launcher

A Windows game launcher for Scratch games, in the style of Steam and Epic. Games stream into the built-in **Nexus Player** and play from memory. Nothing is ever downloaded as an `.sb3` or unpacked on disk.

- **Store** with a featured carousel, a "Jump back in" row, genre filters and search
- **Library** with play time, last played, favorites, an offline filter, a big PLAY/STOP button, and per-game details and controls
- **Games open in their own window**, like a real game: a loading screen with stream progress, a **Shift+Tab overlay** (resume, restart, fullscreen, exit) and F11 fullscreen
- **Controller support** (Xbox, PlayStation, etc.)
- **Cloud-variable saves**, kept per game on the PC
- **Encrypted packages**: each game is split into 4 MB AES-256-GCM chunks with hashed file names. Decryption happens in the app's main process, so web pages never see the keys. The offline cache stays encrypted.
- Splash screen, system tray, start with Windows, single instance, and auto-updates from GitHub Releases
- Custom frameless window and an NSIS installer with desktop and Start menu shortcuts

## Quick start

```bash
npm install
npm start            # builds content and opens the launcher
```

## Add your games

Create one folder per game in `games/`. The folder name is the game's id (lowercase, numbers, dashes).

```
games/
  stonehold/
    game.sb3          ← the Scratch project (any name ending in .sb3)
    meta.json         ← title, description and so on (see below)
    cover.png         ← optional, 600×900 portrait cover art
    hero.png          ← optional, 1920×640 wide banner
    logo.png          ← optional, transparent title logo shown on the banner
    screenshots/      ← optional, any .png/.jpg files
```

If you don't add cover or hero art, Nexus generates it from the game's color and title.

`meta.json` (every field is optional):

```json
{
  "title": "Stonehold",
  "developer": "Your Studio",
  "publisher": "Nexus",
  "tagline": "One-line pitch shown on the Store banner.",
  "description": "Longer text for the game page.",
  "genres": ["Action", "Adventure"],
  "released": "2026-10-01",
  "color": "#e2a65e",
  "featured": true,
  "controls": [["WASD", "Move"], ["Space", "Jump"]],
  "gamepad": { "a": "space", "b": "z", "up": "w", "down": "s", "left": "a", "right": "d" },
  "player": {
    "framerate": 30, "width": 480, "height": 360,
    "interpolation": false, "highQualityPen": false, "turbo": false,
    "maxClones": 300, "fencing": true, "miscLimits": true, "cloudSaves": true
  }
}
```

Use the same `player` settings you used in the TurboWarp Packager. For example, your old Nexus5 games used 640×480 at 60 FPS.

Then run `npm run build`. It encrypts every game into `content/`.

## Stream games from your website (no reinstall needed)

1. Run `npm run build`, then upload the **contents** of `content/` to your site, for example a folder of your Cloudflare Pages project such as `https://nexusbox.pages.dev/launcher/`. A `_headers` file for caching is included.
2. Put that URL in `desktop/config.json`:
   ```json
   { "contentUrl": "https://nexusbox.pages.dev/launcher" }
   ```
3. Build the installer once. From then on, new or updated games appear in everyone's launcher when you upload a new `content/`, and players never reinstall.

If the site can't be reached, the launcher uses its saved copy and the games the player already cached. With no `contentUrl`, it uses the games bundled inside the installer.

## Build the Windows installer (.exe)

**Easiest: GitHub Actions.** Every push builds `NexusLauncherSetup-<version>.exe` on a Windows machine. Download it from the run's **Artifacts**.

To publish a release with auto-updates, bump `version` in `package.json` and push a tag:

```bash
git tag v1.0.1 && git push origin v1.0.1
```

Installed launchers check GitHub Releases on startup, download the update, and show **Restart to update**.

**On a Windows PC:**

```bash
npm install
npm run dist          # → dist/NexusLauncherSetup-1.0.0.exe
```

## Getting a "verified" publisher (code signing)

Windows shows **"Unknown publisher"** and a SmartScreen warning for any unsigned `.exe`. To show **Verified publisher: <your name>**, sign the app with a code-signing certificate:

- **Azure Trusted Signing**: the cheapest option (about $10 a month) and accepted by SmartScreen. It needs identity verification.
- **OV or EV certificate** from a CA such as Sectigo, DigiCert or SSL.com, delivered as a `.pfx` or on a hardware token.

With a `.pfx`, add two repository secrets on GitHub: `CSC_LINK` (the `.pfx` file, base64-encoded) and `CSC_KEY_PASSWORD`. The workflow then signs the installer automatically. SmartScreen reputation builds up as more people install it.

## Project layout

```
app/        the launcher UI (HTML/CSS/JS): index.html, player.html, splash.html
desktop/    Electron main process: windows, nexus:// protocol, streaming, decryption, tray, updates
games/      your Scratch games (source)
content/    generated: encrypted packages + catalog.json (upload this to your site)
tools/      build.mjs (encrypt games), make-demo.mjs (sample game), icons.mjs (logo → .ico)
build/      installer icons
```

## About the encryption

Games are encrypted with AES-256-GCM. Keys are wrapped with a site key that only exists inside the app (`desktop/crypto.cjs`, `SITE_KEY`). Replace it with your own random key before you ship: run

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

then rebuild both the content and the installer.

This stops casual copying: no `.sb3` exists to download, save or find on disk. As with any game, though, the app has to decrypt the game to run it. Someone determined, with debugging tools, could still pull it out of memory.

## Credits

The Scratch runtime is [TurboWarp Scaffolding](https://github.com/TurboWarp/scaffolding) (MPL-2.0). Scratch is a project of the Scratch Foundation. Nexus Launcher is not affiliated with Scratch, TurboWarp, Valve or Epic Games.
