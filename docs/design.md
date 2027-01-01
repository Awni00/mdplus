# mdplus: design

## Goal

A small, fast tool that turns Markdown with math into rich HTML pages: a lightweight
replacement for Quarto for notes, plans and reports. It is written for people and for
coding agents alike: notes and task documents in a project, rendered or checked in a
fraction of a second.

**Guiding principle:** using the tool must be easy and minimal, and it must be very fast.
This decides what goes in and what stays out.

## Why Quarto is slow and heavy, and the rules that follow

Quarto takes 2.5 s to render a typical note from the command line and writes 13 files
(measurements in [benchmarks.md](benchmarks.md)). Where that time and weight come from, and
the rule mdplus follows instead:

| Quarto cost | mdplus rule |
|---|---|
| Several runtimes (Deno, then a Pandoc subprocess), each started per render | **One process, one pass:** Markdown → tokens → HTML string. No subprocesses, no format conversions, no reprocessing of the HTML. |
| Long Lua filter chain over Pandoc's tree, then HTML post-processing | Features are markdown-it plugins working on one token stream. |
| Bootstrap SCSS compiled into CSS on every render | **No style compile:** plain prebuilt CSS; a theme is a CSS file or a set of CSS variables. |
| Every page checked for code; Jupyter kernels; freeze/caching | **No code execution, ever.** Computation happens outside; pages display its results. |
| Project scanning, navigation, search index, sitemap | Single documents. `render` never looks beyond its note; the notes of a folder are listed only when their list is opened (see Moving between notes). A site mode, if it comes, is incremental. |
| Heavy output (Bootstrap, several JS bundles) | **Minimal output:** our CSS plus KaTeX's; scripts only for features a page uses. |
| `.quarto/`, `_freeze/`, `*_files/`, `site_libs/` left in the project | **Writes only what is asked for** (see Requirements). |

Further rules:
- **Each feature costs time only when a page uses it** (code highlighting, citations, ToC).
- **Zero configuration to start:** the config is optional, and front matter overrides it.

## Requirements

- **Speed:** under 100 ms to render a typical note in a warm process (`serve`, VS Code);
  under 0.5 s for a cold `render`. A benchmark in the test suite enforces this.
- **Nothing extra written to the project:**
  - `render` writes exactly one file (default `<note>.html` next to the source, or `-o`),
    with CSS, KaTeX fonts and images packed in;
  - `check`, `comments` and `config` write nothing; `serve` and the VS Code extension write
    nothing either, except to the note itself (or the included file the text comes from)
    when a comment is made on the page;
  - installing writes nothing to projects (one global install; no `node_modules/` or
    `package.json` in project repos);
  - no hidden folders, caches or temp files.
- **Maintenance budget:** core of about 3,750 lines (raised from 1,500, which the core had
  outgrown before includes, from 3,000 for plugins, then from 3,500 for moving between notes and
  comment threads in titles); under ten runtime dependencies, counting bundled libraries.

## Scope

| | Contents |
|---|---|
| **v1** | GitHub Markdown; multi-file notes (includes); callouts (Obsidian syntax); math with LaTeX macros from `.sty` files; front-matter title block; ToC; section numbering; theorem-like blocks with labels and cross-references (`sec`, `thm`, `eq`, `fig`, ...); figures and tables with captions; citations from `.bib` (two styles); hover tips for references and citations; footnotes; comments and suggested edits (CriticMarkup); code highlighting; themes (light/dark toggle, print CSS); commands `render`, `serve`, `check`, `comments`, `config`; VS Code extension; an agent skill |
| **Since v1** | Calling an agent from a comment (`/agent`, `comments --wait`); Plugins that draw fenced blocks, with starter plugins for Graphviz, Mermaid and CSV tables; captions on any fenced block; command `plugin`; moving between notes in `serve` and the VS Code panel (a landing page for each folder, a breadcrumb, a "go to note" box) |
| **Possible later** | Interactive figures and simple built-in charts; data includes; a section file that names its note (`root:`), so its preview shows the whole note; wide and margin figures; tabsets; plugins for `:::` blocks (dot-tasks task `plugin-block-kinds`); pseudocode blocks; a multi-page site written from a folder (browsing one is in); wiki links and backlinks |
| **Non-goals** | Code execution; LaTeX, Word or PDF output (beyond printing the page); slides |

## Syntax

Plain GitHub Markdown stays valid. Additions:

- **Callouts:** Obsidian syntax, a superset of GitHub alerts, so plain alerts still render on GitHub.
  ```markdown
  > [!note]- Open question        (- collapsed, + open, neither: not collapsible)
  > Body text.
  ```
  The five GitHub types are built in; custom types (e.g. `decision`, `question`) are
  defined in the config with a colour and an icon.
- **Theorem-like blocks:** `:::` containers with an optional title and label. Nesting uses
  more colons (`::::`).
  ```markdown
  ::: theorem (Chain rule) {#thm:chain-rule}
  ...
  :::

  ::: proof
  ...
  :::
  ```
  Kinds: theorem, proposition, lemma, corollary, claim, conjecture, definition, example,
  remark, exercise (numbered, shared counter by default; from 1 in each section when sections are
  numbered, else through the whole note), plus proof and unnumbered kinds
  (intuition, note). Starred kinds are unnumbered.
- **Folding proofs:** `::: proof-` starts closed and `::: proof+` open, as `-`/`+` do for
  callouts; `proofs: { fold: none | open | closed }` sets it for unmarked proofs (default
  `none`: they do not fold). Only proofs fold; a marker on another kind is a warning.
  ```markdown
  ::: proof-
  Sketch: Markov's inequality applied to $(X-\mu)^2$.

  Full proof ...
  :::
  ```
  - A first paragraph starting `Sketch:` is the proof's lead line: the sketch is muted, stays
    visible when the proof is closed and when it is open, and works on proofs that do not fold.
  - A folding proof is a `<details>`, its head (and sketch) the `<summary>`, so it works
    without a script; printing opens every proof, and a link to a label inside a closed proof
    opens it.
  - Look: a chevron hangs in the left margin and an open proof gets a hairline rule there, so
    the text stays flush with the body; closed, the line reads "Proof. ⋯ ■" (or the sketch in
    place of the ellipsis). Below 48rem the margin is too small, and the rule moves to the
    column edge with the text indented.
  - Open and without a sketch, the head runs into the first paragraph: both are inline, and the
    box that `<details>` puts around its content (`::details-content`) is taken out of the way. As a
    float, the head went down beside a stack of comment cards that reached past the proof, since a
    float cannot sit higher than an earlier one. In browsers without `::details-content` it still is one.
