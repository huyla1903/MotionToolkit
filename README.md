# MotionToolkit (After Effects extension)

A dockable CEP panel that combines the MotionToolkit launcher and every tool it opened.

## 💡 Motivation

The MotionToolkit tools started as separate ScriptUI scripts, opened one at a time from a launcher script that needed a hard-coded path to the script folder. Each tool showed its own `alert()` popups.

This extension puts all of them in one dockable panel that follows the After Effects interface brightness, reports results in a status bar instead of popups, and installs with a double-click. Its layout tools set expressions instead of baked values, so layers stay placed when the text, the text box or the comp size changes.

The original standalone scripts (and the launcher) are kept in [`../_archive/`](../_archive/):

| Section | Ported from `_archive/` |
| --- | --- |
| Adapt (Comp tab, replaces Duplicate comp) | `AdaptComps_v0.4.0.jsx` |
| Cleanup (Project tab) | `OCD_v0.3.2.jsx` |
| Expression | `Expression_v0.5.5.jsx` |
| Find & Replace Expressions | `Find and Replace in Expressions_v0.2.2.jsx` |
| Find & Replace Item Names | `Find and Replace Item Names_v0.1.1.jsx` |
| Presets | `Presets_v0.5.5.jsx` |
| Replace Items | `ReplaceItems_v0.5.5.jsx` |
| Reset | `Reset_v0.5.5.jsx` |

## 🚀 Quick Start

Requires After Effects 2022 or newer on Windows.

1. Double-click `install.bat`.
2. Restart After Effects.
3. Open **Window > Extensions > MotionToolkit** and dock it.

## 📖 Usage

### Install (Windows)

