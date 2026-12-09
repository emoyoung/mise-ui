// 桌面壳页面的自动化验收：通过 CDP 读取真实 WebView2 页面。
//
// 前置：以开启调试端口的配置启动应用，例如
//   pnpm tauri dev --config <本地 cdp 覆盖配置>
// 覆盖配置只需在 window 上加 "additionalBrowserArgs": "--remote-debugging-port=9223"。
// 不要把这些参数写进 tauri.conf.json，也不要提交带来安全降级的参数。
//
// 用法：
//   node tools/check-desktop.mjs [--port 9223] [--out docs/design] [--keep-basket] [--expect-item <spec>]
//
// 检查内容：首启引导（检测步骤 + 关闭后落盘 + 重新查看入口）、概览/工具/诊断三页的真实文案、
// 工具表 7 列与安装路径、更新检查可完成、安装清单（加入 / 范围切换 / 刷新后仍在 / 移除）、
// 预检分类（复用 / 新装 / 升级 / 需确认），以及控制台 0 错误。失败时退出码为 1。
//
// 清单草稿会被真实写入应用数据目录；默认在检查结束后清空，
// `--keep-basket` 保留草稿（用于重启应用后配合 `--expect-item` 验证恢复）。
// `--expect-item node@24.21.0` 断言重启后草稿里仍有该项且范围为「仅安装」。

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
function argValue(flag, fallback) {
  const index = args.indexOf(flag);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const PORT = argValue("--port", process.env.CDP_PORT ?? "9223");
const OUT_DIR = resolve(argValue("--out", "docs/design"));
const KEEP_BASKET = args.includes("--keep-basket");
const EXPECT_ITEM = argValue("--expect-item", null);
// 「配置请求」列头带 `?` 提示（M7-08），innerText 因此是「配置请求 ?」。
const EXPECTED_HEADERS = ["工具", "版本", "配置请求 ?", "安装路径", "来源", "状态", "清单"];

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
      // dev（devUrl）页面在 127.0.0.1；打包后的 frontendDist 走 Tauri 自定义协议，
      // 生产资源上的 CSP 只能在这一种形态下验证（dev 不注入 CSP），所以两种都接受。
      const page = targets.find(
        (target) => target.type === "page" && /127\.0\.0\.1|tauri\.localhost|tauri:\/\//.test(target.url)
      );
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

  const openBasket = () => evaluate(`
    (() => {
      const button = document.querySelector('.topbar [data-basket-open]');
      if (!button) return false;
      button.click();
      return true;
    })()
  `);

  const closeBasket = () => evaluate(`
    (() => {
      const button = document.querySelector('.drawer [aria-label="关闭安装清单"]');
      if (!button) return false;
      button.click();
      return true;
    })()
  `);

  const drawerItems = () => evaluate(`
    [...document.querySelectorAll('[data-basket-item]')].map((node) => ({
      spec: node.getAttribute('data-basket-spec'),
      scope: node.querySelector('[data-basket-scope].on')?.getAttribute('data-basket-scope') ?? null,
      note: node.querySelector('.basket-note')?.innerText ?? '',
      preflight: node.querySelector('[data-basket-preflight]')?.getAttribute('data-basket-preflight') ?? null,
      preflightNote: node.querySelector('.basket-preflight-note')?.innerText ?? '',
      command: node.querySelector('.basket-command')?.innerText ?? ''
    }))
  `);

  const preflightSummaryText = () =>
    evaluate("document.querySelector('[data-preflight-summary]')?.innerText.trim() ?? ''");

  const basketLabel = () => evaluate(`
    document.querySelector('.topbar [data-basket-open]')?.innerText.trim() ?? ''
  `);

  async function clearBasketItems() {
    for (let round = 0; round < 20; round += 1) {
      const removed = await evaluate(`
        (() => {
          const button = document.querySelector('[data-basket-remove]');
          if (!button) return false;
          button.click();
          return true;
        })()
      `);
      if (!removed) break;
      await sleep(200);
    }
    await waitFor("!!document.querySelector('.basket-empty')", "清单清空", 15_000);
  }

  const shots = [];

  // 首启引导（M2-06）：首次运行应停在「检测」；关闭后必须落盘 onboardingDone。
  // 已看过引导的运行不会再出现，这种情况不算失败。
  await waitFor("!!document.querySelector('.app')", "应用外壳");
  await waitFor(
    "!!document.querySelector('.app[data-onboarding-state]:not([data-onboarding-state=\"loading\"])')",
    "首启判定完成",
    20_000
  );
  const onboarding = await evaluate("!!document.querySelector('[data-onboarding]')");
  if (onboarding) {
    check(
      (await evaluate("document.querySelector('[data-onb-step].on')?.getAttribute('data-onb-step')")) === "detect",
      "首启引导应停在「检测」步骤"
    );
    shots.push(await screenshot("app-onboarding.png"));
    check(
      await evaluate(`
        (() => {
          const button = document.querySelector('[data-onb-skip], [data-onb-later], [data-onb-finish], [data-onb-close]');
          if (!button) return false;
          button.click();
          return true;
        })()
      `),
      "首启引导没有可用的跳过/关闭按钮"
    );
    await waitFor("!document.querySelector('[data-onboarding]')", "首启引导关闭", 10_000);
    // 落盘是 fire-and-forget（不阻塞关闭），只读一次容易读到「还没写完」。
    // 断言放宽的是时机，不是语义：仍然要求最终必须为 true。
    let persisted = false;
    for (let attempt = 0; attempt < 20 && !persisted; attempt += 1) {
      persisted = await evaluate(`
        window.__TAURI_INTERNALS__.invoke('load_ui_state').then((draft) => draft.state.onboardingDone === true)
      `);
      if (!persisted) await sleep(250);
    }
    check(persisted, "关闭引导后没有记录 onboardingDone");
    check(
      await evaluate("!!document.querySelector('[data-onboarding-open]')"),
      "缺少「重新查看引导」入口，误关后无法再次进入"
    );
  }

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

  // 固定列宽 + 长版本号/长路径的回归检查：单元格不允许横向溢出（文字会压到相邻列）。
  const overflowing = await evaluate(`
    [...document.querySelectorAll('td')]
      .filter((td) => td.scrollWidth > td.clientWidth + 1)
      .map((td) => td.innerText.trim().slice(0, 60))
  `);
  check(
    (overflowing ?? []).length === 0,
    `有 ${(overflowing ?? []).length} 个单元格横向溢出：${JSON.stringify((overflowing ?? []).slice(0, 3))}`
  );

  // 工具详情：已安装版本 + 按需加载的可安装版本 + 发行版下拉（M2-02 / ADR-0016）
  const detailTool = await evaluate(`
    (() => {
      const rows = [...document.querySelectorAll('tbody tr')];
      const name = (tr) => tr.querySelector('[data-tool-open]')?.getAttribute('data-tool-open') ?? '';
      const target = rows.find((tr) => /^(java|python)$/.test(name(tr))) ?? rows[0];
      const button = target?.querySelector('[data-tool-open]');
      if (!button) return null;
      const tool = name(target);
      button.click();
      return tool;
    })()
  `);
  check(Boolean(detailTool), "工具表没有可打开详情的工具名按钮");

  if (detailTool) {
    await waitFor("!!document.querySelector('.drawer [data-load-remote]')", "工具详情抽屉", 15_000);
    // 「按需」必须是真的按需：加载前不能已经有远端结果。
    check(
      !(await evaluate("!!document.querySelector('[data-edition-summary]')")),
      "工具详情在点击加载前就出现了版本摘要"
    );

    check(
      await evaluate("(() => { const b = document.querySelector('[data-load-remote]'); if (!b) return false; b.click(); return true; })()"),
      "未找到「加载可安装版本」按钮"
    );

    // 远端请求走网络，java 可达上千条，给足等待时间。
    await waitFor("!!document.querySelector('[data-edition-summary]')", "发行版摘要", 90_000);
    const editionSummaryText = await evaluate(
      "document.querySelector('[data-edition-summary]')?.innerText.trim() ?? ''"
    );
    check(/个发行版/.test(editionSummaryText), `发行版摘要文案不符：${editionSummaryText}`);

    const selectInfo = await evaluate(`
      (() => {
        const select = document.querySelector('[data-edition-select]');
        if (!select) return null;
        return { count: select.options.length, first: select.options[0].textContent.trim() };
      })()
    `);

    if (selectInfo) {
      check(selectInfo.count >= 3, `多发行版工具的下拉项过少：${JSON.stringify(selectInfo)}`);
      check(/请选择发行版/.test(selectInfo.first), `下拉首项应为占位提示，实际 ${selectInfo.first}`);
      // 未选发行版时不允许加入：版本列表不出现，且给出原因。
      check(
        !(await evaluate("!!document.querySelector('[data-remote-list]')")),
        "未选择发行版时就显示了版本列表"
      );
      check(
        await evaluate("!!document.querySelector('.drawer .warning')"),
        "未选择发行版时没有说明原因"
      );

      const picked = await evaluate(`
        (() => {
          const select = document.querySelector('[data-edition-select]');
          if (!select) return null;
          const option = [...select.options].find((entry) => entry.value !== '');
          if (!option) return null;
          const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setValue.call(select, option.value);
          select.dispatchEvent(new Event('change', { bubbles: true }));
          return option.textContent.trim();
        })()
      `);
      check(Boolean(picked), "无法选择发行版");
      await waitFor("!!document.querySelector('[data-remote-list]')", "选定发行版后的版本列表", 15_000);
    } else {
      // 单发行版工具：不出现下拉框，但必须能看到版本列表。
      check(
        /只有 1 个发行版/.test(editionSummaryText),
        `单发行版摘要文案不符：${editionSummaryText}`
      );
      await waitFor("!!document.querySelector('[data-remote-list]')", "单发行版的版本列表", 15_000);
    }

    const remoteRows = await evaluate(
      "document.querySelectorAll('[data-remote-list] .version-row').length"
    );
    check((remoteRows ?? 0) > 0, "可安装版本列表为空");
    shots.push(await screenshot("app-tool-detail.png"));

    // 从详情里加入清单，验证发行版随选择一起写入（判重键含 edition）。
    const detailSpec = await evaluate(`
      (() => {
        const selector = ['[data-remote-list] [data-basket-add]:not([disabled])', '[data-basket-add]:not([disabled])'];
        for (const part of selector) {
          const button = document.querySelector(part);
          if (!button) continue;
          const spec = button.getAttribute('data-basket-add');
          button.click();
          return spec;
        }
        return null;
      })()
    `);
    check(Boolean(detailSpec), "工具详情里没有可用的「加入清单」按钮");
    if (detailSpec) {
      await waitFor(
        "document.querySelector('.topbar [data-basket-open]')?.innerText.includes('· 1')",
        "详情加入后顶栏计数变为 1",
        15_000
      );
      await waitFor(
        "!!document.querySelector('.drawer [data-basket-add] ~ *') || !!document.querySelector('.drawer .muted')",
        "详情内的加入状态更新",
        15_000
      );
      const shownEdition = await evaluate("document.querySelector('[data-edition-select]')?.value ?? null");
      check(
        shownEdition === null || shownEdition !== "",
        `详情加入后发行版选择被重置：${shownEdition}`
      );
    }

    check(
      await evaluate("(() => { const b = document.querySelector('.drawer .icon-btn'); if (!b) return false; b.click(); return true; })()"),
      "无法关闭工具详情抽屉"
    );
    await waitFor("!document.querySelector('[data-load-remote]')", "工具详情关闭", 15_000);

    // 预检（M2-03）：远端版本没有下载到本机，绝不能判成「复用」。
    if (detailSpec) {
      check(await openBasket(), "未找到顶栏「安装清单」按钮");
      await waitFor("!!document.querySelector('[data-basket-preflight]')", "清单项预检结果", 15_000);
      const preflighted = (await drawerItems()) ?? [];
      const entry = preflighted.find((item) => item.spec?.startsWith(detailSpec));
      check(Boolean(entry), `清单里找不到刚加入的 ${detailSpec}：${JSON.stringify(preflighted)}`);
      check(Boolean(entry?.preflight), "清单项没有预检徽标");
      check(
        entry?.preflight !== "reuse",
        `未安装的 ${detailSpec} 被判为复用（预检必须区分下载与复用）`
      );
      check(
        /mise (use --global|install) /.test(entry?.command ?? ""),
        `预检命令预览不符：${entry?.command}`
      );
      check(await closeBasket(), "无法关闭清单抽屉");
      console.log(`preflight(remote): ${entry?.preflight} | ${entry?.command} | ${entry?.spec}`);
    }
  }

  // 失败路径：命令必须把 mise 的原因原样回传，界面才有「重试」可点，而不是静默空列表。
  const remoteFailure = await evaluate(`
    (async () => {
      try {
        await window.__TAURI_INTERNALS__.invoke('list_remote_versions', { tool: 'mise-ui-no-such-tool' });
        return 'resolved-without-error';
      } catch (error) {
        return String(error);
      }
    })()
  `);
  check(
    remoteFailure !== "resolved-without-error",
    "查询不存在的工具时命令没有报错（失败会被静默吞掉）"
  );
  check(
    /not found|ERROR/i.test(remoteFailure ?? ""),
    `查询失败未回传 mise 的原因：${remoteFailure}`
  );

  // 安装清单
  if (EXPECT_ITEM) {
    // 重启后的恢复验证：只读断言，不改动草稿。
    check(await openBasket(), "未找到顶栏「安装清单」按钮");
    await waitFor("!!document.querySelector('[data-basket-item]')", "重启后的清单项", 15_000);
    await waitFor("!!document.querySelector('[data-basket-preflight]')", "重启后的预检结果", 15_000);
    const items = (await drawerItems()) ?? [];
    const found = items.find((entry) => entry.spec === EXPECT_ITEM);
    check(Boolean(found), `重启后清单缺少 ${EXPECT_ITEM}：${JSON.stringify(items)}`);
    if (found) {
      check(found.scope === "installOnly", `重启后范围应为 installOnly，实际 ${found.scope}`);
      check(/不修改任何配置文件/.test(found.note), "重启后范围说明未保留");
      // 预检也必须跟着恢复的草稿重新算：范围是「仅安装」，命令不能写配置。
      check(found.preflight === "reuse", `重启后预检应为复用，实际 ${found.preflight}`);
      check(
        found.command.startsWith("mise install "),
        `重启后命令预览不符：${found.command}`
      );
    }
    shots.push(await screenshot("app-basket-restart.png"));
    check(await closeBasket(), "无法关闭清单抽屉");
  } else {
    // 基线：先清掉历史草稿，保证本次断言从空清单开始。
    check(await openBasket(), "未找到顶栏「安装清单」按钮");
    await waitFor("!!document.querySelector('.drawer')", "清单抽屉", 15_000);
    const existing = (await drawerItems()) ?? [];
    if (existing.length > 0) await clearBasketItems();
    check(await closeBasket(), "无法关闭清单抽屉");

    const addSpec = await evaluate(`
      (() => {
        const button = document.querySelector('tbody [data-basket-add]:not([disabled])');
        if (!button) return null;
        const spec = button.getAttribute('data-basket-add');
        button.click();
        return spec;
      })()
    `);
    check(Boolean(addSpec), "工具页没有可用的「加入清单」按钮");

    if (addSpec) {
      await waitFor(
        "document.querySelector('.topbar [data-basket-open]')?.innerText.includes('· 1')",
        "顶栏清单计数变为 1",
        15_000
      );
      await waitFor("!!document.querySelector('tbody [data-basket-open]')", "行按钮变为「已在清单」", 15_000);

      check(await openBasket(), "未找到顶栏「安装清单」按钮");
      await waitFor("!!document.querySelector('[data-basket-item]')", "清单项", 15_000);
      // 预检是异步计算的（命令只读、离线），等结果出现再读徽标。
      await waitFor("!!document.querySelector('[data-basket-preflight]')", "清单项预检结果", 15_000);
      const added = (await drawerItems()) ?? [];
      check(added.length === 1, `清单应只有 1 项，实际 ${added.length}`);
      check(added[0]?.spec === addSpec, `清单项应为 ${addSpec}，实际 ${added[0]?.spec}`);
      check(added[0]?.scope === "global", `默认范围应为 global，实际 ${added[0]?.scope}`);
      check(/写入全局配置/.test(added[0]?.note ?? ""), "全局范围说明未展示配置影响");

      // 预检（M2-03）：工具页的版本都已安装 → 必须是「复用」，并给出可审阅的命令。
      check(
        added[0]?.preflight === "reuse",
        `已安装版本应判为复用，实际 ${added[0]?.preflight}`
      );
      check(
        /已安装该版本/.test(added[0]?.preflightNote ?? ""),
        `复用说明缺失：${added[0]?.preflightNote}`
      );
      check(
        added[0]?.command === `mise use --global ${addSpec}`,
        `全局范围的命令预览不符：${added[0]?.command}`
      );
      const summaryText = await preflightSummaryText();
      check(/共 1 项/.test(summaryText), `预检汇总未显示项数：${summaryText}`);
      check(/复用 1/.test(summaryText), `预检汇总未统计复用：${summaryText}`);
      check(/写入全局配置 1 项/.test(summaryText), `预检汇总未统计配置写入：${summaryText}`);
      console.log(`preflight(installed): ${added[0]?.preflight} | ${added[0]?.command} | ${summaryText}`);

      // 安装计划（M2-04）：只生成计划、不写入；取消后必须不留痕。
      check(
        await evaluate("(() => { const b = document.querySelector('[data-basket-install]'); if (!b) return false; b.click(); return true; })()"),
        "清单项没有「安装这一项」按钮"
      );
      await waitFor("!!document.querySelector('[data-install-panel=\"confirm\"]')", "安装计划面板", 15_000);
      const planText = await evaluate("document.querySelector('[data-install-panel]')?.innerText ?? ''");
      check(/mise (use --global|install) /.test(planText), `计划未展示命令：${planText}`);
      check(/写入全局配置/.test(planText), `全局范围未展示写入目标：${planText}`);
      check(/执行前预检/.test(planText), `计划未展示执行前预检：${planText}`);
      shots.push(await screenshot("app-install-plan.png"));

      // 计划阶段绝不能写任何东西：取消后回到原样，草稿与预检都还在。
      check(
        await evaluate(`
          (() => {
            const button = [...document.querySelectorAll('[data-install-panel] button')]
              .find((item) => (item.textContent ?? '').trim() === '取消');
            if (!button) return false;
            button.click();
            return true;
          })()
        `),
        "计划面板没有「取消」按钮"
      );
      await waitFor("!document.querySelector('[data-install-panel]')", "计划面板关闭", 15_000);
      check(
        (await drawerItems())?.length === 1,
        "取消计划后清单项不应变化"
      );

      // 批量安装（M2-05）：先出计划；取消后不执行任何一项。
      check(
        await evaluate("(() => { const b = document.querySelector('[data-batch-start]'); if (!b) return false; b.click(); return true; })()"),
        "清单抽屉没有「统一安装」按钮"
      );
      await waitFor("!!document.querySelector('[data-batch-panel=\"confirm\"]')", "批量计划面板", 20_000);
      const batchPlanText = await evaluate("document.querySelector('[data-batch-panel]')?.innerText ?? ''");
      check(/共 1 项/.test(batchPlanText), `批量计划未显示项数：${batchPlanText}`);
      check(/mise (use --global|install) /.test(batchPlanText), `批量计划未列出命令：${batchPlanText}`);
      check(/确认执行/.test(batchPlanText), `批量计划缺少确认入口：${batchPlanText}`);
      shots.push(await screenshot("app-batch-plan.png"));
      check(
        await evaluate(`
          (() => {
            const button = [...document.querySelectorAll('[data-batch-panel] button')]
              .find((item) => (item.textContent ?? '').trim() === '取消');
            if (!button) return false;
            button.click();
            return true;
          })()
        `),
        "批量计划没有「取消」按钮"
      );
      await waitFor("!document.querySelector('[data-batch-panel]')", "批量计划关闭", 15_000);
      check((await drawerItems())?.length === 1, "取消批量计划后清单项不应变化");

      const draftPath = await evaluate("document.querySelector('.basket-path')?.innerText ?? ''");
      check(/basket\.json/.test(draftPath), `未展示草稿位置：${draftPath}`);

      const batchButton = await evaluate(`
        (() => {
          const button = document.querySelector('[data-batch-start]');
          if (!button) return null;
          return { text: (button.textContent ?? '').trim(), disabled: button.disabled };
        })()
      `);
      check(Boolean(batchButton), "清单抽屉没有「统一安装」入口");
      check(/1 项/.test(batchButton?.text ?? ""), `「统一安装」未显示项数：${batchButton?.text}`);
      check(batchButton?.disabled === false, "清单里有项时「统一安装」应可点击");
      shots.push(await screenshot("app-basket.png"));

      // 切换范围：说明必须立即更新。
      await evaluate(`
        (() => {
          const button = document.querySelector('[data-basket-scope="installOnly"]');
          if (button) button.click();
          return Boolean(button);
        })()
      `);
      await waitFor(
        "document.querySelector('[data-basket-item] [data-basket-scope].on')?.getAttribute('data-basket-scope') === 'installOnly'",
        "范围切换为仅安装",
        15_000
      );
      const switched = (await drawerItems()) ?? [];
      check(/不修改任何配置文件/.test(switched[0]?.note ?? ""), "切换范围后说明未更新");
      // 范围不是装饰：换成「仅安装」后，预检给出的命令必须变成 mise install。
      await waitFor(
        "document.querySelector('.basket-command')?.innerText.startsWith('mise install ')",
        "仅安装范围的命令预览更新",
        15_000
      );
      check(
        /不写配置|仅安装/.test((await drawerItems())?.[0]?.preflightNote ?? "") ||
          (await preflightSummaryText()).includes("写入全局配置 0 项"),
        "仅安装范围下预检仍未反映「不写配置」"
      );

      // 刷新页面：草稿必须从磁盘恢复，而不是依赖内存状态。
      // 先埋一个只存在于旧文档的标记：Page.reload 是「已发起」而非「已完成」，
      // 直接等 `.app` 会匹配到还没卸载的旧文档，后续点击就落在旧 React 树上（实测会卡在导航）。 
      await evaluate("window.__misePreReload = true");
      await send("Page.reload");
      await waitFor(
        "window.__misePreReload === undefined && !!document.querySelector('.app')",
        "刷新后的应用外壳"
      );
      await clickNav("工具");
      await waitFor("!!document.querySelector('table')", "刷新后的工具表");
      check(await openBasket(), "刷新后未找到顶栏「安装清单」按钮");
      await waitFor("!!document.querySelector('[data-basket-item]')", "刷新后的清单项", 15_000);
      const reloaded = (await drawerItems()) ?? [];
      const kept = reloaded.find((entry) => entry.spec === addSpec);
      check(Boolean(kept), `刷新后清单缺少 ${addSpec}：${JSON.stringify(reloaded)}`);
      check(kept?.scope === "installOnly", `刷新后范围应为 installOnly，实际 ${kept?.scope}`);

      if (!KEEP_BASKET) {
        await clearBasketItems();
        check(await closeBasket(), "无法关闭清单抽屉");
        await waitFor(
          "document.querySelector('.topbar [data-basket-open]')?.innerText.includes('· 0')",
          "顶栏清单计数归零",
          15_000
        );
      } else {
        check(await closeBasket(), "无法关闭清单抽屉");
        console.log(`basket kept: ${addSpec} (installOnly)`);
      }
    }
  }

  // 推荐组合（M3-02）：列表、分类过滤、模板措辞。
  // 这里只读不改：点击「加入清单」会改动草稿，破坏脚本后面的 --keep-basket 语义，
  // 加入流程由 M3-04 的整组合并断言承接。
  check(await clickNav("推荐组合"), "未找到「推荐组合」导航项");
  await waitFor("!!document.querySelector('[data-presets-page=\"ready\"]')", "推荐组合页");
  const presetCount = await evaluate("document.querySelectorAll('[data-preset-card]').length");
  check(presetCount >= 4, `内置组合应有至少 4 个，实际 ${presetCount}`);

  const presetsText = await evaluate("document.querySelector('.content').innerText");
  check(/结构校验/.test(presetsText), "推荐组合页未说明校验边界");
  check(/不会自动安装|不要求装完/.test(presetsText), "推荐组合页未说明组合不等于安装");

  const clickFilter = (key) => evaluate(`
    (() => {
      const button = document.querySelector('[data-preset-filter="${key}"]');
      if (!button) return false;
      button.click();
      return true;
    })()
  `);

  check(await clickFilter("java"), "未找到 Java 分类按钮");
  await waitFor(
    "document.querySelectorAll('[data-preset-card]').length === 1",
    "按 Java 过滤后的组合列表"
  );
  const javaCard = await evaluate(
    "document.querySelector('[data-preset-card]')?.getAttribute('data-preset-card') ?? ''"
  );
  check(javaCard === "java-backend", `Java 过滤后命中的是 ${javaCard}`);

  check(await clickFilter("all"), "未找到「全部」分类按钮");
  await waitFor(
    `document.querySelectorAll('[data-preset-card]').length === ${presetCount}`,
    "切回全部后的组合列表"
  );
  shots.push(await screenshot("app-presets.png"));

  // 组合详情（M3-03）：默认全选、可逐项取消、只剩一项仍可加入。
  // 只读断言：不点「加入清单」，避免改动草稿破坏后面的 --keep-basket 语义。
  check(
    await evaluate(`
      (() => {
        const button = document.querySelector('[data-preset-open="java-backend"]');
        if (!button) return false;
        button.click();
        return true;
      })()
    `),
    "未找到 Java 组合的「详情」按钮"
  );
  await waitFor("!!document.querySelector('[data-preset-detail]')", "组合详情抽屉");
  const defaultSelection = await evaluate(
    "document.querySelector('[data-preset-detail]')?.getAttribute('data-preset-selected') ?? ''"
  );
  check(/^\d+\/\d+$/.test(defaultSelection), `详情默认选中格式异常：${defaultSelection}`);
  const [defaultPicked, defaultTotal] = defaultSelection.split("/").map(Number);
  check(defaultPicked === defaultTotal && defaultTotal >= 2, `详情默认应全选，实际 ${defaultSelection}`);

  const uncheckAllButOne = await evaluate(`
    (() => {
      const boxes = [...document.querySelectorAll('[data-preset-check] input[type="checkbox"]')]
        .filter((box) => !box.disabled);
      if (boxes.length < 2) return -1;
      for (const box of boxes.slice(1)) {
        if (box.checked) box.click();
      }
      return boxes.length;
    })()
  `);
  check(uncheckAllButOne > 1, `详情里可取消的项不足：${uncheckAllButOne}`);
  await waitFor(
    "document.querySelector('[data-preset-detail]')?.getAttribute('data-preset-selected')?.split('/')[0] === '1'",
    "取消到只剩一项"
  );
  const singleEnabled = await evaluate(
    "!document.querySelector('[data-preset-add-selected]')?.disabled"
  );
  check(singleEnabled, "只剩一项时「加入清单」应当可用（只选一项也能加入）");

  await evaluate(`
    (() => {
      const box = [...document.querySelectorAll('[data-preset-check] input[type="checkbox"]')]
        .find((item) => !item.disabled && item.checked);
      box?.click();
      return true;
    })()
  `);
  await waitFor(
    "document.querySelector('[data-preset-detail]')?.getAttribute('data-preset-selected')?.startsWith('0/')",
    "取消全部选中"
  );
  const zeroDisabled = await evaluate(
    "!!document.querySelector('[data-preset-add-selected]')?.disabled"
  );
  check(zeroDisabled, "一项都没选时「加入清单」应当禁用");
  check(
    /至少选一项/.test(await evaluate("document.querySelector('.drawer-body')?.innerText ?? ''")),
    "未选中时缺少「至少选一项」提示"
  );

  await evaluate(`
    (() => {
      document.querySelector('[data-preset-detail] [aria-label="关闭组合详情"]')?.click();
      return true;
    })()
  `);
  await waitFor("!document.querySelector('[data-preset-detail]')", "组合详情关闭");

  // 端到端：从组合详情加入 1 项 → 清单 +1 → 从清单移除 → 回到原状（M3-04）。
  // 放在这里而不是前面，是为了不改动 --keep-basket 依赖的那份草稿状态。
  const readCount = () =>
    evaluate(`
      (() => {
        const text = document.querySelector('.topbar [data-basket-open]')?.textContent ?? '';
        const matched = /(\\d+)/.exec(text);
        return matched ? Number(matched[1]) : -1;
      })()
    `);

  // 先等清单数量真正可见，再取基线；否则可能读到「安装清单」这种还没有数字的中间态。
  await waitFor(
    `/(\\d+)/.test(document.querySelector('.topbar [data-basket-open]')?.textContent ?? '')`,
    "清单数量可见"
  );
  const before = await readCount();

  await evaluate(`
    (() => {
      document.querySelector('[data-preset-open="java-backend"]')?.click();
      return true;
    })()
  `);
  await waitFor("!!document.querySelector('[data-preset-detail]')", "组合详情（加入用）");
  await evaluate(`
    (() => {
      const boxes = [...document.querySelectorAll('[data-preset-check] input[type="checkbox"]')]
        .filter((box) => !box.disabled && box.checked);
      for (const box of boxes.slice(1)) box.click();
      return true;
    })()
  `);
  await waitFor(
    "document.querySelector('[data-preset-detail]')?.getAttribute('data-preset-selected')?.startsWith('1/')",
    "只保留一项"
  );
  await evaluate(`
    (() => {
      document.querySelector('[data-preset-add-selected]')?.click();
      return true;
    })()
  `);
  await waitFor("!document.querySelector('[data-preset-detail]')", "加入后详情关闭");
  const addedText = await evaluate(
    "document.querySelector('[data-preset-added]')?.textContent ?? ''"
  );
  const afterAdd = await readCount();
  check(
    afterAdd === before + 1,
    `组合加入后清单应从 ${before} 变为 ${before + 1}，实际 ${afterAdd}；提示：${addedText}`
  );
  check(/加入 1 项/.test(addedText), `加入提示不正确：${addedText}`);
  check(/不会自动安装/.test(addedText), "加入提示必须说明不会自动安装");

  await openBasket();
  await waitFor("!!document.querySelector('[data-basket-item]')", "清单抽屉里的项");
  const removed = await evaluate(`
    (() => {
      const row = [...document.querySelectorAll('[data-basket-item]')]
        .find((item) => (item.getAttribute('data-basket-spec') ?? '').startsWith('java'));
      const button = row?.querySelector('[data-basket-remove]');
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  check(removed, "未找到刚加入的 java 项，无法验证移除");
  const afterRemove = await readCount();
  check(
    afterRemove === before,
    `移除后清单应回到 ${before}，实际 ${afterRemove}`
  );
  check(await closeBasket(), "无法关闭清单抽屉（M3-04 校验后）");

  // 诊断页
  check(await clickNav("诊断"), "未找到「诊断」导航项");
  await waitFor("document.body.innerText.includes('诊断与环境')", "诊断页");
  const diagnostics = await evaluate("document.querySelector('.content').innerText");
  check(/独立安装|WinGet|Scoop|Homebrew|不确定/.test(diagnostics), "诊断页未显示安装方式");
  check(/shims 在 PATH|未报告/.test(diagnostics), "诊断页未显示 shims 状态");
  shots.push(await screenshot("app-diagnostics.png"));

  // 安装引导（M4-02）：已装 mise 时**不得**出现安装入口（ADR-0020 的同一原则）。
  check(
    !(await evaluate("!!document.querySelector('[data-lifecycle=\"install\"]')")),
    "已装 mise 时仍出现了安装引导卡片"
  );
  check(
    !(await evaluate("document.body.innerText.includes('winget install --id jdx.mise -e')")),
    "已装 mise 时仍展示 WinGet 安装命令"
  );

  // 按方式更新（M4-03）：只生成计划，不执行；命令必须落在 ADR-0006 的分派表里。
  const updateCard = await evaluate("!!document.querySelector('[data-lifecycle=\"update\"]')");
  check(updateCard, "诊断页缺少「更新 mise 本身」卡片");
  if (updateCard) {
    const versionBeforePlan = await evaluate(
      "window.__TAURI_INTERNALS__.invoke('detect_mise').then((info) => info.version)"
    );
    check(
      await evaluate(
        "(() => { const b = document.querySelector('[data-lifecycle-plan=\"update\"]'); if (!b) return false; b.click(); return true; })()"
      ),
      "更新卡片没有「生成更新计划」按钮"
    );
    await waitFor(
      "!!document.querySelector('[data-lifecycle-panel=\"confirm\"]')",
      "更新计划面板",
      60_000
    );
    const updatePlan = await evaluate(`
      (() => {
        const panel = document.querySelector('[data-lifecycle-panel="confirm"]');
        return {
          text: panel?.innerText ?? '',
          command: document.querySelector('[data-lifecycle-command]')?.innerText.trim() ?? '',
          available: document.querySelector('[data-lifecycle-available]')?.getAttribute('data-lifecycle-available') ?? '',
          confirm: !!document.querySelector('[data-lifecycle-confirm="update"]')
        };
      })()
    `);
    check(/不改 mise 的配置文件/.test(updatePlan.text), `更新计划未说明影响范围：${updatePlan.text}`);
    check(/回滚/.test(updatePlan.text), `更新计划未说明回滚：${updatePlan.text}`);
    check(/可能的失败原因/.test(updatePlan.text), `更新计划未列出失败原因：${updatePlan.text}`);

    const allowedCommands = [
      "mise self-update",
      "winget upgrade --id jdx.mise -e",
      "scoop update mise",
      "brew upgrade mise"
    ];
    if (updatePlan.available === "true") {
      check(
        allowedCommands.includes(updatePlan.command),
        `更新命令不在分派表内：${updatePlan.command}`
      );
      check(updatePlan.confirm, "可用的更新计划缺少「确认执行」按钮");
    } else {
      // 不可用时**不给命令**，也不给执行按钮——这是「不给跑不通的命令」的界面证据。
      check(
        /不提供命令/.test(updatePlan.command),
        `不可用的更新计划仍给了命令：${updatePlan.command}`
      );
      check(!updatePlan.confirm, "不可用的更新计划不应出现执行按钮");
    }

    // 计划阶段零执行：没有结果面板，版本也没变。
    check(
      !(await evaluate("!!document.querySelector('[data-lifecycle-panel=\"done\"]')")),
      "只生成计划就出现了执行结果"
    );
    const versionAfterPlan = await evaluate(
      "window.__TAURI_INTERNALS__.invoke('detect_mise').then((info) => info.version)"
    );
    check(
      versionAfterPlan === versionBeforePlan,
      `生成计划不应改动 mise：${versionBeforePlan} → ${versionAfterPlan}`
    );
    shots.push(await screenshot("app-lifecycle-update-plan.png"));
    console.log(`lifecycle update: ${updatePlan.available} | ${updatePlan.command}`);

    check(
      await evaluate(
        "(() => { const b = document.querySelector('[data-lifecycle-dismiss]'); if (!b) return false; b.click(); return true; })()"
      ),
      "更新计划面板没有「取消」按钮"
    );
    await waitFor(
      "!document.querySelector('[data-lifecycle-panel=\"confirm\"]')",
      "更新计划面板关闭",
      15_000
    );
  }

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

  const finalBasketLabel = await basketLabel();
  socket.close();

  console.log(`overview: ${overview.split("\n")[0]}`);
  console.log(`tools: ${(rows ?? []).length} 行，列 ${headers.join("/")}`);
  console.log(`basket label: ${finalBasketLabel}`);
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
