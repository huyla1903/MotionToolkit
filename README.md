# MotionToolkit (After Effects extension)

A dockable CEP panel that combines the MotionToolkit launcher and every tool it opened.

## 💡 Motivation

The MotionToolkit tools started as separate ScriptUI scripts, opened one at a time from a launcher script that needed a hard-coded path to the script folder. Each tool showed its own `alert()` popups.

This extension puts all of them in one dockable panel that follows the After Effects interface brightness, reports results in a status bar instead of popups, and installs with a double-click. Its layout tools set expressions instead of baked values, so layers stay placed when the text, the text box or the comp size changes.

Each section was ported from a standalone script. The standalone versions are not part of this repository.

| Section | Ported from |
| --- | --- |
| Adapt (Comp tab, replaces Duplicate comp) | `AdaptComps_v0.4.0.jsx` |
| Auto scale with 3D layers (Layer tab, Layout) | `AutoScale3D_v0.1.0.jsx` |
| Cleanup (Project tab) | `OCD_v0.3.2.jsx` |
| Composer by language (Layer tab, Text) | `setComposerByLanguage_v0.2.0.jsx` |
| Copy text style (Layer tab) | `ApplyTextStylePanel_v0.1.2.jsx` |
| Text morph (Layer tab) | `TextMorph_v0.1.2.jsx` |
| Expression | `Expression_v0.5.5.jsx` |
| Find & Replace Expressions | `Find and Replace in Expressions_v0.2.2.jsx` |
| Find & Replace Item Names | `Find and Replace Item Names_v0.1.1.jsx` |
| Presets | `Presets_v0.5.5.jsx` |
| Render (Render tab) | `AddCompsToRenderQueue_v0.6.0.jsx` and `AddCompsToRenderQueue_withCSV_v0.6.0.jsx`, merged |
| Replace Items | `ReplaceItems_v0.5.5.jsx` |
| Reset | `Reset_v0.5.5.jsx` |

## 🚀 Quick Start

Requires After Effects 2022 or newer on Windows or macOS.

