# Demo videos

(The demo of the plugins is a note, [plugins/batch-size.md](plugins/batch-size.md).)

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

**VS Code preview** (was `docs/images/demo-vscode.gif`; the README now shows the video below
instead): `notes.md` with the preview beside it.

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

## Writing and revising a note (`docs/images/demo-revise*`)

A clip of about 44 s in the VS Code panel: a section typed with the page following it (math, a
numbered theorem, references, a citation, a callout), a reference's hover card, a proof opened
from its sketch, then a comment from the page, an agent's suggested edits, Accept and Reject. One
take per theme (light, dark), composed with Remotion. The agent's turn is scripted: the driver
writes its edits to the note on disk, as an agent would after `mdplus comments`. The beats and
captions are in `video/script.md`.

- `revise.start.md`: the note up to the typed section; the driver copies it to
  `workspace/revise.md`.
- `revise.mjs`: drives a VS Code instance of its own over the DevTools protocol
  (`playwright-core`), so it needs no Accessibility or input permission, only Screen Recording for
  `ffmpeg`. Positions come from the page, so reflow after an edit does not matter. The OS pointer
  does not move: the driver logs every move and click, and the video draws the pointer.
- `video/`: the Remotion project (`npm install` there once).

```bash
D=/tmp/mdplus-demo-vscode   # the demo instance's own data, outside your VS Code
code --user-data-dir $D/data --extensions-dir $D/ext --install-extension ../mdplus.vsix
"/Applications/Visual Studio Code.app/Contents/MacOS/Code" --user-data-dir=$D/data \
  --extensions-dir=$D/ext --remote-debugging-port=9223 --disable-workspace-trust \
  --new-window "$PWD/workspace" &
export DEMO_USER_DATA=$D/data
node revise.mjs take video/public/light --theme light
node revise.mjs take video/public/dark --theme dark
(cd video && npx remotion render src/index.ts DemoLight out/demo-light.mp4)
```

Keep the demo window in front on the built-in display while a take records (`DEMO_SCREEN` is the
`ffmpeg` screen index, default 2), and leave the mouse and keyboard alone. `take` lays out the
window (1500×869 points at 6,45; editor and panel half and half), records `raw.mp4` and
`log.json`, and marks the log's zero with a black flash that it finds in the recording.
`video/src/timeline.ts` sets which stretches play (each beat from its `beat` mark to its `cut`
mark), how fast, the captions, and the camera (on the panel, it follows the logged pointer).
During a take the driver hides the button a block shows for a comment on the whole block.
Keep the Mac awake and unlocked while a take records (`caffeinate -dimu`): a locked screen
records as the lock screen.

The files in `docs/images`: `demo-revise-{light,dark}.mp4` (1280 px, `libx264 -crf 26`), made
from the renders. The README's top video is the full-size light render
(`video/out/final-light.mp4`), uploaded to GitHub: a README plays a video only from a
`github.com/user-attachments` link on a line of its own, not from a file in the repo. To replace
it, drag the new render into any comment box on github.com and put the link it gives in place
of the old one.
