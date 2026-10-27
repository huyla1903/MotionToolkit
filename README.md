# MotionToolkit (After Effects extension)

A dockable CEP panel that combines the MotionToolkit launcher and every tool it opened. The
original standalone scripts (and the launcher) are kept in [`../_archive/`](../_archive/):

| Section | Ported from `_archive/` |
| --- | --- |
| Client Essentials | `ClientEssentials_v3.2.jsx` (folders now in `js/config.js`) |
| Expression | `Expression_v5.5.6.jsx` |
| Find & Replace Expressions | `Find and Replace in Expressions_v2.2.jsx` |
| Find & Replace Item Names | `Find and Replace Item Names_v1.1.jsx` |
| OCD | `OCD_v3.2.jsx` |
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
Client folders open through `system.callSystem`, so this setting must be on:
**Edit > Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network**.

## Layout

```
CSXS/manifest.xml   extension id, host versions, panel size
index.html          panel markup (one <details> section per tool)
css/style.css       styling; follows the AE interface brightness
js/cep.js           tiny CSInterface replacement (evalScript, paths, theme)
js/config.js        Client Essentials folder list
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
  `host/main.jsx`, and add a section with `<button data-cmd="myTool.fn">` in `index.html`.

## Distributing a signed package (optional)

The installer relies on `PlayerDebugMode` so it can load unsigned code. To hand out a proper `.zxp`
file instead, sign the folder with Adobe's `ZXPSignCmd`:

```
ZXPSignCmd -selfSignedCert VN HCM "<organization>" "La Gia Huy" <password> cert.p12
ZXPSignCmd -sign MotionToolkit MotionToolkit.zxp cert.p12 <password> -tsa http://timestamp.digicert.com
```
