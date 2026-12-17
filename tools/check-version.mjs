// 版本号单一来源：apps/desktop/src-tauri/tauri.conf.json 的顶层 "version"。
// 安装包文件名取自它（见 docs/RELEASING.md「版本号与文件名」）。
//
// 校验/写入其余 8 组位置：
//   1. package.json 顶层 version
//   2. apps/desktop/package.json 顶层 version
//   3. apps/desktop/src-tauri/Cargo.toml [package] version
//   4. crates/mise-core/Cargo.toml [package] version
//   5. apps/desktop/src/appTypes.ts 的 APP_VERSION
//   6. crates/mise-core/src/mise_install.rs 的 USER_AGENT（mise-ui/<version>）
//   7. crates/mise-core/src/network.rs 的 .user_agent("mise-ui/<version> ...")
//   8. Cargo.lock 中 mise-core 与 mise-ui 两个 [[package]] 块的 version
//
// 用法：
//   node tools/check-version.mjs            校验（同 --check）
//   node tools/check-version.mjs --sync     读源头 version，写齐其余 8 组
//   node tools/check-version.mjs --sync <version>  先改源头，再写齐其余 8 组
//   node tools/check-version.mjs --help     打印用法

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

const sourceFile = "apps/desktop/src-tauri/tauri.conf.json";
const semverPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const totalLocations = 9;

function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

function write(rel, text) {
  writeFileSync(join(root, rel), text, "utf8");
}

function stripBom(text) {
  return text.replace(/^\uFEFF/, "");
}

function locateCapture(text, pattern) {
  const match = pattern.exec(text);
  if (!match || match[1] === undefined || !match.indices?.[1]) return null;
  const [start, end] = match.indices[1];
  return { value: match[1], start, end };
}

function locateJsonTopLevelVersion(text) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;

  const skipWhitespace = () => {
    while (i < n && /\s/.test(text[i])) i += 1;
  };

  const readString = () => {
    const open = i;
    i += 1;
    const start = i;
    while (i < n) {
      if (text[i] === "\\") {
        i += 2;
        continue;
      }
      if (text[i] === '"') {
        const end = i;
        const value = JSON.parse(text.slice(open, i + 1));
        i += 1;
        return { value, start, end };
      }
      i += 1;
    }
    throw new Error("unterminated string");
  };

  const skipValue = () => {
    skipWhitespace();
    const ch = text[i];
    if (ch === '"') {
      readString();
      return;
    }
    if (ch === "{" || ch === "[") {
      let depth = 0;
      while (i < n) {
        const c = text[i];
        if (c === '"') {
          readString();
          continue;
        }
        if (c === "{" || c === "[") depth += 1;
        else if (c === "}" || c === "]") {
          depth -= 1;
          i += 1;
          if (depth === 0) return;
          continue;
        }
        i += 1;
      }
      throw new Error("unterminated value");
    }
    while (i < n && !/[\s,}\]]/.test(text[i])) i += 1;
  };

  skipWhitespace();
  if (text[i] !== "{") return null;
  i += 1;
  skipWhitespace();
  if (text[i] === "}") return null;

  while (i < n) {
    skipWhitespace();
    if (text[i] !== '"') return null;
    const key = readString();
    skipWhitespace();
    if (text[i] !== ":") return null;
    i += 1;
    skipWhitespace();
    if (key.value === "version" && text[i] === '"') {
      const value = readString();
      return { value: value.value, start: value.start, end: value.end };
    }
    skipValue();
    skipWhitespace();
    if (text[i] === ",") {
      i += 1;
      continue;
    }
    if (text[i] === "}") return null;
    return null;
  }
  return null;
}

function locateCargoTomlPackageVersion(text) {
  let section = null;
  let offset = 0;
  const lines = text.split("\n");
  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const header = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/.exec(line);
    if (header) {
      section = header[1].trim();
    } else if (section === "package") {
      const match = /^(\s*version\s*=\s*")([^"]*)(")/d.exec(line);
      if (match) {
        const [start, end] = match.indices[2];
        return { value: match[2], start: offset + start, end: offset + end };
      }
    }
    offset += rawLine.length + 1;
  }
  return null;
}

