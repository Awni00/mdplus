// mdplus comments --wait: waits until a thread calls the agent (comments.ts, `calls`). It looks at
// the files' times and sizes about once a second and reads a note again only when one of its files
// has changed. That is slower to react than watching the files, but it misses nothing: not a folder
// that is moved in or replaced, nor a file under another spelling of its name, on any system.

import fs from "node:fs";
import path from "node:path";
import { calls } from "./comments.js";
import { stampOf } from "./config.js";
import { noteIndex, notesIn } from "./notes.js";
import { type RenderOptions, type RenderResult, render } from "./render.js";

type Options = Pick<RenderOptions, "config" | "set">;
export interface Drawn { file: string; r: RenderResult }

/** A note drawn for its threads, also where the settings hide them from the page. */
export const drawn = (file: string, opts: Options): Drawn =>
  ({ file, r: render(fs.readFileSync(file, "utf8"), file, { ...opts, set: [...(opts.set ?? []), "comments=show"], images: "check", fragment: true }) });

// The stamp of a file, "" without one.
const stampAt = (f: string) => { try { return stampOf(f); } catch { return ""; } };
// The threads of a note with an open call, each as its comments.
const openIn = (r: RenderResult) => r.threads.filter(calls).map((t) => JSON.stringify(t.comments));

/** The notes among the files and folders given in which a thread calls the agent, once there are
 *  any. Of a folder, those that `serve` lists from it and those it leaves out, also later ones.
 *  `waiting` is told how many notes there are when the first look found no call. */
export async function called(targets: string[], opts: Options, waiting: (notes: number) => void): Promise<Drawn[]> {
  // What was named as a file stays one: a folder in its place later is an error, and the reverse.
  const paths = targets.map((f) => path.resolve(f)), indexes = paths.map((p) => (fs.statSync(p).isDirectory() ? noteIndex(p, opts, true) : null));
  // Of each note: its open calls, and the stamps of its files. It is read again until the stamps
  // are from before the reading, as a file may change between the two.
  let known = new Map<string, { calls: string[]; stamps: Map<string, string>; sure: boolean }>();

  const among = (open: string[], f: string) => open.length > 0 && open.every((c) => known.get(f)?.calls.includes(c));

  function look() {
    const next: typeof known = new Map(), stamps = new Map<string, string>();
    const at = (f: string) => { if (!stamps.has(f)) stamps.set(f, stampAt(f)); return stamps.get(f)!; };
    const read = (f: string) => {
      const k = known.get(f);
      at(f);
      const same = k ? [...k.stamps].map(([d, s]) => at(d) === s) : [];   // all of them, before the note is read
      if (k?.sure && same.every(Boolean)) { next.set(f, k); return; }
      const { r } = drawn(f, opts);
      // An include that could not be read although it is there is tried again.
      const sure = r.deps.every((d) => stamps.has(d)) && !r.spliced.missing.some(at);
      next.set(f, { calls: openIn(r), stamps: new Map(r.deps.map((d) => [d, at(d)])), sure });
    };
    paths.forEach((p, i) => {
      if (!indexes[i]) return read(p);   // gone: an error
      fs.readdirSync(p);                 // the same for a folder
      for (const f of indexes[i].files()) try { read(f); } catch { /* gone since, or not one that serve can draw */ }
    });
    // A note counts when all its open calls were there at the last look too, so that one typed in an
    // editor that saves by itself is not taken half written.
    const settled = [...next].filter(([f, k]) => among(k.calls, f)).map(([f]) => f);
    known = next;
    return settled;
  }

  // An error counts when it stays: an editor may remove a file for a moment to save it.
  for (let failed = 0, told = false; ;) {
    const t = performance.now();
    try {
      const settled = look();
      // Drawn once more, for what has changed since: a call may have been answered, or another begun.
      const out = settled.length ? notesIn(settled).map((f) => drawn(f, opts)).filter((d) => among(openIn(d.r), d.file)) : [];
      if (out.length) return out;
      failed = 0;
    } catch (e) { if (++failed > 3) throw e; }
    const open = [...known.values()].some((k) => k.calls.length);
    if (!open && !failed && !told) { told = true; waiting(known.size); }
    // In a folder so large that a look takes long, it looks less often.
    await new Promise((ok) => setTimeout(ok, open || failed ? 1000 : Math.min(10_000, Math.max(1000, 20 * (performance.now() - t)))));
  }
}
