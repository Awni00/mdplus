// Loaded before every test file (--import): a fresh user config folder, so the machine's own config
// and installed plugins never change the results, holding the fixture plugins as if installed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "mdplus-xdg-"));
process.env.XDG_CONFIG_HOME = home;
process.on("exit", () => fs.rmSync(home, { recursive: true, force: true }));

const fixtures = path.join(import.meta.dirname, "fixtures", "plugins"), dir = path.join(home, "mdplus", "plugins");
const dependencies = {};
for (const name of fs.readdirSync(fixtures)) {
  const pkg = JSON.parse(fs.readFileSync(path.join(fixtures, name, "package.json"), "utf8")).name;
  fs.cpSync(path.join(fixtures, name), path.join(dir, "node_modules", pkg), { recursive: true });
  dependencies[pkg] = `file:${path.join(fixtures, name)}`;
}
fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ private: true, dependencies }, null, 2));
