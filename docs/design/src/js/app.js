const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

const PAGES = {
  overview: ["工作台", "概览"],
  environments: ["工作台", "推荐组合"],
  tools: ["工作台", "工具"],
  projects: ["项目", "只读项目"],
  doctor: ["工作台", "诊断"],
  settings: ["设置", "mise"]
};

const state = { page: "overview", toolFilter: "all", toolQuery: "", presetFilter: "all", preset: null, drawerTool: null };
let opTimer = null;
let opDone = true;
let toastTimer = null;

function toast(message) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => { el.hidden = true; }, 160);
  }, 2400);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制到剪贴板");
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try { document.execCommand("copy"); toast("已复制到剪贴板"); }
    catch { toast("复制失败，请手动选择"); }
    area.remove();
  }
}

function switchPage(page) {
  if (!PAGES[page]) return;
  state.page = page;
  $$(".view").forEach((view) => { view.hidden = view.dataset.view !== page; });
  $$(".nav-item[data-page]").forEach((item) => item.classList.toggle("active", item.dataset.page === page));
  $("#crumbSection").textContent = PAGES[page][0];
  $("#crumbPage").textContent = PAGES[page][1];
  if (page === "settings") {
    const active = $(".set-nav button.on")?.dataset.set || "mise";
    $("#crumbPage").textContent = SET_LABELS[active] || PAGES[page][1];
  }
  $("#content").scrollTop = 0;
}

const SET_LABELS = { mise: "mise", shell: "Shell", network: "网络", appearance: "外观", general: "常规", about: "关于" };

function showSet(target) {
  $$(".set-nav button").forEach((button) => button.classList.toggle("on", button.dataset.set === target));
  $$("[data-set-panel]").forEach((panel) => { panel.hidden = panel.dataset.setPanel !== target; });
  if (state.page === "settings") $("#crumbPage").textContent = SET_LABELS[target] || "设置";
}

