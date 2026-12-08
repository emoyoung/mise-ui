// 桌面壳只读页面的自动化验收：通过 CDP 读取真实 WebView2 页面。
//
// 前置：以开启调试端口的配置启动应用，例如
//   pnpm tauri dev --config <本地 cdp 覆盖配置>
// 覆盖配置只需在 window 上加 "additionalBrowserArgs": "--remote-debugging-port=9223"。
// 不要把这些参数写进 tauri.conf.json，也不要提交带来安全降级的参数。
//
// 用法：
//   node tools/check-desktop.mjs [--port 9223] [--out docs/design]
//
// 检查内容：概览/工具/诊断三页的真实文案、工具表 6 列与安装路径、更新检查可完成、控制台 0 错误。
// 失败时退出码为 1。

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
function argValue(flag, fallback) {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const PORT = argValue("--port", process.env.CDP_PORT ?? "9223");
const OUT_DIR = resolve(argValue("--out", "docs/design"));
const EXPECTED_HEADERS = ["工具", "版本", "配置请求", "安装路径", "来源", "状态"];

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

async function findTarget() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === "page" && target.url.includes("127.0.0.1"));
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      // 端口尚未就绪
    }
    await sleep(750);
  }
  throw new Error(`CDP 端口 ${PORT} 上没有可用的页面目标；应用是否以调试端口启动？`);
}

async function main() {
  const target = await findTarget();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const events = [];
  let counter = 0;

  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("CDP WebSocket 连接失败")), { once: true });
  });

  socket.addEventListener("message", (message) => {
    const payload = JSON.parse(message.data);
    if (payload.id && pending.has(payload.id)) {
      pending.get(payload.id)(payload);
      pending.delete(payload.id);
    } else {
      events.push(payload);
    }
  });

  function send(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++counter;
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");

  async function evaluate(expression) {
    const reply = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (reply.result?.exceptionDetails) {
      throw new Error(`页面求值失败：${reply.result.exceptionDetails.text}`);
    }
    return reply.result?.result?.value;
  }

  async function waitFor(expression, label, timeout = 30_000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return true;
      await sleep(250);
    }
    failures.push(`等待超时：${label}`);
    return false;
  }

  async function screenshot(name) {
    const shot = await send("Page.captureScreenshot", { format: "png" });
    const path = resolve(OUT_DIR, name);
    writeFileSync(path, Buffer.from(shot.result.data, "base64"));
    return path;
  }

  const clickNav = (label) => evaluate(`
    (() => {
      const button = [...document.querySelectorAll('.nav-item')].find((item) => item.innerText.trim().startsWith(${JSON.stringify(label)}));
      if (!button) return false;
      button.click();
      return true;
    })()
  `);

  const shots = [];

  // 概览
  await waitFor("!!document.querySelector('.app')", "应用外壳");
  await clickNav("概览");
  await waitFor("document.body.innerText.includes('本机 mise')", "概览页");
  await waitFor("!!document.body.innerText.match(/独立安装|WinGet|Scoop|Homebrew|不确定/)", "安装方式");

  const overview = await evaluate("document.querySelector('.content').innerText");
  check(/2026\.|mise/.test(overview), "概览未显示 mise 版本");
  check(/个工具/.test(overview), "概览未显示工具数量");
  check(overview.length > 0, "概览内容为空");

  const warningHeads = await evaluate(`
    [...document.querySelectorAll('.notes li')].map((item) => item.innerText.length)
  `);
  check(
    (warningHeads ?? []).every((length) => length <= 400),
    "概览的告警摘要过长，应只显示标题行"
  );
  shots.push(await screenshot("app-overview.png"));

  // 工具页
  check(await clickNav("工具"), "未找到「工具」导航项");
  await waitFor("!!document.querySelector('table')", "工具表");
  const headers = await evaluate("[...document.querySelectorAll('th')].map((th) => th.innerText.trim())");
  check(
    JSON.stringify(headers) === JSON.stringify(EXPECTED_HEADERS),
    `工具表列不符：${JSON.stringify(headers)}`
  );

  const rows = await evaluate(`
    [...document.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.innerText.trim()))
  `);
  check((rows ?? []).length > 0, "工具表没有数据行");
  const missingPath = (rows ?? []).filter((cells) => !cells[3] || cells[3] === "—");
  check(missingPath.length === 0, `有 ${missingPath.length} 行缺少安装路径：${JSON.stringify(missingPath.slice(0, 2))}`);
  // 未激活的版本可能只是安装过、未被任何配置文件请求，mise 不会给 source；
  // 因此只要求「激活」的行必须能追溯到来源。
  const missingSource = (rows ?? []).filter((cells) => (!cells[4] || cells[4] === "—") && cells[5] === "激活");
  check(missingSource.length === 0, `有 ${missingSource.length} 个激活版本缺少来源`);
  shots.push(await screenshot("app-tools.png"));

  // 诊断页
  check(await clickNav("诊断"), "未找到「诊断」导航项");
  await waitFor("document.body.innerText.includes('诊断与环境')", "诊断页");
  const diagnostics = await evaluate("document.querySelector('.content').innerText");
  check(/独立安装|WinGet|Scoop|Homebrew|不确定/.test(diagnostics), "诊断页未显示安装方式");
  check(/shims 在 PATH|未报告/.test(diagnostics), "诊断页未显示 shims 状态");
  shots.push(await screenshot("app-diagnostics.png"));

  // 更新检查（用户显式触发）
  const triggered = await evaluate(`
    (() => {
      const button = [...document.querySelectorAll('button')].find((item) => item.innerText.trim() === '检查更新');
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  check(triggered, "未找到「检查更新」按钮");
  if (triggered) {
    await waitFor(
      "!document.body.innerText.includes('检查中…') && !document.body.innerText.includes('尚未检查')",
      "更新检查完成",
      120_000
    );
    const outdatedCard = await evaluate(`
      (() => {
        const card = [...document.querySelectorAll('.card')].find((item) => item.innerText.includes('MISE OUTDATED'));
        return card ? card.innerText : '';
      })()
    `);
    check(!/命令失败|could not parse/.test(outdatedCard), "更新检查报错");
    shots.push(await screenshot("app-update-check.png"));
  }

  const consoleErrors = events
    .filter((event) => event.method === "Log.entryAdded" && event.params.entry.level === "error")
    .map((event) => event.params.entry.text);
  const exceptions = events
    .filter((event) => event.method === "Runtime.exceptionThrown")
    .map((event) => event.params.exceptionDetails.text);
  check(consoleErrors.length === 0, `控制台错误：${consoleErrors.join(" | ")}`);
  check(exceptions.length === 0, `未捕获异常：${exceptions.join(" | ")}`);

  socket.close();

  console.log(`overview: ${overview.split("\n")[0]}`);
  console.log(`tools: ${(rows ?? []).length} 行，列 ${headers.join("/")}`);
  console.log(`screenshots: ${shots.length}`);
  if (failures.length > 0) {
    console.error("desktop check failed:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log("desktop check ok");
}

main().catch((error) => {
  console.error(`desktop check failed: ${error.message}`);
  process.exit(1);
});
