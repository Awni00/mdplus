# Demo video: script

About 44 s at 1920×1080, one take per theme (light, dark); the page follows VS Code's theme.
Drafted 2026-12-17, recorded and captioned 2026-12-18. The note starts as `demo/revise.start.md`
(section 1, with a folded `::: proof-` and its `Sketch:` line); section 2 is typed in the take.

## Story

Write, then read, then review. The note is open in VS Code, source on the left and the mdplus
page on the right. A second section is typed and the page follows every key: a numbered heading,
math, a numbered theorem with a display equation, a callout with references and a citation.
Pointing at a reference shows what it names; a proof opens from its one-line sketch and folds
again. Then the collaboration: a comment from the page, the agent's two suggested edits (off
screen; the "Agent" chip stands for it), Accept for one and Reject for the other.

## Beats

| # | Beat | On screen | Camera | Headline / subline |
|---|---|---|---|---|
| 0 | intro (2 s) | Lockup | | **Rich documents from simple Markdown** / Math · Theorems · Cross-references · Citations · Callouts / Real-time preview · In-page annotations · VS Code extension · Agent skill |
| 1 | write | `## Bounded samples {#sec:hoeffding}` and a sentence with `$\eps$` typed | editor and page | **Write plain Markdown** / The page updates as you type |
| 2 | theorem | `::: theorem (Hoeffding) {#thm:hoeffding}`, its statement and display `{#eq:hoeffding}` typed | editor and page | **Math and numbered theorems** / LaTeX with your own macros; theorems and equations numbered for you |
| 3 | callout | `> [!tip]` with `@thm:chebyshev`, `@thm:hoeffding` and `[@cover, ch. 11]`, each inserted whole | editor and page | **References, citations, callouts** / `@thm:chebyshev` becomes a linked "Theorem 1.1" |
| 4 | hover | Pointer on "Theorem 1.1" in the tip: its hover card | page, 2× | **Point at a reference to see it** |
| 5 | fold | Scroll up; the folded proof opens, then folds to its sketch | page, 2× | **Proofs fold to a sketch** / Click to read the whole proof |
| 6 | comment | Select "very slowly", Comment, "How slowly? Give the rate.", ⌘↵ (signed Author) | page, 2× | **Built for real-time human-agent collaboration** / Leave comments on the page for your agent |
| 7 | agent | Agent chip: "Reading your comments", "Suggested 2 edits"; a replacement ("only like $1/\eps^2$") and a deletion (" on the tail") appear | whole window | (same headline) / Your agent answers with suggested edits |
| 8 | review | Accept the replacement, Reject the deletion | page, 2× | (same headline) / Accept or reject each one in a click |
| 9 | outro (2.8 s) | Lockup | | **Rich documents from simple Markdown** / `npm install -g @awni/mdplus` |

Playback speeds and cameras are in `src/timeline.ts`; the driver's beats in `../revise.mjs`.

## Left out

Point comments (by design); the table of contents, figures, tables, footnotes, code; the page's
light/dark toggle (the takes follow VS Code); zoom and scroll sync; the command line (`render`,
`check`, `serve`) and the single-file output (the README's speed clip covers it).

## For a re-record

- Also show the author's own suggested edit (Suggest from the page), not only the agent's.
- Fix the suggestion card first: at this panel width its header ("Author suggests a replacement")
  wraps and "Reply" spills past the card's edge.
