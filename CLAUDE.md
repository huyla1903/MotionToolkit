# MotionToolkit

CEP extension for After Effects: an HTML panel (`index.html`, `js/`, `css/`) plus ExtendScript host modules (`host/*.jsx`). README.md covers the architecture. Host functions return `{ ok, warn, message, data }` and are called through `MT.run("module.fn", [args])`.

## Layout

- The extension version lives in `host/main.jsx` (header) and `CSXS/manifest.xml` (`ExtensionBundleVersion` and `Extension Version`). Bump both on a behavior change (`0.x.y`). Modules in `host/*.jsx` (except `main.jsx`) and `js/*.js` use the short header form.
- Shared shell with [EditToolkit](../EditToolkit/) (`cep/` folder, a separate repo): `js/cep.js`, `install.ps1`/`install.bat`/`install.command` (differ only in app name and extension id, plus MotionToolkit's cleanup of old ScriptUI scripts), `package_mac.py` (identical; builds the Mac zip, keeps `install.command` LF + executable), `fonts/`, and the generic parts of `host/util.jsx` and `css/style.css`. A fix to one of these probably belongs in the other too. `host/cleanup.jsx`, `renamer.jsx`, `replaceItems.jsx` and `render.jsx` are separate AE and Premiere implementations, not shared code.
- `fonts/`: DM Sans and DM Mono under the SIL Open Font License; keep the `OFL-*.txt` files next to them.

## Rules for .jsx code

- **ES3 only.** No `let`/`const`, arrow functions, template literals, `forEach`/`map`/`filter`/`reduce` on arrays without a polyfill, `JSON` unless included, `String.prototype.trim`. Declare `var`s at the top of functions.
- AE collections are **1-based** (`app.project.item(i)`, `comp.layer(i)` for `i = 1..numItems`).
- Wrap mutating work in `app.beginUndoGroup(name)` / `app.endUndoGroup()`.
- Host code returns a status object instead of alerting. No success alerts.
- In AE 2026 (26.x), `TextLayer` and `ShapeLayer` are **not** `instanceof AVLayer`. Test `layer instanceof AVLayer || layer instanceof TextLayer || layer instanceof ShapeLayer` for "any visual layer" (checked in AE 26.5).
- Never add an effect (even an expression control) to a precomp layer with Collapse Transformations: any effect stops adjustment layers inside it from affecting the layers below in the parent comp.
- Point text can't be turned into paragraph text by script (`TextDocument.boxText` is read-only, and "Convert to Paragraph Text" has no menu command id). Rebuild it with `layers.addBoxText` and copy text animators/effects/masks with `app.executeCommand(19)` / `(20)` (Copy/Paste), as `host/adapt.jsx` does. A box layer stays paragraph text when its Source Text is linked to a point-text layer by expression. When copying a TextDocument style: `allCaps`/`smallCaps`/`superscript`/`subscript` are read-only (write `fontCapsOption`/`fontBaselineOption`), set `text` before the style, and set `autoKernType` last (writing `kerning` switches auto kerning off).
- Text line layout (`TextDocument.composedLineCount`, `composedLineRange(i)` → `{characterStart, characterEnd}`) is readable from scripts, also on post-expression values (`valueAtTime(t, false)`), but not from expressions (undefined there). Bake line-dependent values at script time.
- In BridgeTalk source strings, avoid backslash escapes (they arrive double-escaped).
- AE expressions written by scripts are built as an array of lines joined with `"\n"` (see `host/expression.jsx`). Keep them ES3-compatible so they also run on the Legacy ExtendScript expression engine. Prefer expressions that recompute from `sourceRectAtTime`, `thisComp.width/height` and `text.sourceText.style` over baked values, so layouts survive text edits, text-box resizing and comp resizes (16x9 / 1x1 / 9x16). On a text layer, `[0, 0]` is the start of the first baseline for point text. For paragraph (box) text it looks off-centre in the box, but the Avoid Descenders expression still keeps the text centred when the box is resized (checked in AE).

## Testing

No automated tests. Run it in After Effects (README.md, "Test your changes"). Say so when a change has not been run in AE.

## Sensitive content

- No client names, job numbers, server paths or client folder lists in code, docs or commit messages: this repo may be made public. Keep job-specific settings in local, untracked files.
- Never commit ZXP signing certificates (`*.p12`) or their passwords.