- **Labels:** `type:key` (`sec`, `def`, `thm`, `prop`, `lem`, `cor`, `clm`, `rem`, `ex`,
  `eq`, `fig`, `tab`).
  - sections: `## Chain rule {#sec:chain-rule}`;
  - equations: `$$ ... $$ {#eq:chain-rule}`;
  - figures: `![Caption](path){#fig:curves}`;
  - tables: a caption line after the table, `: Caption {#tab:results}`;
  - fenced blocks: the same caption line after the block, drawn by a plugin or not (see Plugins).
- **References:** `@thm:chain-rule` renders as "Theorem 2" with a link (cleveref style).
  `@key` and `[@key, p. 3]` without a known type prefix are citations (Pandoc syntax).
  - A textual citation takes a locator in brackets: `@key [Thm. 6]` → "Author et al. (2025,
    Thm. 6)", numbered "Author et al. [3, Thm. 6]". The bracket follows the key directly or
    after one space, on the same line. It is not a locator when it is empty, holds `[`, `;` or
    `@`, is a footnote (`[^1]`) or is a link (`[text](url)`, `[text][label]`, a `[label]` with a
    definition, `[text]{...}`). This is narrower than Pandoc, which also takes a bracket after
    any amount of space, drops an empty one, and merges a citation inside the bracket
    (`@a [see @b]`) into the first. A cross-reference takes none.
  - Both work inside a highlight or a suggestion, also as its first word: `{==@key==}`,
    `{++@thm:a++}`.
