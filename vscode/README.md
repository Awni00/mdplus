# mdplus preview

Install or update with `mdplus vscode` (the extension ships with the `@awni/mdplus` npm package; for
another editor, `mdplus vscode --editor cursor`).

Adds the mdplus Markdown plugins and stylesheet to VS Code's built-in Markdown preview:
math with your project's macros (from `.mdplus/config.yaml` or `mdplus.yaml`), theorem-like
blocks, callouts, `@type:key` cross-references and citations.

The built-in preview keeps VS Code's scroll sync and live updates; its width and layout are
VS Code's, not those of the page `mdplus render` writes. Its text is 17px at VS Code's default
`markdown.preview.fontSize` (14) and grows or shrinks with that setting.

## The mdplus preview panel

**mdplus: Open preview to the side** (the book button in a Markdown editor's title bar, or
`Cmd+Alt+V` / `Ctrl+Alt+V`) opens a panel with the page `mdplus render` writes (title block, ToC sidebar, and comment
cards in the margin when the panel is wide enough), and with links to the other notes above the title.
**mdplus: Open preview** (`Option`/`Alt`+click on the book button) opens it over the editor, in a tab of
the same column.

- It shows the document as it stands in the editor, saved or not, and updates as you type,
  and when the config, a macro file, the bibliography or a theme stylesheet changes.
- The editor and the page scroll together; a double click on the page moves the editor's
  cursor to that line. When no editor is in view, `Cmd`+double-click (`Ctrl`+double-click) opens one.
- Light or dark: the page starts as the VS Code theme and follows it, until you switch with the
  toggle above the title, at the right. To start light or dark instead, set `mdplus.preview.theme`.
- Zoom with `Cmd+=`, `Cmd+-` and `Cmd+0` (`Ctrl` on Windows and Linux) while the page has the
  focus, or pinch (`Ctrl`+wheel). Elsewhere these keys still zoom the window. The page keeps the line
  at the top; the layout changes where it would at that browser zoom (the ToC and comment cards
  go to the text when it no longer fits beside them). One zoom for all previews, kept in the setting
  `mdplus.preview.zoom` (`0.5` to `2`); also **mdplus: Zoom in / Zoom out / Reset zoom**.
- Links within the page work; web links open in the browser, links to notes and folders in the panel
  (see below), and links to other local files in VS Code.
- One panel per note; the two commands move it. Scripts in a note's own HTML do not run in the panel.

The same page is also an editor of its own: **Reopen Editor With... → mdplus Preview** shows it
in the note's tab, in place of the text editor, and **Set Default for '\*.md'** there makes it
what opens for every Markdown file. Reopen with **Text Editor** to edit, or `Cmd`+double-click
(`Ctrl`+double-click) the page to open the text beside it.

Moving between notes:

- **mdplus: Open notes** (also in the menu of a folder in the Explorer) shows a folder's landing
  page, with its `index.md` or `README.md` and a list of its notes that you can filter and sort.
  A folder folds from the arrow beside its name, and **Details** adds each note's description and
  authors. The command opens the active note's folder, else the project's.
- A note clicked in the list opens in a preview beside it, and the next one in the same preview. The
  list stays, with the note marked.
- In a note, the folders above the title lead to their lists, and **Go to note** (or `/` while the
  page has the focus) opens a box to pick another note by title or path.
- A link in a note opens the other note in the same panel, and the arrow in the panel's title bar
  goes back. `Cmd`+click (`Ctrl`+click) opens a new panel. The text editor stays where it is until
  you `Cmd`+double-click (`Ctrl`+double-click) the page.
- In the **mdplus Preview** editor, another note opens in a tab of its own and a folder in a panel,
  so there is no Back.

To put the two commands on VS Code's own preview shortcuts, add these to `keybindings.json`:

```json
{ "key": "cmd+k v", "command": "mdplus.openPreview", "when": "editorTextFocus && editorLangId == markdown" },
{ "key": "cmd+shift+v", "command": "mdplus.openPreviewHere", "when": "editorTextFocus && editorLangId == markdown" }
```

## Comments

Comments (`{==text==}{>>@name: comment<<}`) show in the built-in preview as a highlight with
the thread on a card below the paragraph. **mdplus: Add comment** (`Cmd+Alt+M` / `Ctrl+Alt+M`,
also in the editor's context menu) wraps the selection and puts the cursor in the comment; with
no selection it inserts a comment at the cursor. **mdplus: Suggest change** (context menu) wraps
the selection as a suggested edit, `{~~old~>new~~}{>>@name: <<}`, with the new half selected to type
over; with no selection it inserts `{++…++}`. The name comes from the `mdplus.author` setting, or
your user name.

In the mdplus preview panel you can also comment on the page itself, as on a page shown by
`mdplus serve`: select text and press **Comment** or **Suggest**; **Reply** and **Resolve** are at
the foot of each card (**Accept**, **Reject** and **Reply** on a suggestion), and **Edit** (your own) and **Delete** show when you point at a comment. Each is an ordinary edit of the document, which you can undo and which is
written when you save. In a note that no editor shows, it is written to the file at once, and cannot
be undone from VS Code.

## Conflicts with other preview extensions

Other extensions can render the same syntax in the preview. mdplus takes precedence and
switches off only their overlapping rules:

| Extension | Rules switched off | Syntax |
|---|---|---|
| VS Code Markdown Math (built in) | `math_block`, `math_inline`, `math_inline_block`, `math_inline_bare_block` | `$...$`, `$$...$$` |
| MyST Markdown | `math_block`, `math_inline`, `colon_fence`, `convert_front_matter` | math, `:::` blocks, front matter |
| Markdown Obsidian Alert | `admonition_from_blockquote`, `admonition_line_offset`, `admonition_numbering` | `> [!note]` callouts |

Their other features keep working. Front matter is never shown (it holds settings); a
front-matter `title` becomes the title block.

If the preview still looks wrong, **Developer: Show Running Extensions** lists the active
extensions; look for others that contribute Markdown preview plugins.
