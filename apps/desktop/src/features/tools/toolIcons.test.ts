import assert from "node:assert/strict";
import test from "node:test";
import { toolIconPath, toolMonogram } from "./toolIcons.ts";

test("toolIconPath 命中常见工具，大小写与别名都认", () => {
  for (const tool of ["node", "NODE", "bun", "python", "java", "rust", "pnpm", "7z"]) {
    const path = toolIconPath(tool);
    assert.ok(path && path.startsWith("M"), `${tool} 应该有图标`);
  }

  // 别名指向同一个图标
  assert.equal(toolIconPath("nodejs"), toolIconPath("node"));
  assert.equal(toolIconPath("temurin"), toolIconPath("java"));
  assert.equal(toolIconPath("7zip"), toolIconPath("7z"));
});

test("toolIconPath 对未收录的工具返回 null，不编造图标", () => {
  assert.equal(toolIconPath("github:can1357/oh-my-pi"), null);
  assert.equal(toolIconPath("aapt2"), null);
  assert.equal(toolIconPath(""), null);
});

test("toolMonogram 取最后一段的前两个字符", () => {
  assert.equal(toolMonogram("github:can1357/oh-my-pi"), "OH");
  assert.equal(toolMonogram("aapt2"), "AA");
  assert.equal(toolMonogram("1password-cli"), "1P");
  // 中文名取前两个字
  assert.equal(toolMonogram("中文工具"), "中文");
  assert.equal(toolMonogram("---"), "?");
});