- **Comments:** CriticMarkup, so comments live in the source, where people and agents both
  read and write them.
  ```markdown
  a bound that {==holds for every $n$==}{>>@awni: Say "non-asymptotic"?<<}{>>@claude: Agreed.<<}
  ```
  - `{==text==}` highlights; the `{>>...<<}` comments directly after it form one thread. A
    comment alone marks a point. `@name:` at the start of a comment is its author.
  - A thread is a card in the right margin on wide pages, and below its block on narrow pages,
    in print and in the VS Code preview. Both copies are in the page and the stylesheet shows
    one, so the layout needs no script. Pointing at a highlight lights up its card and the other
    way round: the highlight and both cards carry the thread's number (`data-t`), and a small
    script (only on pages with threads) lights them together, since a highlight's neighbour
    selectors reach only the margin copy. A display or `:::` block lists the numbers of all its
    threads, and is pointed at as a whole (a `:::` block by its head).
  - Each author has a colour (from the name). A highlight and its card are tinted with the
    colour of the thread's first author; a highlight with no author stays amber. While a thread
    is lit, its card in the margin steps toward the text and the other threads fade.
  - Clicking a highlight (or a display, or a `:::` block's head) pins its thread: it stays lit
    until Esc or a click elsewhere, and the cards in the margin slide together until its card is
    level with it, so a card pushed down by its neighbours can be read and answered. A new drawing
    of the page keeps the pin while its thread is there. Clicking a card in the margin pins its
    thread the other way round: the card stays under the pointer and the page scrolls with the
    slide, so the highlight comes level with the card. Narrow pages have no margin and no slide.
  - **Folding.** Every thread folds to one line: its first author and words, and a small switch with
    the number of comments, in the colour of whoever wrote the last, so it shows whose turn it is. On
    an open card the switch is at the end of the first name row, after Edit and Delete, in the same
    place as on the folded line, so a second click undoes the first. A long thread (over 9rem) has a
    second one at its bottom, "Fold", at the end of the footer (on a static page, which has no footer,
    in a row of its own). Folding from there keeps the folded line in view. The cards below move up
    and down with a thread that folds and unfolds; none covers another.
    - An open long thread shows its first comment, which says what it is about, and its last turn: the
      comments its last author ends with and the run by another author that they answer, however many
      each is (`A B A B A A B B B` ends with `A A B B B`). A row between them, "4 earlier comments",
      shows the rest in place and then reads "Hide earlier comments". It is there when two comments or
      more would be hidden. Folding the thread brings the short view back. While a reply or an edit is
      being written, no comment in view gives way to one that arrives.
    - A page starts with the long threads folded that would push the next card away from its text
      (on narrow pages, where a card pushes the text itself apart, all long ones), and the others
      open. The height that counts is the short view's. This depends on the layout, so the page's
      script decides (`comments-hover.js`), again whenever the text moves, for the threads nobody
      has set.
    - A thread set by hand stays that way until the page is reloaded, also when the page is drawn
      anew and the threads are renumbered. Esc and a click elsewhere let go of a pinned thread and
      fold nothing. Clicking a highlight unfolds its thread, and a thread that is replied to or
      edited stays open. While it is written in, it does not fold: the switch leads to the draft.
    - Nothing of this is in the HTML: without the script, and in print, every thread is open in full.
  - **From thread to thread** (decided in December 2026). A pill at the bottom of the cards' column, on
    pages with two threads or more, has an arrow on either side of the number of threads ("5 / 11" while
    one is pinned). The number opens a list of them all, one line each as on a folded card, which stays
    open while the reader goes from one to another (except on a phone, where it would cover the card);
    Esc, the number or a click in the text closes it. `n` and `p` step too.
    - A step unfolds and pins the thread, opens a closed proof or callout around its text, and scrolls
      the page with the cards' slide, so that the text comes to the same height each time. The last
      thread is followed by the first, and threads on one block come one by one.
    - With none pinned it starts from what is in view. After Esc, or once the pinned thread is resolved,
      it goes on from there, unless the reader has scrolled away.
    - It also reaches threads whose card is below the text, on narrow pages and in table cells. There it
      lights the thread and scrolls to it, and that is the one way to pin one.
    - While a comment is being written, a step leads to the draft.
    - The pill keeps its width, so the arrows stay under the pointer. The page ends below the last card,
      so that it can be scrolled clear of the pill.
    - Considered and left: arrows on the pinned card alone (no view of all the threads), a rail of dashes
      at the right edge as for the contents (small targets, and its list covers the card), and arrows
      that show only when the pill is pointed at (hidden, and no such thing by touch).
  - **On a whole block.** A display takes threads after its closing `$$`, a `:::` block on its
    opening line, a figure after its image, a table at the end of its caption line, in any order
    with the label; each `{>>...<<}` run is a thread:
    ```markdown
    $$ {#eq:descent} {>>@awni: For $\eta \le 1/L$ only?<<}
    ::: theorem (Descent lemma) {#thm:descent} {>>@awni: Merge with Lemma 3?<<}
    ![Training loss](loss.png){#fig:loss} {>>@awni: Log scale?<<}
    : Results on the test set {#tab:results} {>>@awni: Add standard deviations.<<}
    ```
    Nothing enters the TeX or the title, so KaTeX never sees a comment: CriticMarkup inside a
    formula cannot work (TeX braces), and KaTeX output has no map back to TeX positions. The
    display is highlighted as a whole, a `:::` block by its head; the cards float from an
    anchor just before the block, in one box, since a float of its own for each would push down the
    head of an open proof where that is a float too (see Folding proofs). On narrow pages the card
    goes after the display, after the head paragraph of a block, and after the whole block for a proof
    (the tombstone wants the last paragraph last) or a folding proof. A figure or table is highlighted
    by its "Figure 1." label, and its cards sit level with it: a figure's anchor is between the image
    and the caption, a table's before the table (its caption is on top); on narrow pages the card goes
    after it.
    Threads at the end of a caption line follow a highlight's comment only as its replies, so
    `: Results {==here==}{>>...<<}` stays a comment in the caption.
  - **In a callout's title.** The highlight stays in the title, and the card floats from an anchor
    just before the callout, level with the title. Inside the title it would stretch the callout (a
    flex box grows to hold a float), and a click on it would toggle a callout that folds. On narrow
    pages the card goes after the title, or after the whole callout when it folds. A title that is
    only a comment keeps the default one: `> [!note] {>>...<<}` is "Note" with a comment.
  - **In a `:::` block's title.** `::: theorem (A {==title==}{>>...<<} here)`. The highlight stays in
    the head, and the card floats from an anchor just before the block, level with the head, so a
    click on it does not toggle a folding proof. On narrow pages the card goes where one on the
    whole block goes. With both kinds, the title's cards come first, as in the source.
  - **At the end of a block.** The narrow pages' card after a callout's, `:::` block's or proof's last
    paragraph is its last child, also where it does not show. The block's spacing and the tombstone
    go by the last text instead, so a comment changes neither.
  - Each author gets one of five colours, chosen from the name.
  - `comments: hide` (a setting like any other, e.g. `--set comments=hide`) renders a clean
    page for sharing: the comments are dropped and the highlighted text stays.
- **Suggested edits:** the other CriticMarkup marks, so an agent or a reviewer can propose a
  change that the author takes or leaves, instead of making it.
  ```markdown
  gradient descent {~~is guaranteed to converge~>converges~~}{>>@claude: Shorter.<<}
  the bound {--really --}{>>@claude:<<}holds{++ for every $n$++}{>>@awni: Make it explicit.<<}
  ```
  - `{~~old~>new~~}` replaces, `{--old--}` deletes, `{++new++}` inserts (`{~~old~>~~}` and
    `{~~~>new~~}` count as a deletion and an insertion). A thread after one is its discussion, as
    after a highlight; its first comment says who suggested it, empty (`{>>@name:<<}`) when no
    reason is given, so every suggestion has an author and can be replied to.
  - Shown as tracked changes: old text struck in red, new text underlined in green, in fixed
    colours (the author's colour is on the card). Formulas get hand-drawn lines, since
    text-decoration does not reach KaTeX's boxes. There is no diff in the card: the mark and the
    card are linked by pointing and pinning, and the card says "name suggests a replacement",
    "deleting" or "inserting". A suggestion without a thread has a card too ("Suggests
    inserting"), so hand-written or imported CriticMarkup can be reviewed.
  - The marks are claimed by the inline rule before strikethrough (`~~`) and the dash typography
    (`{--`) can touch them. A mark inside a comment's text or inside another mark is drawn
    without a card of its own.
  - `comments: hide` shows the text as written, as if every suggestion were rejected.
    `mdplus comments` prints `replace "old" → "new"`, `delete "old"` or `insert "new"` (source
    text), then the thread. `mdplus check` warns on a `{++`, `{--` or `{~~` not closed in its
    paragraph (a suggestion cannot cross a blank line) and on `{~~…~~}` without `~>`.
- **Includes:** a note can be split across files, as with LaTeX's `\input`. A line holding only
  a link marked `{.include}` is replaced by that file's text:
  ```markdown
  [Setting](sections/setting.md){.include}
  ```
  On GitHub the line is a working link to the section (followed by the literal `{.include}`, as
  labels show `{#sec:key}`), so the note reads as an outline of its files.
  - **Splicing.** The files' text is joined before parsing, with a blank line around each
    included file, so labels, numbering, the ToC, citations and macros work across files. The
    spliced source keeps where each line came from: diagnostics, `mdplus comments`, page
    comments and scroll sync all use the file and line the text is in.
  - **The line:** at most three spaces of indent, outside code blocks and HTML comments; a link
    not alone on its line, or without the marker, stays a link. Paths start from the including
    file's folder; included files may include others (a cycle is an error, as is a file not
    found or a URL, and the line then stays a link).
  - **Paths in an included file** (images, links, its own includes) start from its own folder,
    as on GitHub and in the editor; links and linked images are rewritten to start from the
    note's.
  - **Front matter** of an included file is dropped. Keys other than `title`, `subtitle`,
    `description`, `author` and `date` get a warning: settings come from the note's front matter
    and the config, and config scopes match the note's path.
  - **A block left open** at an included file's end (a code fence, `<!--`, a `:::` block) is
    closed there, with a warning, so it cannot run on into the next file.
  - **Footnote and link labels** share one namespace: a label defined in two files is an error
    at both places (otherwise the second silently wins).
  - **Headings** are used as written; the usual convention is a `#` heading at the top of each
    section file, with the note's title in its front matter.
  - **A section file on its own** (`render`, `serve`, the panel) renders alone: references to
    other files show as undefined, the note's front matter does not apply, and its leading `#`
    becomes the title.
  - **Cost:** a note without `{.include}` in its text skips the splice entirely.
- **Front matter (YAML):** `title`, `subtitle`, `date`, `author`, plus any config key as an override.
  `description` is for the list of a folder's notes and does not show in the note itself.
- **Typography:** straight quotes become curly, `--` and `---` become dashes and `...` an
  ellipsis, outside code and math (close to Pandoc's `smart`). Everything else stays as typed:
  markdown-it's typographer would also make `(c)` ©, `(r)` ®, `(tm)` ™, `+-` ±, `1..n` `1…n`,
  and shorten `,,` and runs of `?` and `!`, which breaks inline lists like "(a), (b), (c)" and
  leaves page comments unable to find such text in the source. VS Code's built-in preview keeps
  its own `markdown.preview.typographer` setting (off by default).

## Comments from the page

On a page shown by `mdplus serve`, selecting text offers "Comment" and "Suggest"; a card offers
"Reply" and "Resolve" ("Accept", "Reject" and "Reply" on a suggestion), and each comment in it
"Edit" and "Delete". Each action is one edit of
the note's source, after which the page updates like after any other save.

- **Buttons.** Small buttons, all in one style. "Reply" and "Resolve" sit in a footer
  under the thread's last comment, always shown, next to where a reply appears; the card keeps
  room for the footer in its padding, so cards are laid out (and a pinned one slid) at their full
  height before the script adds the buttons. "Edit" and "Delete" are icons at the right of a
  comment's name row, before the fold switch, shown while it is pointed at and always on touch
  screens (a comment without a name has them at the right of its first line). They keep their room,
  so the text goes round them. On a long suggestion's card in the margin, where the footer's four
  labels do not fit, "Reply" and "Fold" are icons too. An earlier bar floating over the card's top edge covered the name row's buttons.
- **By touch or pen.** A selection made by touch ends without a `mouseup`, so its buttons come once it
  has rested for 350 ms, and below the text, as the system's own menu is above. Nothing can be pointed at,
  so a tap on a block shows its "Comment" button and a tap elsewhere hides it. Buttons are larger, text
  fields are 16px (smaller ones are zoomed into), and the composer is moved above the on-screen
  keyboard. It goes by what pointed last, so a mouse on the same device works as elsewhere.

- **Finding the place.** markdown-it records the source lines of a block, not positions inside
  it. The served page therefore carries each text block's lines (`data-l`), and a selection is
  sent as those lines plus its content in pieces: text as shown, math by its TeX, anything
  else as a gap. The server finds the pieces again in the block's source, allowing for line
  breaks, typographic quotes and dashes, and markup between pieces.
- **When it cannot be exact.** A selection that spans blocks, or that would cut through
  emphasis, a link, code or math, becomes a comment at the end of its block, and the page says so.
- **Whole blocks.** Pointing at a display or a figure, or at the head of a `:::` block or a
  table's caption, shows a "Comment" button at its top right; a selection inside a formula also
  comments on the whole display. The new thread goes at the end of the closing `$$` line, the
  opening `:::` line, the image line or the caption line, after a space (directly after another
  thread it would be a reply). Displays carry their lines as `data-l`; `:::` blocks, figures and
  tables as `data-lb` (a table its caption's lines), since they hold text blocks of their own and
  the VS Code panel's scroll sync wants no nesting. The editor command "mdplus: Add comment" does
  the same when the cursor is in a display or on a `:::` line, or with nothing selected on a
  figure's image line or a table's caption.
- **Resolve** deletes the thread and leaves the highlighted text; git keeps the history. A thread
  with no highlight takes a space before it along, so no stray space is left.
- **Edit and Delete** act on one comment. Edit is offered on your own comments and unsigned
  ones (not to put words in another author's name); it opens the composer with the comment's
  source, which the page carries on each comment as `data-src` (the card shows it rendered),
  and keeps the `@name:` as written. Deleting the only comment of a thread resolves it. Resolve
  and Delete ask for a second click.
- **Drafts outlive changes.** A composer floats above the page, so a page update leaves it
  open, and it finds what it is for again in the new page: a thread by its comments (replies
  may have been added meanwhile), a block by its text, each nearest its old place. Its edit
  then goes with the new version. When the passage is gone, it says so and keeps the text.
- **Safety.**
  - An edit is refused unless the note on disk is exactly the version the page was drawn
    from, so it never overwrites a change made meanwhile. With includes, the page's version is
    that of the spliced source, so a change to any of the note's files makes the page stale.
  - Requests need a random token that only the served page holds, so other web pages cannot
    post edits to the local server.
- **Suggest.** The selection's pill has two halves, "Comment" and "Suggest". Suggest asks the
  host for the selection's source (one request that writes nothing) and opens a composer with
  it, in a monospace field to edit, and an optional reason. A partly selected formula is taken
  whole. The server finds the selection again, checks it is still the text the composer started
  from, and writes the narrowest mark: the words shared at both ends of the old and new text
  stay outside (`is {~~guaranteed~>sure~~} to converge`), cutting whole tokens (a formula, a code
  span or a link is one) and none at all when a half would cut through emphasis or code; an
  empty replacement is a deletion, added words an insertion. It refuses new text with
  CriticMarkup, a blank line, a line that would start a block, a line break in a heading, or an
  odd backtick or `$` (which would pair with one elsewhere in the paragraph and swallow the mark);
  Suggest is off for a selection across blocks or in a display.
- **Accept and Reject** replace a suggestion and its whole thread with the new text or the old,
  in one click (no second click: the change shows in the text at once, and git keeps the
  history); a space left doubled, or before punctuation, goes too. A suggestion's card has
  Accept, Reject and Reply in place of Reply and Resolve. Edit on your own suggestion reopens the
  composer with its new text and reason, and writes the mark anew (it may narrow, or change
  kind). Deleting its first comment clears the reason and keeps the name.
- **In the editor**, "mdplus: Suggest change" wraps the selection as `{~~sel~>sel~~}{>>@you: <<}`
  with the new half selected, or inserts `{++…++}` at the cursor.
- **Included files.** The page's lines (`data-l`) and threads are those of the spliced source;
  an edit is made there and written to the one file it falls in, which is the only file
  written. An edit that would span two files is refused.
- **Author.** The name on comments is the user name, or `serve --author <name>`.
- **Cost.** The script and its styles are part of `serve` only; a rendered file carries neither.

## Calling an agent

A comment that starts with `/agent` calls the agent working on the note. The agent runs
`mdplus comments <note or folder> --wait` in the background; it returns when there is a call, and
the end of a background command is what wakes an idle agent (Claude Code does this). So the agent
spends nothing while it waits. Decided in December 2026:

- **In the source, not a button.** The call is a comment like any other, so it needs nothing from
  the page, works the same from `serve`, the VS Code panel and any editor, and one made while the
  agent is busy is found by its next wait. In the VS Code panel, a comment on a note open in an
  editor is unsaved text, so the call goes out when the note is saved.
- **`/agent`, not `@claude`.** In a comment's text `@key` is a citation, and a name that is no key
  looks the same as a mistyped key, which must stay an error. The word is the same for every agent.
- **Only at the start** of a comment, before a space or its end, in any case (`/Agent`). Text about
  `/agent`, or a path such as `/agent/notes.md`, calls nobody.
- **A call is open until someone other than its author comments after it**, so an agent's reply
  answers it, and nothing has to be stored. `comments` marks the threads with an open call.
- **What it prints:** all threads of the notes with an open call, and no others.
- **Looking, not watching.** About once a second it compares the times and sizes of the notes' files, and
  reads a note again only when one of its files has changed. `serve` watches instead, as a page must
  follow at once, but a missed event there is made good by the next one; here it would be a call
  that nobody hears. File watching misses some: a folder that is moved in, a file replaced by an
  editor (Linux), another spelling of a name. In a folder so large that a look takes more than
  50 ms, it looks less often, at least every 10 seconds.
- **Settling.** A note's calls count when all of them are still the same at the next look, a second
  later, so that one typed in an editor that saves by itself is not taken half written. So also a
  call that was open at the start takes a second.
- **Which notes:** those named, with the files they include. Of a folder, those that `serve` lists
  from it, also later ones, and those that `landing.exclude` leaves out, as links lead to them. A
  note in a hidden folder that `landing.include` does not name is not heard, though `serve` opens it
  at its address: looking there would mean searching `.git/` and the like.
- **A note or folder that is gone** ends the wait with an error, after a few looks, so that an agent
  does not wait for nothing.
- **With `--lan`**, whoever has the link can comment, and so can call the agent.

## Moving between notes

`mdplus serve` and the VS Code panel show a folder as a page of its own, the landing page, and lead
from one note to another. It is for browsing. No file is written for it, `render` still
reads one note, and its output has none of this. Decided in December 2026:

- **The landing page** is the folder's introduction with a list of its notes below.
  - The introduction is the folder's own `index.md`, else its `README.md` (`landing.intro`, an
    ordered list of file names; capitals do not matter and `[]` means none). The first one found is
    used and left out of the list; any other is an ordinary line there. A folder never borrows its
    parent's.
  - Its title is the page's title, or else the folder's name is. A long introduction is folded to
    its first lines, with "Show all of README.md" below; its table of contents is not shown.
  - Comments on the introduction are only counted here ("Open README.md · 3 open threads"), and are read
    and answered on the file's own page.
- **The list** has one line per note, with its title, open comment threads and last edit, grouped by
  the folders directly below. A folder with a single note is one line without a heading.
  - A folder folds from the arrow in the margin, and its name leads to its own page. Folded, it still
    says how many notes and open threads it holds. What is folded is kept for later visits, for each
    page by its full path. The filter also finds notes in folded folders and shows them while it is
    on, and the orders by last edit and by open threads list every note, as they have no folders.
  - "Details" turns each line into an entry with the title, a description of up to three lines, then
    the authors, the last edit and the number of open comment threads. The description is the front
    matter's `description`, else the subtitle, never the note's first paragraph. An author's last
    part in parentheses is left out ("Claude (Opus 5.5)" is "Claude"), and pointing at the authors
    shows it. The list starts without details; the choice holds for all folders and is kept in the
    browser, or in VS Code, for later visits.
  - Comments are counted by thread everywhere here, so replies do not add to the number.
  - A filter matches titles and paths, and with details on also descriptions and authors. The order
    is by folder, by last edit or by open threads. "Last edit" is the file's, not the `date` in the
    note.
  - The page follows the folder live, and keeps the filter, the order and the place. Back finds them
    as they were left; a link to the folder starts without a filter.
- **In a note**, a breadcrumb above the title leads to the landing page of each folder above it, and
  "Go to note" (the button, or `/`) opens a box to pick a note by title or path with the keyboard.
  Notes of the same folder come first. There are no previous and next links, as notes have no reading
  order, and no sidebar, which would take the comment cards' room.
- **Which notes belong together.** `mdplus serve <folder>` stays inside that folder. `serve`
  on a single note, and the panel always, reach the whole project, which is the folder the config
  applies from, else the git root, else the note's own folder.
  - The user config in `~/.config` does not make a project. When the project would be the home folder
    or one above it, the note's own folder is used, and the home folder itself lists only the
    notes directly in it, unless it is named to `serve`.
  - Listed are all Markdown files, also those git ignores, except files that another note includes
    and those in `node_modules` or in folders starting with a dot. `landing.include` adds
    files from these folders, and has to name the folder (`.tasks/**/plan.md`; `*` and `**` alone do
    not stand for a dot folder); `landing.exclude` takes files off the list. A note in a dot
    folder that is not included has that folder as its project.
- **The settings** `landing.*` belong in a config or a scope. In front matter they get a warning,
  since they are about a folder and not a note. `intro` is read for each folder, as for a file
  directly in it, `include` and `exclude` once, for the top folder of the list.
- **Cost.** The list is made when a landing page or the box is first opened, never for a note alone,
  by rendering each note without its page (`src/notes.ts`). It is kept in memory, and only notes
  that changed, or whose files did, are rendered again. The 40 notes of a real project take about
  70 ms in a warm process and under a second in a new one; a test holds the list to about what
  rendering its notes takes.
- **`serve`'s addresses** are paths from the project, whatever was named, so `serve notes` opens at
  `/notes/` and a link with `../` works from a single note. A link that leaves a named folder
  gets a page saying to serve the project instead. Outside the named folder (for a note, its own),
  only notes the list can reach and the files that shown pages use are sent, and only
  requests to a local host name are answered, so that another web site cannot read notes through
  a name that points here. `--lan` adds other devices (see Reading on other devices).

## Reading on other devices

`mdplus serve --lan` serves the same pages to other devices on the network, with live updates and
comments. Without it, `serve` listens only at `127.0.0.1`. Decided in December 2026 (`src/lan.ts`):

- **The link has a key** (`?key=…`), printed with a QR code when `serve` runs in a terminal. Opening
  it keeps the key in a cookie and goes to the address without it, since a page's own links, images
  and live updates could not carry it. Without the key nothing is sent. This machine needs none.
  - The key is the same for every run, so that a bookmark stays good, and is saved in
    `~/.config/mdplus/serve-key`, readable by the user only. It opens whatever is served with `--lan`.
    `--new-key` replaces it, and devices with the old one are shut out.
  - The link uses the machine's `.local` name, which stays when its address changes. The addresses
    are printed too, for a network where the name is not found. When the port is taken `serve`
    moves to the next, as always, and says that bookmarks do not lead there.
- **What other devices get** is notes that the list can reach, folders of them and the files that
  shown pages use. Any other file of the folder is sent to this machine only, as a served project
  may hold a `.env`. So a link in a note to a PDF or a data file does not open there.
- **Safety.** A request is from this machine if its address and its host name both are. From
  elsewhere, only the machine's own name and addresses are answered, and an edit needs the page's
  token besides the key. The connection is plain HTTP: whoever can read the network's traffic can
  read the notes and the key. A certificate that browsers accept is not to be had for a local name,
  so `--lan` is for networks one trusts.
- **Comments** from another device have the same author as those made here, so they can be edited on
  either.
- **After a break** (the device slept, or `serve` was started again) the page says which version it
  shows, and gets what it missed and the token of the new run. A draft stays open through this.

## Math and macros

- KaTeX, rendered at build time (no client-side math rendering).
- An inline formula and the punctuation directly after it (`, . ; : ! ? …` and closing brackets)
  share a `<span class="nb">` that does not wrap, so a line never starts with the comma. A
  formula is an inline box, and a line may break after one whatever follows. The span adds no
  text. A formula that can wrap (several KaTeX `.base` boxes) keeps its break points, because
  only its last box is tied to the punctuation, by laying that box out inline (`base.css`).
  Checked in Chromium. Resetting `white-space` on the formula alone does not work there, since
  the break after an inline-block follows the style of the box's parent.
- **Wide displays** scroll sideways and fade out at an edge where more is hidden. An equation
  number sits beside the formula rather than in it (not KaTeX's `\tag`), so it stays in view
  while the formula scrolls.
- **A display wider than the column** gets a warning from `mdplus check`, with its line and how
  far it overflows: `note.md:41: warning: display math is about 194px (29%) wider than the column`.
  - The width is estimated without a browser, from the boxes KaTeX lays the formula out in and
    its font metrics. A multi-line environment (`aligned`, `cases`) counts by its widest line.
    Against Chrome the estimate was within 0.1em on 33 test formulas from 4 to 47em wide.
  - The column is `math.width` (default `44rem`, the page's `--width`) less the page's padding,
    672px by default, and 96px less beside an equation number. A theme that changes `--width`
    sets `math.width` to match; `math: { width: false }` switches the check off, in a config, a
    scope or one note's front matter.
  - A display within 2% of the column gets no warning.
  - Limits: the narrower column inside a callout, theorem, list or quotation is not accounted
    for, nor a theme's change of font size; with a ToC on a wide screen the column is 32px wider
    than what is checked.
  - Only `check` measures (a second KaTeX pass per display); `render`, `serve` and the VS Code
    preview do not.
- **Macros** are read from the project's LaTeX `.sty` files, so notes and papers share one
  set of definitions:
  - `\newcommand`, `\renewcommand`, `\def`, `\DeclareMathOperator`, `\DeclarePairedDelimiter`,
    and xparse `\NewDocumentCommand` with starred, optional and delimited arguments
    (e.g. `\Info<\alpha>[D]`) convert to KaTeX macros automatically;
  - `macros.define` gives hand-written expansions for what can't be converted;
  - `mdplus check` lists macros it could not convert and macros used in a note but defined nowhere.

## Commands

| Command | Does |
|---|---|
| `mdplus render <note.md> [-o out.html]` | Writes one self-contained HTML file. |
| `mdplus serve <note.md or folder> [--lan]` | Renders in memory; live reload on save; updates the page in place, keeping the scroll position. Prints the URL. Comments can be added, answered and resolved on the page (see Comments from the page). A folder opens at its landing page, and a note leads to the others of its project (see Moving between notes). `--lan` serves other devices too (see Reading on other devices). |
| `mdplus check <files...>` | Reports KaTeX errors, unknown macros, broken images, undefined references and citations, and warns on display math wider than the column; nonzero exit on errors. Writes nothing. A note is checked with its included files (`check note.md` checks them all, each problem at its own file and line); a file that another file of the same run includes is checked only as part of it, so `check folder/` does not check sections alone. |
| `mdplus comments <files...> [--wait]` | Lists the comment threads: `file:line: "highlighted text"`, then one line per comment, at the file the thread is in. For agents and for a quick review; includes comments the settings hide. Writes nothing. Included files are listed as for `check`. `--wait` returns once a comment calls the agent (see Calling an agent). |
| `mdplus vscode [--editor <command>]` | Installs or updates the VS Code extension from the `.vsix` shipped in the package, by running the editor's own command (`code --install-extension`). The CLI never prompts for this. |
| `mdplus config <note.md>` | Prints the settings that apply to a note and which file or scope each came from. |
| `mdplus plugin add <name or folder>`, `list`, `guide [name]`, `remove <name>` | Installs, lists, explains (prints the README of) and removes plugins in `~/.config/mdplus/plugins/`. `add` and `remove` run npm there (with `mdplus vscode`, and `serve --lan`, which asks macOS for the machine's name, the only commands that start another program). `add` takes a starter plugin's name, an npm package or a folder of your own, which is linked. |

## Configuration

- **Format:** YAML, the same keys in the config and in front matter.
- **Two forms, in any folder** (both in one folder is an error):
  - `.mdplus/config.yaml`: tucked away; `.mdplus/` also holds `theme.css`, other stylesheets, icons;
  - `mdplus.yaml`: a single visible file.
- **Discovery:** from the note's folder up to the git root; the nearest config wins. If none
  is found, `~/.config/mdplus/config.yaml` applies when it exists. `--config` names one explicitly.
- **Paths:** all paths and patterns in a config are relative to the folder containing
  `.mdplus/` or `mdplus.yaml`.
- **Scopes:** `scopes:` is a list of `{paths: [globs], ...settings}` that apply different
  settings to parts of the repo.
- **Precedence (lowest first):** built-in defaults, config, matching scopes in order,
  front matter, command-line flags.
- **Merging:** settings with named entries (`macros.define`, `callouts`, `theme`, `plugins`) merge
  key by key; lists (`macros.sty`, `landing.intro`) replace.
- **A project's own front-matter keys:** a key mdplus does not know gets the warning
  `unknown setting "…" in front matter`, which catches a misspelt setting. A project whose notes
  carry metadata of their own (`status`, `related`) declares those keys with
  `frontmatter: { allow: [status, related] }`. Declared keys get no warning and are not settings
  (`mdplus config` does not list them); every other unknown key still warns. The list belongs in
  the config or a scope, where a scope's list replaces the config's. In front matter it gets a
  warning and does nothing, so a note cannot allow its own typos. `--set frontmatter.allow=…` has no effect either,
  since flags are applied after the front matter is read. A declared key is also accepted in the
  front matter of an included file.
- **Not included:** `extends:` between configs (scopes cover the need).

Example:

```yaml
# .mdplus/config.yaml
macros:
  sty: [paper/macros.sty]
  define: { '\Info': '\mathcal I' }
bibliography: paper/refs.bib
citations: author-year            # or numbered
theme: { css: .mdplus/theme.css }
callouts:
  decision: { color: '#2b7a4b', icon: check }
  question: { color: '#7a5bd1', icon: help }
numbering: { sections: true, theorems: shared }
toc: true
proofs: { fold: closed }          # unmarked proofs fold, closed; none (default) | open | closed
plugins: { mermaid: false }       # installed plugins are on; this one is off here
frontmatter: { allow: [status, related] }  # the project's own front-matter keys: no warning
math: { width: 44rem }            # the column `check` measures displays against; false: no check
landing:                          # a folder's page in serve and the VS Code panel
  intro: [index.md, README.md]    # the file above the list; the first one found (this is the default)
  include: ['.tasks/**/plan.md']  # notes in a dot folder to list as well
  exclude: [notes/old]            # files or folders to leave out

scopes:
  - paths: ['plans/**']
    theme: { css: .mdplus/plans.css }
    numbering: { sections: false }
    toc: false
  - paths: ['experiments/**']
    citations: numbered
```

## Themes

- One base stylesheet built on CSS variables (colours, fonts, widths, callout colours).
- A theme is a CSS file that overrides variables or adds rules.
- Light and dark modes with a toggle; follows the system setting by default. The toggle is part of
  the header and ends at the text column's right edge, so it follows the column in every layout,
  scrolls away with the title, and never covers the text or a comment card. With a breadcrumb it is
  in that row, after "Go to note"; else on the title's first line, which wraps clear of it; with
  no title either, in the space above the text.
- Widths: `--width` (44rem) is the text column; `--min-width` (30rem) is the narrowest it gets
  to keep comment cards in the margin; `--cm-w` (13rem) and `--cm-gap` (1.25rem) are the cards
  and their gap from the text. Cards go to the margin (page and own VS Code panel) from
  46rem = `--min-width` + `--cm-w` + `--cm-gap` + 1rem left + 0.75rem right, so a half-screen
  pane of about 750px has them; the column then takes the remaining width up to `--width`, and
  on wide screens stays centred. With a ToC they go there from 63rem (below), beside the full
  column. Media queries cannot read variables: a theme that changes `--width`, `--min-width` or
  `--cm-w` adds its own `@media screen and (min-width: …)` rules with the sums given at the
  queries in `base.css` and `comments.css`.
- By default the ToC takes no width from the text (decided in December 2026; before, a sidebar and
  cards together left a column of 30rem at 1000px). It has three forms (page and own VS Code panel):
  - **A sidebar** where it fits beside the full column: from 64rem, or 77.5rem with comment cards.
  - **A rail** below that, down to 48rem: a dash for each entry at the window's edge, with the
    current one in the accent colour. Pointing at it, a click or a tap, or Tab opens the list over
    the text, beside the rail. Esc closes it.
  - **One line** above the text on a narrower page, which opens the list below it. Without scripts
    the list is always shown there.
  - The button in the list's corner, or `t`, keeps the sidebar from 60rem on, or folds it to the
    rail at any width. What is being read stays in place. Below about 63rem a kept sidebar narrows
    the text a little (to about 650px at 60rem), since the reader asked for it. The choice is kept
    in the page's `localStorage` (also in the panel, unlike the theme), only while it differs from
    what the width gives. Where the sidebar is kept and cards do not fit too, they go below their
    blocks.
  - The list scrolls to keep the current entry in view, except under the pointer.
  - Considered and left: a button in place of the rail (does not show where you are), and a bar with
    the current section above the text (takes a line all the time).
- Print CSS so a page prints cleanly to PDF. It prints in light whatever the toggle or the system
  says: `page.js` sets `data-theme="light"` for the print, so custom themes and plugins follow.

## Citations

- Our own small BibTeX parser (no citeproc). It also reads biblatex's extended name format, which
  Better BibTeX exports for names with a particle (`family=Geer, given=Sara, prefix=van de,
  useprefix=true`). As in biblatex, with `useprefix=true` the prefix is part of the last name
  ("van de Geer, S."); otherwise only the list of references shows it ("Vaart, A. W. van der").
- Two styles: author-year and numbered. Journal-specific styles are out of scope; they
  belong in the manuscript.
- A reference list at the end of the page, or where `::: references` is placed.

## Plugins

A plugin draws fenced blocks that mdplus does not know (```` ```dot ````, ```` ```mermaid ````,
```` ```csv ````); mdplus keeps the frame. Using and writing plugins: [plugins.md](plugins.md).
Decided in December 2026 (dot-tasks task `plugin-hook`):

- **Scope:** fenced blocks only. A plugin turns a block's source into SVG or HTML; the caption,
  number, label, references, comments and scroll sync stay with the core, so every plugin gets
  them. Plugins for `:::` blocks may follow (task `plugin-block-kinds`); inline syntax and
  page-level changes are not planned.
- **Sync drawing, lazy loading:** `render()` stays sync. A plugin's optional `async load()` runs
  once per process; `render` and `check` first load just the plugins the note's fences need
  (`prepare()`, after includes are spliced), `serve` and VS Code load every installed plugin at
  start. Async-only libraries (Vega, D2) would draw in the browser; an async pre-pass can be
  added later behind a new API version.
- **The manifest in `package.json`** (`mdplus: { api, langs, kind }`) tells which languages a
  plugin claims without loading it; a note without them pays only for reading the manifests.
- **Where plugins live:** installed per user, never per project, so a cloned repository never
  brings code that runs. Installed means on; a config, scope or front matter can only switch a
  plugin off (`plugins: { name: false }`). The user config is a fallback, not merged with a
  project's, which is why installing is what turns a plugin on.
- **The bare language draws** (```` ```dot ````), as GitHub does for ```` ```mermaid ````;
  ```` ```dot {.code} ```` shows the source.
- **Captions:** a `: Caption {#fig:x}` line after any fenced block makes a numbered figure,
  or a table for a plugin of kind `tab` (or a `tab:` label on code nothing draws). So
  references resolve where the plugin is missing, and captioned code listings come for free.
  A figure's caption is below, a table's above, as before.
- **Errors** at the note's line; a block that fails shows as code under a red line, as bad math
  shows in red. Problems loading a plugin are errors at each block that needs it. `check` warns
  when a captioned block in a starter plugin's language has nothing to draw it, naming the
  command; other captioned code is a listing and stays silent.
- **Drawings in the page's colours:** SVG goes in inline, so plugins draw with `currentColor`
  and the theme's variables; mdplus prefixes element ids per block. A plugin's own `<style>`
  can follow the toggle with `:root[data-theme=dark]`.
- **Browser plugins** list scripts in `client`: inlined in pages that use them (each in its own
  `<script>`, escaped, with the panel's nonce), redrawing on `mdplus:update` and the new
  `mdplus:theme` event; their names are part of `styleKey`, so the page reloads when the set
  changes. VS Code's built-in preview runs none and leaves those blocks to VS Code.
- **Drawings are cached** in memory by plugin, language, attributes, folder and source, and the
  modification times of the files a plugin read, so a live update redraws only what changed.
- **Each plugin explains itself:** `mdplus plugin guide` prints the installed plugins' READMEs. The
  agent skill holds only what is true of every plugin and points to that command, so it covers
  plugins it has never heard of, and nothing is copied at install time that could go stale.
- **Starter plugins** live in `plugins/`, one npm package each, published on their own: graphviz
  (WebAssembly, about 35 ms to load and 10 ms a diagram), mermaid and csv, plus a template.
  Mermaid 13 draws without a browser, so the mermaid plugin draws at render time (about 0.2 s
  to load): no 2.7 MB script in the page, errors in `check`, and it works in the built-in
  preview. It draws each block in Mermaid's light and dark themes and shows the one matching
  the page, since Mermaid's own `auto` theme leaves some light fills in the dark.

## VS Code extension

- Contributes the same markdown-it plugins and stylesheet to VS Code's built-in preview
  (`markdown.markdownItPlugins`, `markdown.previewStyles`, `markdown.previewScripts`),
  turns off VS Code's own math (`markdown.math.enabled: false`), and reads macros and theme
  from the project config.
  - The content looks as on the full page, with the title block and the ToC; the width is
    set by the preview, and light/dark follows the VS Code theme.
  - The ToC is a sidebar or a box above the text, and does not fold.
  - Keeps VS Code's scroll sync, double-click to source, and updates as you type.
  - Includes are not spliced in (VS Code builds that page from one document): an include line
    shows as a plain link to the file.
  - No pill to go from comment to comment, and no `n` and `p` (a decided difference).
  - No landing pages, breadcrumb or "Go to note" box (a decided difference): VS Code follows links
    between notes there itself.
  - Plugins are loaded when the extension starts, and the preview refreshes once they are in.
    Plugins that draw at render time draw here; browser plugins' blocks are left to VS Code
    (its own Mermaid draws ```` ```mermaid ````).
- **Own preview panel** ("mdplus: Open preview to the side", and "mdplus: Open preview", over the
  text editor): a webview with the page `render` writes, plus the breadcrumb and the "Go to note"
  box, for the document as it stands in the editor, unsaved changes included.
  - **Where it opens.** A note has one panel, and each command brings it to its own place: the side,
    where the editor keeps the focus, or the editor's column, where the page takes the focus and starts
    at the line the editor was at.
  - **Updates** as on the serve page: each change is rendered again (debounced by 50 ms) and
    the page swaps its content in place; the whole page loads again only when its stylesheets
    change. Config, macro, bibliography and theme files are watched too.
  - **Comments** as on the serve page (same script, with messages in place of requests): an
    edit is refused unless the document is the text the page shows, and is applied through
    the editor, so it can be undone and the file is written only when you save. In a file that no
    editor shows, which is common once notes open from the list, it is written to the file at
    once, as by `serve`, and VS Code cannot undo it. (Through the editor it would open an unsaved
    tab, and saving that fails when VS Code's copy of the file is out of date.)
  - **Other devices** are for `serve --lan` only (a decided difference): the panel has no address that
    one could open.
  - **Moving between notes** as on the serve page, with the same landing pages, breadcrumb and
    "Go to note" box. "mdplus: Open notes" opens the landing page of the active note's folder, else
    of the project; a folder's menu in the Explorer has it too. Decided for
    what a browser does in its own way:
    - A link in a note opens another note in the same panel, at its label, and links to other files
      open in VS Code. Cmd+click (Ctrl+click) opens a new panel, and a page that
      has a panel already is brought to the front in it.
    - A folder's list and the note opened from it never share a column (decided in December 2026; on
      the serve page a note takes the list's place, as in any browser). A note clicked in the list
      opens in a preview in the next column, else in the one before, else in a new one. The list
      keeps the focus and marks the note, and the next click changes the same preview.
    - The two stay together: a folder's link in that preview leads to the list, and "Open notes" from
      a preview keeps it and shows the list in another column. Asked for from a text editor, the list
      opens over the editor and goes with the note's preview, if there is one. A folder's link in a
      preview without a list opens in the same panel.
    - A Back button in the panel's title bar ("mdplus: Back (preview)") returns to the page before, where it
      was left.
    - The text editor does not move along. Cmd+double-click (Ctrl+double-click) opens the source of
      the note shown, and a note that no editor shows follows its file on disk.
  - **Scroll sync** through the source lines on text blocks (`data-l`): the editor's first
    line goes to the top of the page and back, with positions between two marked blocks
    interpolated (code, tables, display math); a double click on the page shows that line in
    the editor. By itself it only moves an editor that is in view, since it also selects a word;
    with Cmd or Ctrl it opens one when there is none (decided in December 2026).
  - **Light or dark** with the toggle, as on the serve page, except where the page starts (a
    decided difference): as the VS Code theme, which it follows until the toggle is clicked, or
    light or dark (setting `mdplus.preview.theme`), not the system setting or a stored choice.
    The toggle's choice lasts as long as the panel, through full loads.
  - **Included files** are followed like the note: the page uses their editors' unsaved text
    and updates as you type in one; a comment on their text is an edit of that file's
    document; an included file's editor scrolls its part of the page and back, and Cmd+double-click
    (Ctrl+double-click) on that part opens the file at that line.
  - Plugins as on the serve page. A page drawn before the plugins were loaded is drawn again
    once they are.
  - Scripts run only with the panel's nonce (content security policy), so none from a note's
    own HTML; images load through the webview from the note's folder and the workspace.
  - **As an editor.** The same page is registered as a custom editor for `*.md` ("mdplus
    Preview", an option, not the default), so it is listed under "Reopen Editor With..." and
    can be made the default; it then takes the text editor's place in the tab. VS Code ties such
    an editor to its file, so there (a decided difference) a link to another note opens that note
    as an editor of its own in the same column, a folder opens in a separate panel, and there is
    no Back.

## Architecture and packaging

- **Node + TypeScript**, bundled with esbuild into one file per package.
- **One repo, two packages:** core + CLI (`mdplus`), and the VS Code extension, which imports the core.
- **Install:** `npm i -g @awni/mdplus`, or `npm i -g .` from the repo.
- **The extension ships in the npm package** (`mdplus.vsix`, built by `prepack`) and is installed
  with `mdplus vscode`: one channel, the extension always matches the CLI, and no account is
  needed. It about doubles the download (0.7 → 1.5 MB). Its id is `awni00.mdplus-preview`,
  chosen now so that a later Marketplace release keeps the same id.
- **Dependencies:** markdown-it (with its container and footnote plugins), KaTeX, a YAML
  parser, highlight.js and qrcode-generator (the link of `serve --lan`), all bundled at build time. No file-watcher library (`fs.watch`),
  no WebSocket library (server-sent events), no argument parser.
- **Tests:** golden-file tests (Markdown in, HTML out) per feature; a speed benchmark;
  `check` tests on broken inputs. Every test runs with `XDG_CONFIG_HOME` in a temporary folder
  holding fixture plugins (`test/setup.mjs`), so the machine's own config and plugins never
  change a result. `npm run test:plugins` runs the starter plugins' own tests.
- **Plugins** (`plugins/`) are plain ES modules with no build step, each its own package with
  its own dependencies; none is part of the core or counts toward its budget.
- **Agent skill:** `skill/mdplus/SKILL.md`, under 100 lines on syntax, commands and config,
  so a coding agent can write, check and show notes.