function openOverlay(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

function closeOverlay(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

function setDemo(mode) {
  $$(".demo-dock button").forEach((button) => button.classList.toggle("on", button.dataset.demo === mode));
  $("#onboarding").hidden = mode !== "onboarding";
  $("#tray").hidden = mode !== "tray";
  if (mode === "onboarding" && window.MiseUI) window.MiseUI.resetOnboarding();
}

/* ---------- theme ---------- */
function resolveTheme(mode) {
  if (mode === "system") return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  return mode === "light" ? "light" : "dark";
}

function applyTheme(mode) {
  const resolved = resolveTheme(mode);
  document.documentElement.dataset.theme = resolved;
  localStorage.setItem("mise-ui-theme", mode);
  $$("[data-theme-set]").forEach((button) => button.classList.toggle("on", button.dataset.themeSet === mode));
  const icon = $("#themeToggle use");
  if (icon) icon.setAttribute("href", resolved === "dark" ? "#i-sun" : "#i-moon");
}

/* ---------- render helpers ---------- */
function toolById(id) { return TOOLS.find((tool) => tool.id === id); }
function toolTone(id) { return toolById(id)?.tone || ""; }
function presetToolName(id) { return toolById(id)?.name || (id === "rust" ? "Rust" : id); }
function presetToolLetter(id) { return toolById(id)?.letter || id.slice(0, 2).toUpperCase(); }

function presetIcon(preset, extra = "") {
  return `<span class="preset-ico ${preset.tone || ""} ${extra}">${preset.icon}</span>`;
}

function renderOverviewPresets() {
  $("#overviewPresets").innerHTML = PRESETS.map((preset) => `
    <button class="preset-card" data-preset-open="${preset.id}" title="查看 ${esc(preset.name)}">
      <div class="preset-top">${presetIcon(preset)}<span class="preset-name">${esc(preset.name)}</span>
        <span class="pill ${preset.tag === "常用" ? "accent" : "out"}" style="margin-left:auto">${esc(preset.tag)}</span>
      </div>
      <div class="preset-desc">${esc(preset.desc)}</div>
      <div class="chips">${preset.tools.slice(0, 4).map((tool) => `<span class="chip">${esc(tool.id)} ${esc(tool.version)}</span>`).join("")}</div>
    </button>`).join("");
}

function renderEnvironments() {
  $$("#presetFilter button").forEach((button) => {
    button.classList.toggle("on", button.dataset.presetFilter === state.presetFilter);
  });
  const presets = PRESETS.filter((preset) => state.presetFilter === "all" || preset.category === state.presetFilter);
  $("#envGrid").innerHTML = presets.map((preset) => {
    const installed = preset.tools.filter((tool) => tool.state !== "missing").length;
    return `
      <article class="env-card">
        <div class="env-card-head">${presetIcon(preset)}
          <div><div class="env-card-title">${esc(preset.name)}
            <span class="pill ${preset.tag === "常用" ? "accent" : "out"}" style="margin-left:5px">${esc(preset.tag)}</span>
          </div><div class="env-card-desc">${esc(preset.desc)}</div></div>
        </div>
        <div class="chips">${preset.tools.map((tool) => `<span class="chip">${esc(tool.id)} ${esc(tool.version)}</span>`).join("")}</div>
        <div class="env-card-foot"><span>${preset.tools.length} 个可选 · ${installed} 个已装</span><button class="btn" data-preset-open="${preset.id}">挑选并加入</button></div>
      </article>`;
  }).join("");
  if (!presets.length) {
    $("#envGrid").innerHTML = `<div class="empty-mini">这个分类还没有推荐组合。</div>`;
  }
}

function toolStatus(tool) { return STATUS_META[tool.status]; }

function renderTools() {
  const counts = {
    all: TOOLS.length,
    upgrade: TOOLS.filter((tool) => tool.status === "upgrade").length,
    installed: TOOLS.filter((tool) => tool.status !== "missing").length,
    missing: TOOLS.filter((tool) => tool.status === "missing").length
  };
  $$("#toolFilters button").forEach((button) => {
    const filter = button.dataset.toolFilter;
    const labels = { all: "全部", upgrade: "可升级", installed: "已安装", missing: "未安装" };
    button.textContent = `${labels[filter]} ${counts[filter]}`;
    button.classList.toggle("on", filter === state.toolFilter);
  });
  const query = state.toolQuery.trim().toLowerCase();
  const rows = TOOLS.filter((tool) => {
    if (state.toolFilter === "upgrade" && tool.status !== "upgrade") return false;
    if (state.toolFilter === "installed" && tool.status === "missing") return false;
    if (state.toolFilter === "missing" && tool.status !== "missing") return false;
    return !query || `${tool.name} ${tool.id} ${tool.kind}`.toLowerCase().includes(query);
  });
  $("#toolsBody").innerHTML = rows.map((tool) => {
    const status = toolStatus(tool);
    const latest = tool.status === "missing" ? `<span class="muted">${esc(tool.latest)}</span>` : tool.status === "upgrade" ? `<span class="amber">${esc(tool.latest)}</span>` : `<span class="muted">${esc(tool.latest)}</span>`;
    return `<tr data-tool-open="${tool.id}" tabindex="0">
      <td><div class="tool-cell"><span class="tool-ic ${toolTone(tool.id)}">${esc(tool.letter)}</span><span class="name">${esc(tool.name)}</span><span class="tiny">${esc(tool.kind.split("·")[1] || "")}</span></div></td>
      <td class="mono">${esc(tool.current)}</td>
      <td class="mono">${latest}</td>
      <td><span class="pill">${esc(tool.source)}</span></td>
      <td class="status-cell"><span class="pill ${status.tone}">${status.label}</span></td>
      <td class="add-cell"><button class="icon-btn sm basket-add-btn" data-basket-add="${tool.id}" title="加入安装清单" aria-label="将 ${esc(tool.name)} 加入安装清单"><svg class="ic"><use href="#i-plus"/></svg></button></td>
    </tr>`;
  }).join("");
  if (!rows.length) {
    $("#toolsBody").innerHTML = `<tr><td colspan="6"><div class="empty-mini">没有匹配的工具。</div></td></tr>`;
  }
}

/* ---------- tool drawer ---------- */
function openTool(id) {
  const tool = toolById(id);
  if (!tool) return;
  state.drawerTool = id;
  $("#drawerIcon").textContent = tool.letter;
  $("#drawerIcon").className = `tool-ic ${tool.tone || ""}`;
  $("#toolTitle").textContent = tool.name;
  $("#drawerSub").textContent = `${tool.kind} · ${tool.id}`;
  const status = toolStatus(tool);
  const versions = tool.versions.length ? tool.versions.map((version) => `
    <div class="version-item"><span class="ver">${esc(version.version)}</span>
      <span class="pill ${version.state === "active" ? "green" : "out"}">${version.state === "active" ? "使用中" : "已安装"}</span>
      <button class="icon-btn sm" data-toast="切换到 ${esc(version.version)}（原型）" aria-label="切换版本"><svg class="ic"><use href="#i-play"/></svg></button>
    </div>`).join("") : `<div class="callout">尚未安装。加入安装清单并统一安装后，这里会列出所有本地版本。</div>`;
  $("#toolDrawerBody").innerHTML = `
    <div class="detail-block">
      <div class="detail-title">状态</div>
      <div class="detail-row"><span class="detail-label">当前版本</span><span class="detail-value mono">${esc(tool.current)}</span></div>
      <div class="detail-row"><span class="detail-label">最新版本</span><span class="detail-value mono">${esc(tool.latest)}</span></div>
      <div class="detail-row"><span class="detail-label">状态</span><span class="detail-value"><span class="pill ${status.tone}">${status.label}</span></span></div>
      <div class="detail-row"><span class="detail-label">请求</span><span class="detail-value mono">${esc(tool.requested)}</span></div>
    </div>
    <div class="detail-block"><div class="detail-title">已安装版本</div><div class="version-list">${versions}</div></div>
    <div class="detail-block">
      <div class="detail-title">配置来源</div>
      <div class="detail-row"><span class="detail-label">来源</span><span class="detail-value">${esc(tool.source)}</span></div>
      <div class="detail-row"><span class="detail-label">路径</span><span class="detail-value mono">${esc(tool.sourcePath)}</span></div>
      <div class="detail-row"><span class="detail-label">可执行</span><span class="detail-value mono">${tool.bins.join(", ")}</span></div>
    </div>
    <div class="callout">${esc(tool.note)}</div>`;
  openOverlay("toolOverlay");
  window.MiseUI?.syncToolDrawerButton?.(id);
}

/* ---------- preset dialog ---------- */
function versionChoices(tool, requested) {
  return [...new Set([tool.latest, requested, ...(tool.versions || []).map((version) => version.version)].filter(Boolean))];
}

function editionChoices(tool, selected) {
  if (!tool.editions?.length) return "";
  return `<select class="mini-select" data-preset-edition="${tool.id}" aria-label="${esc(tool.editionLabel || "类型")}">
    ${tool.editions.map((edition) => `<option value="${esc(edition.id)}" ${edition.id === (selected || tool.defaultEdition) ? "selected" : ""}>${esc(edition.label)}</option>`).join("")}
  </select>`;
}

function openPreset(id) {
  const preset = PRESETS.find((item) => item.id === id);
  if (!preset) return;
  state.preset = preset;
  $("#presetIcon").textContent = preset.icon;
  $("#presetIcon").className = `preset-ico ${preset.tone || ""}`;
  $("#presetTitle").textContent = preset.name;
  $("#presetSub").textContent = `${preset.tools.length} 个工具 · 只选需要的，加入清单`;
  $("#presetToolList").innerHTML = `<div class="plan-box preset-tools">${preset.tools.map((tool) => {
    const meta = toolById(tool.id);
    const status = tool.state === "missing" ? "新装" : tool.state === "upgrade" ? "升级" : "复用";
    return `<div class="plan-row preset-row">
      <input type="checkbox" checked data-preset-tool="${tool.id}" aria-label="选择 ${esc(presetToolName(tool.id))}">
      <span class="tool-ic ${toolTone(tool.id)}">${esc(presetToolLetter(tool.id))}</span>
      <span class="preset-tool-name">${esc(presetToolName(tool.id))}</span>
      <select class="mini-select" data-preset-version="${tool.id}" aria-label="${esc(presetToolName(tool.id))} 版本">
        ${versionChoices(meta || { latest: tool.version }, tool.version).map((version) => `<option value="${esc(version)}" ${version === tool.version ? "selected" : ""}>${esc(version)}</option>`).join("")}
      </select>
      ${meta ? editionChoices(meta, tool.edition) : ""}
      <span class="pill ${tool.state === "missing" || tool.state === "upgrade" ? "amber" : "out"}">${status}</span>
    </div>`;
  }).join("")}</div>`;
  $$("[data-preset-tool]").forEach((input) => input.addEventListener("change", updatePresetSummary));
  updatePresetSummary();
  openOverlay("presetOverlay");
}

function updatePresetSummary() {
  const total = $$("[data-preset-tool]").length;
  const count = $$("[data-preset-tool]:checked").length;
  $("#presetSummary").textContent = `已选 ${count}/${total} 个工具`;
  $("#presetApply").disabled = count === 0;
}

function applyPreset() {
  const preset = state.preset;
  if (!preset) return;
  const selected = $$("[data-preset-tool]:checked").map((input) => {
    const id = input.dataset.presetTool;
    const version = $$("[data-preset-version]").find((select) => select.dataset.presetVersion === id)?.value;
    const edition = $$("[data-preset-edition]").find((select) => select.dataset.presetEdition === id)?.value;
    return { id, version: version || preset.tools.find((tool) => tool.id === id)?.version || "latest", edition, source: preset.name };
  });
  if (!selected.length) return;
  addItemsToBasket(selected, preset.name);
  closeOverlay("presetOverlay");
  openBasket();
}

function runOperation(title, lines, onComplete) {
  closeOverlay("presetOverlay");
  clearTimeout(opTimer);
  opDone = false;
  const panel = $("#opPanel");
  panel.hidden = false;
  $("#queueCount").textContent = "操作队列 1";
  $("#opTitle").textContent = title;
  $("#opLog").innerHTML = "";
  $("#opStatus").className = "pill accent";
  $("#opStatus").textContent = "运行中";
  $("#opDot").className = "dot accent";
  $("#opClose").hidden = true;
  $("#opCancel").hidden = false;
  $("#opHint").textContent = "操作日志仅保存在本机";
  $("#opBar").style.width = "0%";
  $("#opPct").textContent = "0%";
  $("#opStep").textContent = "准备";
  let index = 0;
  const tick = () => {
    if (index >= lines.length) {
      opDone = true;
      $("#opStatus").className = "pill green";
      $("#opStatus").textContent = "完成";
      $("#opDot").className = "dot green";
      $("#opBar").style.width = "100%";
      $("#opPct").textContent = "100%";
      $("#opStep").textContent = "已完成";
      $("#opCancel").hidden = true;
      $("#opClose").hidden = false;
      $("#opHint").textContent = `${lines.length} 行日志 · 已保存到本机`;
      $("#queueCount").textContent = "操作队列 0";
      if (typeof onComplete === "function") onComplete();
      toast(`${title} · 完成`);
      return;
    }
    const line = lines[index];
    const tone = line.startsWith("[ok]") || line.startsWith("[done]") ? "ok" : line.startsWith("[warn]") ? "warn" : line.startsWith("$") || line.startsWith("[plan]") ? "dim" : "";
    const el = document.createElement("div");
    el.className = `op-line ${tone}`;
    el.textContent = line;
    $("#opLog").appendChild(el);
    $("#opLog").scrollTop = $("#opLog").scrollHeight;
    index += 1;
    const pct = Math.round(index / lines.length * 100);
    $("#opBar").style.width = `${pct}%`;
    $("#opPct").textContent = `${pct}%`;
    $("#opStep").textContent = line.startsWith("$") ? "执行 mise" : line.startsWith("[done]") ? "完成" : "处理中";
    opTimer = setTimeout(tick, 260);
  };
  tick();
}

function cancelOperation() {
  if (opDone) return;
  clearTimeout(opTimer);
  opDone = true;
  $("#opStatus").className = "pill";
  $("#opStatus").textContent = "已取消";
  $("#opDot").className = "dot amber";
  $("#opCancel").hidden = true;
  $("#opClose").hidden = false;
  $("#opHint").textContent = "已取消，未写入的配置会回滚";
  $("#queueCount").textContent = "操作队列 0";
  toast("操作已取消（原型）");
}

/* ---------- tray ---------- */
function setTrayTab(tab) {
  $$("#trayTabs .tray-tab").forEach((button) => button.classList.toggle("on", button.dataset.trayTab === tab));
  $$("[data-tray-pane]").forEach((row) => { row.hidden = tab !== "overview" && row.dataset.trayPane !== tab; });
}

/* ---------- init ---------- */
document.addEventListener("DOMContentLoaded", () => {
  const savedTheme = localStorage.getItem("mise-ui-theme") || "dark";
  applyTheme(savedTheme);
  const media = window.matchMedia("(prefers-color-scheme: light)");
  media.addEventListener("change", () => {
    if ((localStorage.getItem("mise-ui-theme") || "dark") === "system") applyTheme("system");
  });

  renderOverviewPresets();
  renderEnvironments();
  renderTools();
  setTrayTab("overview");

  $$(".nav-item[data-page]").forEach((item) => item.addEventListener("click", () => switchPage(item.dataset.page)));
  $$("[data-page-jump]").forEach((item) => item.addEventListener("click", () => {
    switchPage(item.dataset.pageJump);
    if (item.dataset.setTarget) showSet(item.dataset.setTarget);
  }));
  $$("[data-page]").forEach((item) => {
    if (!item.classList.contains("nav-item")) item.addEventListener("click", () => switchPage(item.dataset.page));
  });

  $("#themeToggle").addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
  const themeParam = new URLSearchParams(location.search).get("theme");
  if (themeParam === "light" || themeParam === "dark" || themeParam === "system") applyTheme(themeParam);
  $$("[data-theme-set]").forEach((button) => button.addEventListener("click", () => applyTheme(button.dataset.themeSet)));

  $("#overviewPresets").addEventListener("click", (event) => {
    const button = event.target.closest("[data-preset-open]");
    if (button) openPreset(button.dataset.presetOpen);
  });
  $("#envGrid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-preset-open]");
    if (button) openPreset(button.dataset.presetOpen);
  });
  $("#presetApply").addEventListener("click", applyPreset);
  $("#presetFilter").addEventListener("click", (event) => {
    const button = event.target.closest("[data-preset-filter]");
    if (!button) return;
    state.presetFilter = button.dataset.presetFilter;
    renderEnvironments();
  });

  $("#toolSearch").addEventListener("input", (event) => {
    state.toolQuery = event.target.value;
    renderTools();
  });
  $$("#toolFilters button").forEach((button) => button.addEventListener("click", () => {
    state.toolFilter = button.dataset.toolFilter;
    renderTools();
  }));
  $("#toolsBody").addEventListener("click", (event) => {
    const add = event.target.closest("[data-basket-add]");
    if (add) {
      event.stopPropagation();
      addToolToBasket(add.dataset.basketAdd);
      return;
    }
    const row = event.target.closest("[data-tool-open]");
    if (row) openTool(row.dataset.toolOpen);
  });
  $("#toolsBody").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const row = event.target.closest("[data-tool-open]");
      if (row) openTool(row.dataset.toolOpen);
    }
  });

  $$("#setNav button").forEach((button) => button.addEventListener("click", () => showSet(button.dataset.set)));
  $$("[data-switch]").forEach((button) => button.addEventListener("click", () => button.classList.toggle("on")));
  $$(".seg").forEach((seg) => {
    if (seg.closest("[data-theme-group]")) return;
    seg.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      $$("button", seg).forEach((item) => item.classList.toggle("on", item === button));
    });
  });
  $$(".swatches .sw").forEach((swatch) => swatch.addEventListener("click", () => {
    $$(".swatches .sw").forEach((item) => item.classList.toggle("on", item === swatch));
    toast("强调色会在正式版持久化");
  }));

  $("#trayTabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tray-tab]");
    if (button) setTrayTab(button.dataset.trayTab);
  });
  $("#trayClose").addEventListener("click", () => { $("#tray").hidden = true; });
  $("#trayOpen").addEventListener("click", () => { setDemo("main"); switchPage("overview"); });
  $("#traySettings").addEventListener("click", () => { setDemo("main"); switchPage("settings"); showSet("mise"); });
  $("#trayTools").addEventListener("click", () => { setDemo("main"); switchPage("tools"); });
  $("#trayQuit").addEventListener("click", () => toast("正式版会从托盘退出（原型）"));
  $$("[data-demo]").forEach((button) => button.addEventListener("click", () => setDemo(button.dataset.demo)));

  $("#opCollapse").addEventListener("click", () => { if (opDone) $("#opPanel").hidden = true; else toast("请先取消或等待当前操作完成"); });
  $("#opCancel").addEventListener("click", cancelOperation);
  $("#opClose").addEventListener("click", () => { $("#opPanel").hidden = true; });

  document.addEventListener("click", (event) => {
    const closer = event.target.closest("[data-close-overlay]");
    if (closer) { closeOverlay(closer.dataset.closeOverlay); return; }
    const copy = event.target.closest("[data-copy]");
    if (copy) { copyText(copy.dataset.copy); return; }
    const action = event.target.closest("[data-toast]");
    if (action) toast(action.dataset.toast);
  });
  $$(".overlay").forEach((overlay) => overlay.addEventListener("click", (event) => {
    if (event.target === overlay) overlay.hidden = true;
  }));

  $("#globalSearch").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const value = event.target.value.trim();
    switchPage("tools");
    state.toolQuery = value;
    $("#toolSearch").value = value;
    renderTools();
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      $("#globalSearch").focus();
    }
    if (event.key === "Escape") {
      const open = $$(".overlay").find((overlay) => !overlay.hidden);
      if (open) open.hidden = true;
      else if (!$("#tray").hidden) $("#tray").hidden = true;
    }
  });

  window.MiseUI = { toast, openOverlay, closeOverlay, switchPage, showSet, setDemo, runOperation, resetOnboarding: () => {} };

  function applyHash() {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (!hash) return;
    if (hash === "onboarding" || hash === "onboarding-missing" || hash === "tray") {
      setDemo(hash === "tray" ? "tray" : "onboarding");
      if (hash === "onboarding-missing") {
        setTimeout(() => {
          if ($("#onbMissing")?.hidden) $("#onbMissingToggle")?.click();
        }, 0);
      }
      return;
    }
    setDemo("main");
    $$(".overlay").forEach((overlay) => { overlay.hidden = true; });
    if (hash === "basket") {
      switchPage("tools");
      openBasket();
    } else if (hash.startsWith("preset-")) {
      switchPage("environments");
      openPreset(hash.slice(7));
    } else if (hash.startsWith("tool-")) {
      switchPage("tools");
      openTool(hash.slice(5));
    } else if (hash.startsWith("settings-")) {
      switchPage("settings");
      showSet(hash.slice(9));
    } else if (PAGES[hash]) {
      switchPage(hash);
    }
  }
  applyHash();
  window.addEventListener("hashchange", applyHash);
});
