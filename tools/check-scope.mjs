import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const full = { web: true, rust: true };

export function classify(paths) {
  if (!paths.length) return full;
  let web = false;
  let rust = false;
  for (const path of paths) {
    if (/^(docs\/|[^/]+\.md$|\.github\/(PULL_REQUEST_TEMPLATE\.md$|ISSUE_TEMPLATE\/))/.test(path)) continue;
    if (/^apps\/desktop\/(src\/|public\/|index\.html$|preview\.html$)/.test(path)) web = true;
    else if (/^(crates\/mise-core|apps\/desktop\/src-tauri)\/src\/.+\.rs$/.test(path)) rust = true;
    else return full;
  }
  return { web, rust };
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function diff(base, ...end) {
  // Treat renames as delete + add so a move cannot hide the old path.
  return git("diff", "--no-renames", "--name-only", "-z", base, ...end, "--").split("\0").filter(Boolean);
}

export function plan(ci = false) {
  try {
    if (ci) {
      // checkout uses the PR merge commit. Its first parent is the tested base.
      if (process.env.GITHUB_EVENT_NAME === "pull_request") return classify(diff("HEAD^1", "HEAD"));
      if (process.env.GITHUB_EVENT_NAME === "push" && process.env.BEFORE === git("rev-parse", "HEAD^1").trim()) {
        const result = classify(diff("HEAD^1", "HEAD"));
        if (!result.web && !result.rust) return result;
      }
      return full;
    }
    const base = git("merge-base", "origin/main", "HEAD").trim();
    return classify([
      ...diff(base),
      ...git("ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean),
    ]);
  } catch (error) {
    console.warn("无法确定变更范围，执行全量检查。", error.message);
    return full;
  }
}

export function describe({ web, rust }) {
  return ["docs / prototype", ...(web ? ["web build"] : []),
    ...(rust ? ["rust core", "desktop shell (windows, ubuntu, macOS)"] : [])].join(" + ");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ci = process.argv.includes("--ci");
  const scope = plan(ci);
  console.log(describe(scope));
  if (ci) {
    appendFileSync(process.env.GITHUB_OUTPUT, `web=${scope.web}\nrust=${scope.rust}\n`);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### CI\n${describe(scope)}\n`);
  }
}
