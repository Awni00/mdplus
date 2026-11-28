# Demo videos

The README's clips are recorded from real windows: a script types into VS Code while `ffmpeg`
records the screen. macOS only (System Events, `osascript`, AVFoundation).

## Files

- `workspace/`: the demo folder: `mdplus.yaml`, the macros and bibliography in `tex/`, and
  VS Code settings that turn off auto-closing, suggestions and the minimap.
- `notes.start.md`: the note before the typing; the driver copies it to `workspace/notes.md`.
- `drive.mjs`: types the demo. Before every burst of keys it checks that the front window is
  the demo window, and after every save it checks the file on disk, so a dialog that takes the
  focus stops the run.
- `glide.swift`: moves the pointer smoothly (and clicks) for the hover tips. Build it once:
  `swiftc -O glide.swift -o glide`.
- `to-quarto.mjs`: for the comparison, rewrites `notes.md` as `notes.qmd` (Quarto syntax and
  the note's macros as MathJax definitions) on every save.
- `labels.swift`: draws the column labels for the comparison (`swift labels.swift`).

## Setup

Grant the terminal app Accessibility and Screen Recording. Open the workspace in a clean VS Code
profile with only the mdplus extension (other preview extensions can change the output):

```bash
cp notes.start.md workspace/notes.md
code --profile mdplus-demo workspace
code --profile mdplus-demo --install-extension ../mdplus.vsix
```

Open `notes.md`, and keep the demo windows together on the current desktop.

## The three clips

**VS Code preview** (`docs/images/demo-vscode.gif`): `notes.md` with the preview beside it.

```bash
node drive.mjs workspace --hovers "x,y;x,y;x,y"
```

The hover points are screen points of "Theorem 2.1", "(2.1)" and the citation in the finished
preview; read them off a screenshot after a first run.

**`mdplus serve`**: close the preview, run `mdplus serve workspace/notes.md`, and open the page
in a browser window beside VS Code (at least 960 px wide for the ToC sidebar). Set
`"files.autoSave": "afterDelay"` in `workspace/.vscode/settings.json` so the page follows the
typing.

```bash
node drive.mjs workspace --browser --hovers "x,y;x,y;x,y;c:x,y"
```

`--browser` raises the browser window for the hovers (pages get hover events only in the front
window); `c:x,y` clicks the light/dark toggle.

**Comparison with Quarto** (`docs/images/demo-vs-quarto.gif`): three equal columns: VS Code,
the `mdplus serve` page and the `quarto preview` page. Auto-save off: `quarto preview` 1.10
stops re-rendering when the file changes several times a second.

```bash
node to-quarto.mjs workspace &
(cd workspace && quarto preview notes.qmd --no-browser --port 4600) &
node drive.mjs workspace --settle 7000 --instant --hold 3000
```

`--instant` inserts each chunk at once and saves; `--hold` leaves time for Quarto to catch up.

## Recording

```bash
ffmpeg -f avfoundation -pixel_format bgr0 -capture_cursor 1 -framerate 30 -i "<screen>:none" \
  -c:v libx264 -preset ultrafast -crf 14 -pix_fmt yuv420p raw.mp4
```

`ffmpeg -f avfoundation -list_devices true -i ""` lists the screens. Stop with `q`, crop to the
windows, trim the setup at the start (the reset and the test keystroke), and make the GIF with
a two-pass palette at 12 fps.
