import assert from "node:assert/strict";
import test from "node:test";
import { classify } from "./check-scope.mjs";

for (const [name, files, web, rust] of [
  ["status only", ["docs/STATUS.md"], false, false],
  ["notes and docs", ["docs/changes/update.md", "README.md"], false, false],
  ["frontend and docs", ["apps/desktop/src/ui/components.css", "docs/design/styleguide.html"], true, false],
  ["core", ["crates/mise-core/src/lib.rs"], false, true],
  ["shell", ["apps/desktop/src-tauri/src/lib.rs"], false, true],
  ["mixed", ["apps/desktop/src/App.tsx", "crates/mise-core/src/install.rs"], true, true],
  ["workflow", [".github/workflows/ci.yml"], true, true],
  ["lockfile", ["pnpm-lock.yaml"], true, true],
  ["Tauri config", ["apps/desktop/src-tauri/tauri.conf.json"], true, true],
  ["unknown", ["tools/new.mjs"], true, true],
  ["empty", [], true, true],
]) {
  test(name, () => assert.deepEqual(classify(files), { web, rust }));
}
