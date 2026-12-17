import { execFileSync } from "node:child_process";
import { plan } from "./check-scope.mjs";

const scope = process.argv.includes("--all") ? { web: true, rust: true } : plan();
const scripts = [
  ...(scope.rust ? ["check:fmt"] : []),
  "check:rules",
  ...(scope.web || scope.rust ? ["build"] : []),
  ...(scope.web ? ["test:ui"] : []),
  ...(scope.rust ? ["test:core", "check:shell"] : []),
];
console.log("本地检查", scripts.join(" → "));
const pnpm = process.env.npm_execpath;
for (const script of scripts) {
  const args = ["run", script];
  try {
    if (!/\.[cm]?js$/i.test(pnpm)) execFileSync(pnpm, args, { stdio: "inherit" });
    else execFileSync(process.execPath, [pnpm, ...args], { stdio: "inherit" });
  } catch (error) {
    if (!error.status) console.error(error.message);
    process.exit(error.status || 1);
  }
}