Double-clicking `install.bat` installs a standalone copy, so the folder can be deleted afterwards. From a terminal, `install.bat -Uninstall` removes the extension, and `install.bat -Copy` / `install.bat -Uninstall` behave like the PowerShell switches below. To link instead of copying, run `install.ps1` directly with no arguments.

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1          # link this folder (edits apply live)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Copy    # standalone copy, e.g. for colleagues
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
```

The installer turns on `PlayerDebugMode` for CSXS 11–13 (so After Effects loads the unsigned extension) and links or copies this folder to `%APPDATA%\Adobe\CEP\extensions\com.lagiahuy.motiontoolkit`. A copy replaces the previous install completely (close After Effects first; the installer stops with a message if a file is in use) and leaves out development files (`.debug`, `.git*`, the installer, this README). It also removes old ScriptUI versions of MotionToolkit (`MotionToolkit_v*.jsx` / `.jsxbin`) from the `Scripts` and `ScriptUI Panels` folders of every After Effects version. Uninstalling leaves the `PlayerDebugMode` registry values in place, because other extensions may rely on them.

Restart After Effects, then open **Window > Extensions > MotionToolkit** and dock it.

The panel is laid out for 320px and wider: tabs on a left rail. Narrower, the rail wraps into a row of chips above the tools.

### Tool notes

Most layout tools set Anchor Point/Position expressions (in `host/expression.jsx`), so the layer stays placed when the text, the text box or the comp size changes.

- **Center anchor**: anchor and position at the centre of the layer's `sourceRectAtTime` box.
- **Adapt** (Comp tab, `host/adapt.jsx`): duplicates the master comps selected in the Project panel at each ticked size (1x1, 4x5, 9x16) and custom size (`1200x628, 1080x1620`). Names follow the master: `1920x1080` and `16x9` tokens become the new size and ratio, otherwise the size is appended. Adapted layers read text, position and scale live from the master through expressions, one rule per layer, chosen automatically and written to the layer comment:
  - `nest`: a full-frame precomp with the master's aspect ratio gets its own adapted copy (e.g. `1080x1920 - Logo Crash with Blur`), so adjustment layers inside still cover the frame. Collapsed precomps and adjustment layers get no effect added, because any effect on a collapsed precomp stops its adjustment layers from reaching the layers below.
  - `cover`: footage and full-frame solids fill the frame, keep the master's zoom and moves, and never show the edge. `fit`: other full-frame precomps fit inside.
  - `pin`: text and smaller graphics keep their offset from the nearest of 9 frame anchors (like Figma constraints), scaled by the short side. `rel`: relative position. `none`: left as duplicated.
  - Override in the master layer comment: `adapt:cover`, `adapt:pin BR`, `adapt:none`, ...
  - Text: Source Text linked to the master (translations flow through), made paragraph text whose box fits the frame minus the side margin. Point text is rebuilt as paragraph text with its full style, timing, animators, effects and masks. Range selectors based on Lines are remapped to the new line breaks; re-run after the master text changes its breaks or style.
  - Footage named with the master ratio (`… 16x9 …`) is swapped for its `1x1` / `4x5` / `9x16` / `WxH` version from the project or the same folder; without an exact match the closest ratio fills the frame.
  - Same ratio: a size with the same aspect ratio (1% tolerance) as a bigger size in the run, or as the master, is not adapted again. It becomes a comp holding the biggest comp of that ratio as a precomp with Adaptive Footage (e.g. `1000x1500` holds `1080x1620`; `1280x720` holds the `1920x1080` master). The layer comment says `adapt:scaled from …`.
  - 9x16 (any size of that ratio): text is scaled to **9x16 text scale %** of the master (default 90%), wraps to the safe-zone width, and is kept inside the safe zone. It keeps its master position and only moves as far as needed, live, so translated text that grows is pushed back in. The safe zone comes from the social template `SM unified template.png` (text uses x 125–829, y 269–1169 of 1080x1920; the top band reaches x 954) and is drawn as one locked guide shape layer at 40%, `Safe zone 9x16 (guide)`, built from `thisComp` expressions so it follows comp size changes. Untick **9x16 safe zone** to use the side margin instead. Other sizes use **Text side margin %**.
  - Every other adapted layer gets an `Adapt Nudge` point control for reframing one size. Existing comps with the target name are skipped (top level) or reused (precomps). Notes (upscaled footage, missing ratio files, skipped layers) are listed under the button.
- **Avoid descenders**: anchor stays at `[0, 0]` (the first baseline of point text). Position puts the middle of the x-height (an "a", estimated as 0.25 x font size above the baseline) on the comp centre, and centres the text width. With an odd line count the middle line is centred, with an even count the block. Lines are counted from the text height, so lines wrapped in a text box count. Works for paragraph (box) text too: the text stays centred when the box is resized (checked in AE). Known limit: the x-height is a fixed estimate, so it is off for fonts with a very tall or short "a".

### Layout

```text
CSXS/manifest.xml   extension id, host versions, panel size
index.html          panel markup: a rail of tabs, each a .tab-panel of sections or pill sub-tabs
css/style.css       styling; follows the AE interface brightness
fonts/              DM Sans and DM Mono (SIL Open Font License)
js/cep.js           tiny CSInterface replacement (evalScript, paths, theme)
js/main.js          UI wiring; calls MT.run("module.fn", [args]) in AE
host/main.jsx       loads the host modules and defines MT.run
host/*.jsx          one ExtendScript module per tool
.debug              remote debugging on http://localhost:8092
```

Each host function returns `{ ok, warn, message, data }`. The panel shows `message` in the status bar at the bottom instead of `alert()` popups.

### Development

- After editing `host/*.jsx`, `js/*` or `index.html`, close and reopen the panel to reload it.
- Debug the HTML side by opening `http://localhost:8092` in Chrome while the panel is open.
- To add a tool, create `host/myTool.jsx` (`MT.myTool = {...}`), add it to `MODULES` in `host/main.jsx`, and add `<button data-cmd="myTool.fn">` to a `.section` in the right `.tab-panel` of `index.html`. A new tab needs a `.rail-entry` with a matching `data-tab`; a section with `data-section` and a `.fold` title button folds and remembers it.

### Distributing a signed package (optional)

The installer relies on `PlayerDebugMode` so it can load unsigned code. To hand out a proper `.zxp` file instead, sign the folder with Adobe's `ZXPSignCmd`:

```text
ZXPSignCmd -selfSignedCert VN HCM "<organization>" "<your name>" <password> cert.p12
ZXPSignCmd -sign MotionToolkit MotionToolkit.zxp cert.p12 <password> -tsa http://timestamp.digicert.com
```

Never commit the `.p12` certificate or its password.

## 🤝 Contributing

### Clone the repo

MotionToolkit lives in the `MotionToolkit` repository:

```bash
git clone https://github.com/huyla1903/MotionToolkit.git
cd MotionToolkit
```

### Run it locally

Link your working copy into After Effects (this also enables `PlayerDebugMode`):

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Restart After Effects and open **Window > Extensions > MotionToolkit**. After each edit, close and reopen the panel. Host code is ExtendScript (ES3): no `let`/`const`, arrow functions or template literals; see [`../CLAUDE.md`](../CLAUDE.md).

### Test your changes

There is no automated test suite. Test by hand in After Effects 2022 or newer:

1. Open a test project with a few comps, text layers (point and paragraph text) and footage items.
2. Open the panel, select the layers or items the tool works on, and click the changed tool's button.
3. Check the status bar at the bottom of the panel: it should show the tool's message, with no error.
4. Check the result in the project (for layout tools, change the text, resize the text box and change the comp size, and check the layer stays placed), then press **Edit > Undo** once and check the whole run is reverted.
5. If something fails silently, open `http://localhost:8092` in Chrome while the panel is open and check the console.

Say in the pull request which After Effects version you tested in, or that the change has not been run in After Effects.

### Submit a pull request

If you'd like to contribute, please fork the repository and open a pull request to the `main` branch.
