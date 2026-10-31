# MotionToolkit (After Effects extension)

A dockable CEP panel that combines the MotionToolkit launcher and every tool it opened. The
original standalone scripts (and the launcher) are kept in [`../_archive/`](../_archive/):

| Section | Ported from `_archive/` |
| --- | --- |
| Cleanup (Project tab) | `OCD_v3.2.jsx` |
| Expression | `Expression_v5.5.6.jsx` |
| Find & Replace Expressions | `Find and Replace in Expressions_v2.2.jsx` |
| Find & Replace Item Names | `Find and Replace Item Names_v1.1.jsx` |
| Presets | `Presets_v5.5.1.jsx` |
| Replace Items | `ReplaceItems_v5.5.1.jsx` |
| Reset | `Reset_v5.5.1.jsx` |

Requires After Effects 2022 or newer.

## Install (Windows)

Double-click `install.bat`. This installs a standalone copy, so the folder can be deleted afterwards.
From a terminal, `install.bat -Uninstall` removes the extension, and `install.bat -Copy` or
`install.bat -Uninstall` behave like the PowerShell switches below. To link instead of copying,
run `install.ps1` directly with no arguments.

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1          # link this folder (edits apply live)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Copy    # standalone copy, e.g. for colleagues
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
```

Restart After Effects, then open **Window > Extensions > MotionToolkit** and dock it.

## Layout

```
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

Each host function returns `{ ok, warn, message, data }`. The panel shows `message` in the
status bar at the bottom instead of `alert()` popups.

## Development

- After editing `host/*.jsx`, `js/*` or `index.html`, close and reopen the panel to reload it.
- Debug the HTML side by opening `http://localhost:8092` in Chrome while the panel is open.
- To add a tool, create `host/myTool.jsx` (`MT.myTool = {...}`), add it to `MODULES` in
  `host/main.jsx`, and add `<button data-cmd="myTool.fn">` to a `.section` in the right
  `.tab-panel` of `index.html`. A new tab needs a `.rail-entry` with a matching `data-tab`;
  a section with `data-section` and a `.fold` title button folds and remembers it.

The panel is laid out for 320px and wider: tabs on a left rail. Narrower, the rail wraps into a
row of chips above the tools.

## Tool notes

Most layout tools set Anchor Point/Position expressions (in `host/expression.jsx`), so the layer
stays placed when the text, the text box or the comp size changes.

- **Center anchor**: anchor and position at the centre of the layer's `sourceRectAtTime` box.
- **Avoid descenders**: anchor stays at `[0, 0]` (the first baseline of point text). Position puts
  the middle of the x-height (an "a", estimated as 0.25 x font size above the baseline) on the comp
  centre, and centres the text width. With an odd line count the middle line is centred, with an
  even count the block. Lines are counted from the text height, so lines wrapped in a text box
  count. Works for paragraph (box) text too: the text stays centred when the box is resized
  (checked in AE). Known limit: the x-height is a fixed estimate, so it is off for fonts with a
  very tall or short "a".

## Distributing a signed package (optional)

The installer relies on `PlayerDebugMode` so it can load unsigned code. To hand out a proper `.zxp`
file instead, sign the folder with Adobe's `ZXPSignCmd`:

```
ZXPSignCmd -selfSignedCert VN HCM "<organization>" "La Gia Huy" <password> cert.p12
ZXPSignCmd -sign MotionToolkit MotionToolkit.zxp cert.p12 <password> -tsa http://timestamp.digicert.com
```