1. Double-click `install.bat` (Windows) or `install.command` (Mac, from the zip described in [Install (macOS)](#install-macos)).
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

### Install (macOS)

Copying this folder from Windows to a Mac loses the executable bit of `install.command`, and git may give it CRLF line endings, so double-clicking it would fail. Build a Mac package instead:

```powershell
py -3 package_mac.py
```

It writes `MotionToolkit_<version>_mac.zip` to your Downloads folder (never overwriting: `_v2`, `_v3`, ...). The zip holds the extension without development files and the Windows installer, `install.command` with LF line endings and the executable bit, and a short `How to install on Mac.txt`. Mac users unzip it and double-click `install.command`. The note also covers the "Open Anyway" step macOS asks for the first time, because the script is not signed.

`install.command` does what `install.ps1 -Copy` does: it turns on `PlayerDebugMode` for CSXS 11–13 (`defaults write com.adobe.CSXS.<n>`), replaces `~/Library/Application Support/Adobe/CEP/extensions/com.lagiahuy.motiontoolkit` with a fresh copy, clears the download quarantine flag on it, and removes old `MotionToolkit_v*.jsx` / `.jsxbin` from `~/Library/Preferences/Adobe/After Effects/*/Scripts` (and `ScriptUI Panels`). `bash install.command --uninstall` removes the extension. It has not been tested on a Mac yet.

The panel is laid out for 320px and wider: tabs on a left rail. Narrower, the rail wraps into a row of chips above the tools.

### Tool notes

Most layout tools set Anchor Point/Position expressions (in `host/expression.jsx`), so the layer stays placed when the text, the text box or the comp size changes.

- **Center anchor**: anchor and position at the centre of the layer's `sourceRectAtTime` box.
- **New comp** (Comp tab, `host/newComp.jsx`, templates in `js/templates.js`): creates one comp per ticked format of a template: SoMe, Paid Media (Meta), Google Performance Max, YouTube, TikTok, LinkedIn, Pinterest, Snapchat, X and digital screens. The length is 6, 10, 15, 20, 30 or 60 seconds, a custom value, or that of the footage selected in the Project panel (the longest item, with its frame rate). Names are `<name>_<template>_<ratio>_<length>`, with `_v2`, `_v3`, ... when taken.
  - The unsafe area is drawn as a locked guide shape layer at 25% opacity that follows comp size changes and does not render. It has a `Bypass` marker, so Auto scale leaves it alone, and Adapt removes it from the sizes it makes.
  - Zones published by the platform: Performance Max and YouTube (measured from Google's overlay files), Meta 9x16 (14% top, 35% bottom, 6% sides), Pinterest 9x16 (Idea ads). SoMe 9x16 is the social template Adapt uses. TikTok and Snapchat come from third-party guides, so check them against the platform's own template. The other formats have no published zone and get a general margin of 5% of the short side. The panel shows the source under the formats.
- **Adapt** (Comp tab, `host/adapt.jsx`): duplicates the master comps selected in the Project panel at each ticked size (1x1, 4x5, 9x16) and custom size (`1200x628, 1080x1620`). Names follow the master: `1920x1080` and `16x9` tokens become the new size and ratio, otherwise the size is appended. Adapted layers read text, position and scale live from the master through expressions, one rule per layer, chosen automatically and written to the layer comment:
  - `nest`: a full-frame precomp with the master's aspect ratio gets its own adapted copy (e.g. `1080x1920 - Logo Crash with Blur`), so adjustment layers inside still cover the frame. Collapsed precomps and adjustment layers get no effect added, because any effect on a collapsed precomp stops its adjustment layers from reaching the layers below.
  - `cover`: footage and full-frame solids fill the frame, keep the master's zoom and moves, and never show the edge. `fit`: other full-frame precomps fit inside.
  - `pin`: text and smaller graphics keep their offset from the nearest of 9 frame anchors (like Figma constraints), scaled by the short side. `rel`: relative position. `none`: left as duplicated.
  - Override in the master layer comment: `adapt:cover`, `adapt:pin BR`, `adapt:none`, ...
  - A layer with a layer marker whose comment says `Bypass` is left as duplicated (no expressions, no text link). Auto scale Max/Min also skips it (not parented, not counted as 3D).
  - Text: Source Text linked to the master (translations flow through), made paragraph text whose box fits the frame minus the side margin. Point text is rebuilt as paragraph text with its full style, timing, animators, effects and masks. Range selectors based on Lines are remapped to the new line breaks; re-run after the master text changes its breaks or style.
  - Footage named with the master ratio (`… 16x9 …`) is swapped for its `1x1` / `4x5` / `9x16` / `WxH` version from the project or the same folder; without an exact match the closest ratio fills the frame.
  - Same ratio: a size with the same aspect ratio (1% tolerance) as a bigger size in the run, or as the master, is not adapted again. It becomes a comp holding the biggest comp of that ratio as a precomp with Adaptive Footage (e.g. `1000x1500` holds `1080x1620`; `1280x720` holds the `1920x1080` master). The layer comment says `adapt:scaled from …`.
  - 9x16 (any size of that ratio): text is scaled to **9x16 text scale %** of the master (default 90%), wraps to the safe-zone width, and is kept inside the safe zone. It keeps its master position and only moves as far as needed, live, so translated text that grows is pushed back in. The safe zone comes from the social template `SM unified template.png` (text uses x 125–829, y 269–1169 of 1080x1920; the top band reaches x 954) and is drawn as one locked guide shape layer at 40%, `Safe zone 9x16 (guide)`, built from `thisComp` expressions so it follows comp size changes. Untick **9x16 safe zone** to use the side margin instead. Other sizes use **Text side margin %**.
  - Every other adapted layer gets an `Adapt Nudge` point control for reframing one size. Existing comps with the target name are skipped (top level) or reused (precomps). Notes (upscaled footage, missing ratio files, skipped layers) are listed under the button.
- **Auto scale Max / Min** (`host/expression.jsx`): parents every unparented layer to an `Auto Scale` guide layer whose scale follows the comp size (Max = cover, Min = contain). Run it at the original size, then change the comp size. When the comp has 3D layers, cameras or lights, it switches to the 3D rig: only 2D layers are parented, 3D layers stay off the rig (so depth is not distorted) and every camera's Zoom is multiplied by the rig scale, which scales the 3D image around the comp centre with the same perspective. Without a camera, one matching AE's default view (`Auto Scale Camera`) is added first. An existing top-level `Auto Scale` layer is reused in 3D comps. Cameras that already have a Zoom expression are listed, not changed.
- **Composer by language** (`host/composer.jsx`, AE 2024+): selected text layers, or every text layer in the comp when none is selected, get the Every-line Composer. Arabic/Hebrew/Syriac text gets the South Asian and Middle Eastern engine and right-to-left; Indic, Thai, Lao, Khmer, Myanmar and Tibetan text gets that engine left-to-right; Latin and CJK keep their engine (scripts cannot switch back to the Latin and East Asian engine). Keyframed Source Text is updated per keyframe and Source Text expressions are kept. When it finishes, the status bar shows how many layers were updated or already set, per language.
- **Copy text style** (`host/copyStyle.jsx`): select the reference text layer and click **Set reference**, then select the layers to restyle and click **Apply style**. Copies font, size, fill, stroke, tracking, scale, baseline shift, faux bold/italic and paragraph settings (justification, indents, spacing, leading). **Copy text too** also copies the text; **Link text by expression** links Source Text to the reference instead. The reference is read again on every apply. Layers with Source Text keyframes are changed at the current time.
- **Text morph** (`host/textMorph.jsx`, AE 2018+): select two text layers, first the start text and then the end text (**Reverse** swaps them), and click **Morph**. Runs Create Shapes from Text on both at the current time, pairs each character's contours (outer with outer, by position and size, across the whole text when the character counts differ; a hole only pairs with a hole of the letter its own letter turns into, otherwise it shrinks or grows inside its own letter, so it never fills in), gives each pair the same direction, first-vertex position and vertex count (by splitting bezier segments, so neither outline changes) and keys the start outlines layer's paths from **Start frame** over **Duration** frames. Contours without a partner shrink to / grow from a point. Options: Easy Ease, **Morph in place** (ignore the end text's position) and deleting the end text's outlines layer. The result is named `<start text> Morph`. Layer transforms (incl. parents) are taken into account in 2D only.
- **Render** (Render tab, `host/render.jsx`): adds the comps selected in the Project panel, all comps, or comps whose names contain keywords (any/every) to the render queue, or sends them to Media Encoder (the added items are removed from the render queue afterwards, and other queued items are left as they were). Options: clear the queue first, output folder (empty = the project's folder), output module template (the list is read from AE the first time you point at it), file name from the comp comment (else the name), the comp name, or a CSV size map, plus an optional prefix and a none / timestamp / custom suffix. CSV headers: `Display name`, `PX Wide`, `PX High` or `PX Height`, optional `PIXEL MAP`; names become `DisplayName_WxH`, or `DisplayName_<pixel map>` for comps named `WxH_in_WxH`. Sending all comps to Media Encoder asks for a second click. Settings are remembered by the panel; template failures and keywords that matched nothing are listed under the buttons.
- **Avoid descenders**: anchor stays at `[0, 0]` (the first baseline of point text). Position puts the middle of the x-height (an "a", estimated as 0.25 x font size above the baseline) on the comp centre, and centres the text width. With an odd line count the middle line is centred, with an even count the block. Lines are counted from the text height, so lines wrapped in a text box count. Works for paragraph (box) text too: the text stays centred when the box is resized (checked in AE). Known limit: the x-height is a fixed estimate, so it is off for fonts with a very tall or short "a".

### Layout

```text
CSXS/manifest.xml   extension id, host versions, panel size
index.html          panel markup: a rail of tabs, each a .tab-panel of sections or pill sub-tabs
css/style.css       styling; follows the AE interface brightness
fonts/              DM Sans and DM Mono (SIL Open Font License)
js/cep.js           tiny CSInterface replacement (evalScript, paths, theme)
js/templates.js     formats and safe zones offered by New comp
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

```bash
git clone https://github.com/huyla1903/MotionToolkit.git
cd MotionToolkit
```

### Run it locally

Link your working copy into After Effects (this also enables `PlayerDebugMode`):

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Restart After Effects and open **Window > Extensions > MotionToolkit**. After each edit, close and reopen the panel. Host code is ExtendScript (ES3): no `let`/`const`, arrow functions or template literals; see [`CLAUDE.md`](CLAUDE.md).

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

## License

[MIT](LICENSE). The DM Sans and DM Mono fonts in `fonts/` are under the SIL Open Font License (`fonts/OFL-*.txt`).