function locateCargoLockVersion(text, packageName) {
  const starts = [];
  const headerPattern = /^\[\[package\]\][ \t]*\r?$/gm;
  let match;
  while ((match = headerPattern.exec(text))) starts.push(match.index);

  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const end = index + 1 < starts.length ? starts[index + 1] : text.length;
    const block = text.slice(start, end);
    const name = /^name = "([^"]*)"[ \t]*\r?$/m.exec(block);
    if (!name || name[1] !== packageName) continue;
    const version = /^(version = ")([^"]*)(")[ \t]*\r?$/dm.exec(block);
    if (!version) return null;
    const [valueStart, valueEnd] = version.indices[2];
    return { value: version[2], start: start + valueStart, end: start + valueEnd };
  }
  return null;
}

function jsonTarget(label, file) {
  return {
    label,
    file,
    locate(text) {
      let parsed;
      try {
        parsed = JSON.parse(stripBom(text));
      } catch (error) {
        throw new Error(`invalid JSON (${error.message})`);
      }
      if (typeof parsed?.version !== "string" || parsed.version.length === 0) return null;
      const spot = locateJsonTopLevelVersion(text);
      if (!spot) return null;
      return { value: parsed.version, start: spot.start, end: spot.end };
    }
  };
}

const targets = [
  jsonTarget("package.json", "package.json"),
  jsonTarget("apps/desktop/package.json", "apps/desktop/package.json"),
  {
    label: "apps/desktop/src-tauri/Cargo.toml",
    file: "apps/desktop/src-tauri/Cargo.toml",
    locate: locateCargoTomlPackageVersion
  },
  {
    label: "crates/mise-core/Cargo.toml",
    file: "crates/mise-core/Cargo.toml",
    locate: locateCargoTomlPackageVersion
  },
  {
    label: "apps/desktop/src/appTypes.ts",
    file: "apps/desktop/src/appTypes.ts",
    locate: (text) => locateCapture(text, /\bAPP_VERSION\s*=\s*"([^"]*)"/d)
  },
  {
    label: "crates/mise-core/src/mise_install.rs",
    file: "crates/mise-core/src/mise_install.rs",
    locate: (text) => locateCapture(text, /const\s+USER_AGENT\b[^\n]*?"mise-ui\/([^"\s]+)/d)
  },
  {
    label: "crates/mise-core/src/network.rs",
    file: "crates/mise-core/src/network.rs",
    locate: (text) => locateCapture(text, /\.user_agent\([ \t]*"mise-ui\/([^"\s]+)/d)
  },
  {
    label: "Cargo.lock (mise-core)",
    file: "Cargo.lock",
    locate: (text) => locateCargoLockVersion(text, "mise-core")
  },
  {
    label: "Cargo.lock (mise-ui)",
    file: "Cargo.lock",
    locate: (text) => locateCargoLockVersion(text, "mise-ui")
  }
];

function readSourceVersion(text) {
  let parsed;
  try {
    parsed = JSON.parse(stripBom(text));
  } catch (error) {
    throw new Error(`invalid JSON (${error.message})`);
  }
  if (typeof parsed?.version !== "string" || parsed.version.length === 0) {
    throw new Error('missing top-level "version"');
  }
  if (!semverPattern.test(parsed.version)) {
    throw new Error(`invalid version "${parsed.version}" (expected X.Y.Z or X.Y.Z-prerelease)`);
  }
  return parsed.version;
}

function reportFailure(heading, errors) {
  console.error(heading);
  for (const error of errors) console.error(`- ${error}`);
}

