# KuldVillak

A Jeopardy-style quiz game for Windows and Linux, built with Electron. The whole interface is in Estonian.

## Download

Get the latest version from the [Releases page](https://github.com/JaanPott/Jeopardy/releases/latest):

- **Windows:** `KuldVillak-x.y.z.exe`. Download it and double-click it. Nothing to install, and the game opens straight away.
  Windows may show "Windows protected your PC" the first time, because the app isn't code-signed. Click **More info → Run anyway**.
  Your games and scores are saved in your user profile, so they stay even if you move or replace the `.exe`.
- **Linux (installer):** `KuldVillak-x.y.z.deb`, for Linux Mint, Ubuntu, Debian and similar. Double-click it and choose *Install* (or run `sudo apt install ./KuldVillak-x.y.z.deb`). KuldVillak then appears in the applications menu. To uninstall: `sudo apt remove kuldvillak`.
- **Linux (no install):** `KuldVillak-x.y.z.AppImage`. Make it executable (`chmod +x KuldVillak-*.AppImage`) and run it.
- **macOS:** `KuldVillak-x.y.z.dmg`, for macOS 12 or newer on both Intel and Apple Silicon Macs. Open it and drag **KuldVillak** into **Applications**.
  The app isn't notarized by Apple, so the first time macOS says it can't check it for malware. Click **Done**, then open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** (on macOS 14 and older you can also right-click the app and choose **Open**).
  If macOS instead says the app "is damaged", run `xattr -cr /Applications/KuldVillak.app` in Terminal once.

## How it works

**Admin** (*Admin* tab)
- Add, remove and reorder categories (columns) and rows. Rename categories and change each row's point value.
- Move a single question up or down within its category with the small ▲ ▼ in the corner of its cell (it takes on the new row's points). The ▲ ▼ next to the point values move a whole row.
- Click a square to edit its question and answer, or to mark it as a **Topeltpanus** (Daily Double). A Topeltpanus gets a second question and answer (*Teine küsimus*), with its own optional pictures or videos. Leave it empty to play just one question.
- Attach a **picture or video** to the question and/or the answer: click *Lisa pilt või video*, or drag a file onto that box. Supported: PNG, JPG, GIF, WEBP, SVG, AVIF, BMP; MP4, WEBM, MOV, M4V, OGV, MKV.
- Or add a **YouTube link** (*YouTube'i link*): paste the video address and optionally a start and end time (e.g. `1:23` – `1:38`) so only that part plays. A link containing a time (`…&t=83`) fills in the start time automatically. The video plays through YouTube's own player and is not downloaded, so the computer needs an internet connection during the game. If a video's owner doesn't allow it to be played outside YouTube, the app tells you when you add it.
- For a question picture you can choose **✂ Ainult osa** (only a part) and drag a box over the part to show. During the question only that part is shown; the answer screen reveals the whole picture (unless the answer has its own picture or video).
- For a video or YouTube clip you can choose **▶ Video** or **🔊 Ainult heli** (sound only). Sound only hides the picture (and YouTube's title) during the game and shows play/pause and *Kuula uuesti* (replay) buttons instead – handy for "guess the sound" questions.
- Set up the **Finaalvoor** (final round): category, question and answer (also with optional pictures or videos).
- Changes save automatically. *Ekspordi mäng* / *Impordi mäng* save or load a whole game, media included, as one `.kvmang` file. Older `.json` exports still open.

**Game** (*Mäng* tab)
- Click a value to show its question. Click again to show the answer, and once more to go back to the board.
- A picture is shown above the text. A video (or YouTube clip) starts playing by itself; clicking the video pauses or plays it and doesn't move the game forward.
- Each team has **−** / **+** buttons that subtract or add the value of the last question opened.
- Double-click a score to edit it by hand. Click a team name to rename it. Add teams with *Lisa võistkond*, or remove one with ✕.
- On a Topeltpanus square, enter the wager first. The ± buttons then use the wager. After the first answer, `Space` (or a click) shows the second question and then its answer. `Esc` after the first answer skips the second question.
- *Finaalvoor* opens the final round, where each team enters its own wager.
- *Uus mäng* reopens every question and resets the scores to 0. Right-click a used square to reopen just that one.
- `F11` or *Täisekraan* switches to fullscreen. `Space`/`Enter` moves forward and `Esc` closes the question.

## Development

```bash
npm install
npm start            # run the app
npm run dist:linux   # build the .deb installer and the AppImage into dist/
npm run dist:win     # build the portable Windows .exe into dist/ (on Windows)
npm run dist:mac     # build the macOS .dmg into dist/ (on a Mac)
```

## Releasing

Bump `version` in `package.json`, then push a tag:

```bash
git tag v1.0.7
git push origin v1.0.7
```

GitHub Actions builds the Windows `.exe`, the Linux `.deb` installer and AppImage, and the macOS `.dmg`, and attaches them to a new release.