function check() {
  const errors = [];
  let expected;
  try {
    expected = readSourceVersion(read(sourceFile));
  } catch (error) {
    errors.push(`${sourceFile}: ${error.message}`);
  }

  if (expected) {
    for (const target of targets) {
      let text;
      try {
        text = read(target.file);
      } catch (error) {
        errors.push(`${target.label}: cannot read file (${error.message})`);
        continue;
      }
      let spot;
      try {
        spot = target.locate(text);
      } catch (error) {
        errors.push(`${target.label}: ${error.message}`);
        continue;
      }
      if (!spot) {
        errors.push(`${target.label}: version pattern not found`);
        continue;
      }
      if (spot.value !== expected) {
        errors.push(`${target.label}: expected ${expected}, actual ${spot.value}`);
      }
    }
  }

  if (errors.length) {
    reportFailure("version check failed:", errors);
    process.exit(1);
  }
  console.log(`version check ok (${expected}, ${totalLocations} locations)`);
}

function sync(requestedVersion) {
  const errors = [];
  const edits = [];
  let version = requestedVersion;

  let sourceText;
  try {
    sourceText = read(sourceFile);
  } catch (error) {
    errors.push(`${sourceFile}: cannot read file (${error.message})`);
  }

  if (sourceText !== undefined) {
    if (version === undefined) {
      try {
        version = readSourceVersion(sourceText);
      } catch (error) {
        errors.push(`${sourceFile}: ${error.message}`);
      }
    } else {
      let spot = null;
      let parsed = false;
      try {
        JSON.parse(stripBom(sourceText));
        parsed = true;
        spot = locateJsonTopLevelVersion(sourceText);
      } catch (error) {
        errors.push(`${sourceFile}: invalid JSON (${error.message})`);
      }
      if (parsed && !spot) {
        errors.push(`${sourceFile}: top-level "version" not found`);
      } else if (spot && spot.value !== version) {
        edits.push({ file: sourceFile, start: spot.start, end: spot.end, value: version });
      }
    }
  }

  if (errors.length) {
    reportFailure("version sync failed:", errors);
    process.exit(1);
  }

  for (const target of targets) {
    let text;
    try {
      text = read(target.file);
    } catch (error) {
      errors.push(`${target.label}: cannot read file (${error.message})`);
      continue;
    }
    let spot;
    try {
      spot = target.locate(text);
    } catch (error) {
      errors.push(`${target.label}: ${error.message}`);
      continue;
    }
    if (!spot) {
      errors.push(`${target.label}: version pattern not found`);
      continue;
    }
    if (spot.value !== version) {
      edits.push({ file: target.file, start: spot.start, end: spot.end, value: version });
    }
  }

  if (errors.length) {
    reportFailure("version sync failed:", errors);
    process.exit(1);
  }

  const editsByFile = new Map();
  for (const edit of edits) {
    const list = editsByFile.get(edit.file) ?? [];
    list.push(edit);
    editsByFile.set(edit.file, list);
  }
  for (const [file, list] of editsByFile) {
    let text = read(file);
    list.sort((a, b) => b.start - a.start);
    for (const edit of list) {
      text = text.slice(0, edit.start) + edit.value + text.slice(edit.end);
    }
    write(file, text);
  }

  console.log(`version sync ok (${version}, ${totalLocations} locations)`);
}

function usage(print) {
  print(`Usage:
  node tools/check-version.mjs [--check]
  node tools/check-version.mjs --sync [<version>]
  node tools/check-version.mjs --help

Single source of truth: ${sourceFile} ("version").
Version format: X.Y.Z or X.Y.Z-prerelease (SemVer).`);
}

const args = process.argv.slice(2);

if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
  usage(console.log);
  process.exit(0);
}
if (args.length === 0 || (args.length === 1 && args[0] === "--check")) {
  check();
} else if (args[0] === "--sync" && args.length <= 2) {
  const requested = args[1];
  if (requested !== undefined && !semverPattern.test(requested)) {
    console.error(`invalid version: ${requested}`);
    usage(console.error);
    process.exit(2);
  }
  sync(requested);
} else {
  usage(console.error);
  process.exit(2);
}
