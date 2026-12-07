const basket = { items: [], scope: "global" };

function basketMeta(id) {
  return toolById(id) || { id, name: id, letter: id.slice(0, 2).toUpperCase(), tone: "", latest: "latest", versions: [] };
}

function basketHas(id) {
  return basket.items.some((item) => item.id === id);
}

function basketVersionOptions(item) {
  const tool = basketMeta(item.id);
  return [...new Set([item.version, tool.latest, tool.requested, ...(tool.versions || []).map((version) => version.version)].filter(Boolean))];
}

function basketEditionOptions(item) {
  const tool = basketMeta(item.id);
  return tool.editions || [];
}

function basketState(item) {
  const tool = toolById(item.id);
  if (!tool || tool.status === "missing") return { label: "新装", tone: "amber" };
  if (tool.status === "upgrade" && item.version === tool.latest) return { label: "升级", tone: "amber" };
  const versionKnown = (tool.versions || []).some((version) => version.version === item.version);
  const editionKnown = !item.edition || !tool.defaultEdition || item.edition === tool.defaultEdition;
  if (!versionKnown || !editionKnown) return { label: "新装", tone: "amber" };
  return { label: "复用", tone: "out" };
}

function defaultVersion(id) {
  const tool = toolById(id);
  return tool?.latest || "latest";
}

function defaultEdition(id) {
  const tool = toolById(id);
  return tool?.defaultEdition || "";
}

function normalizeItem(entry) {
  const tool = toolById(entry.id);
  return {
    id: entry.id,
    version: entry.version || defaultVersion(entry.id),
    edition: entry.edition ?? defaultEdition(entry.id),
    source: entry.source || "工具页",
    name: tool?.name || entry.name || entry.id
  };
}

function renderBasketRows(container, emptyText) {
  if (!container) return;
  if (!basket.items.length) {
    container.innerHTML = `<div class="basket-empty">
      <span class="basket-empty-ico"><svg class="ic"><use href="#i-box"/></svg></span>
      <b>${esc(emptyText || "安装清单还是空的")}</b>
      <p>从工具页点 +，或从推荐组合里挑几个；不会立刻安装。</p>
      <button class="btn sm" data-basket-browse>去工具页挑选</button>
    </div>`;
    return;
  }
  container.innerHTML = basket.items.map((item) => {
    const tool = basketMeta(item.id);
    const status = basketState(item);
    const editions = basketEditionOptions(item);
    return `<div class="basket-item" data-basket-item="${item.id}">
      <span class="tool-ic ${tool.tone || ""}">${esc(tool.letter)}</span>
      <div class="basket-item-main">
        <div class="basket-item-name">${esc(tool.name || item.name)} <span class="tiny muted">${esc(item.source)}</span></div>
        <div class="basket-item-controls">
          <label class="mini-label">版本
            <select class="mini-select" data-basket-version="${item.id}" aria-label="${esc(tool.name || item.name)} 版本">
              ${basketVersionOptions(item).map((version) => `<option value="${esc(version)}" ${version === item.version ? "selected" : ""}>${esc(version)}</option>`).join("")}
            </select>
          </label>
          ${editions.length ? `<label class="mini-label">${esc(tool.editionLabel || "类型")}
            <select class="mini-select" data-basket-edition="${item.id}" aria-label="${esc(tool.name || item.name)} ${esc(tool.editionLabel || "类型")}">
              ${editions.map((edition) => `<option value="${esc(edition.id)}" ${edition.id === item.edition ? "selected" : ""}>${esc(edition.label)}</option>`).join("")}
            </select>
          </label>` : ""}
        </div>
      </div>
      <span class="pill ${status.tone}">${status.label}</span>
      <button class="icon-btn sm basket-remove" data-basket-remove="${item.id}" aria-label="从清单移除 ${esc(tool.name || item.name)}"><svg class="ic"><use href="#i-x"/></svg></button>
    </div>`;
  }).join("");
}

function updateBasketIndicators() {
  const count = basket.items.length;
  const countEl = $("#basketCount");
  if (countEl) countEl.textContent = count;
  $$("[data-basket-count]").forEach((el) => { el.textContent = count; });
  $("#basketButton")?.classList.toggle("has-items", count > 0);
  if ($("#basketButton")) {
    $("#basketButton").setAttribute("aria-label", count ? `打开安装清单，${count} 个工具` : "打开安装清单");
  }
  if ($("#statusBasket")) $("#statusBasket").textContent = `安装清单 ${count}`;
  if ($("#statBasketCount")) $("#statBasketCount").textContent = count;
  if ($("#trayBasketMeta")) {
    $("#trayBasketMeta").textContent = count ? `${count} 个工具 · 版本可调` : "0 个工具 · 从工具页挑选";
  }
  if ($("#basketSub")) $("#basketSub").textContent = count ? `${count} 个工具待安装 · 可改版本和范围` : "所有选择都集中在这里，统一安装";
  if ($("#basketScopeNote")) {
    $("#basketScopeNote").innerHTML = basket.scope === "global"
      ? "安装并设为全局默认：写入全局 <code class=\"mono\">mise.toml</code>。"
      : "仅安装：只把版本装到本机数据目录，不修改 <code class=\"mono\">mise.toml</code>。";
  }
  if ($("#onbScopeNote")) {
    $("#onbScopeNote").textContent = basket.scope === "global" ? "只影响本次安装 · 写入全局" : "只影响本次安装 · 不写配置";
  }
}

function renderBasket() {
  renderBasketRows($("#basketList"), "安装清单还是空的");
  renderBasketRows($("#onbBasketList"), "还没有挑工具");
  const count = basket.items.length;
  const fresh = basket.items.filter((item) => basketState(item).label !== "复用").length;
  const summary = count ? `${count} 个工具 · ${fresh} 个需要下载 · ${count - fresh} 个复用` : "还没有选择工具";
  if ($("#basketSummary")) $("#basketSummary").textContent = summary;
  if ($("#onbBasketSummary")) $("#onbBasketSummary").textContent = summary;
  if ($("#basketInstall")) $("#basketInstall").disabled = count === 0;
  $$("[data-basket-scope]").forEach((button) => button.classList.toggle("on", button.dataset.basketScope === basket.scope));
  updateBasketIndicators();
  if (window.MiseUI?.onBasketChange) window.MiseUI.onBasketChange();
}

function setBasketScope(scope) {
  basket.scope = scope === "install" ? "install" : "global";
  renderBasket();
}

function addToolToBasket(id, options = {}) {
  if (!id) return;
  const entry = normalizeItem({ id, ...options });
  const existing = basket.items.find((item) => item.id === id);
  if (existing) {
    existing.version = entry.version;
    existing.edition = entry.edition;
    existing.source = entry.source;
    if (!options.silent) toast(`已更新清单中的 ${basketMeta(id).name}`);
  } else {
    basket.items.push(entry);
    if (!options.silent) toast(`已加入安装清单 · ${basketMeta(id).name}`);
  }
  renderBasket();
  return entry;
}

function addItemsToBasket(entries, source) {
  let added = 0;
  entries.forEach((entry) => {
    const before = basket.items.length;
    addToolToBasket(entry.id, { ...entry, source, silent: true });
    if (basket.items.length > before) added += 1;
  });
  renderBasket();
  toast(added ? `已加入 ${entries.length} 个工具，最后统一安装` : "已更新安装清单，最后统一安装");
  return added;
}

function removeFromBasket(id) {
  basket.items = basket.items.filter((item) => item.id !== id);
  renderBasket();
}

function openBasket() {
  $("#tray").hidden = true;
  renderBasket();
  openOverlay("basketOverlay");
}

function syncToolDrawerButton(id) {
  const button = $("#toolAddBasket");
  if (!button) return;
  const inBasket = basketHas(id);
  button.innerHTML = inBasket
    ? '<svg class="ic"><use href="#i-box"/></svg>查看安装清单'
    : '<svg class="ic"><use href="#i-plus"/></svg>加入安装清单';
}

function startBasketInstall() {
  if (!basket.items.length) return;
  const entries = basket.items.map((item) => ({ ...item }));
  const args = entries.map((item) => `${item.id}@${item.version}`).join(" ");
  const scopeFlag = basket.scope === "global" ? "use --global" : "install";
  const title = `统一安装 ${entries.length} 个工具`;
  const lines = [
    `$ mise ${scopeFlag} ${args}`,
    "[plan] 检查已有安装、磁盘空间与网络",
    ...entries.map((item) => `[plan] ${item.id}@${item.version}${item.edition ? ` (${item.edition})` : ""} → ${basketMeta(item.id).name}`),
    "[ok] 复用已安装版本，未覆盖其他配置",
    `[ok] ${entries.length} 个工具已处理`,
    "[done] 安装完成；新终端可能需要重新加载 Shell"
  ];
  closeOverlay("basketOverlay");
  runOperation(title, lines, () => {
    basket.items = [];
    renderBasket();
    if (state.drawerTool) syncToolDrawerButton(state.drawerTool);
  });
}

function bindBasketEvents() {
  document.addEventListener("click", (event) => {
    const opener = event.target.closest("[data-basket-open]");
    if (opener) {
      event.preventDefault();
      openBasket();
      return;
    }
    const add = event.target.closest("[data-basket-add]");
    if (add) {
      addToolToBasket(add.dataset.basketAdd);
      return;
    }
    const remove = event.target.closest("[data-basket-remove]");
    if (remove) {
      removeFromBasket(remove.dataset.basketRemove);
      return;
    }
    const scope = event.target.closest("[data-basket-scope]");
    if (scope) {
      setBasketScope(scope.dataset.basketScope);
      return;
    }
    const browse = event.target.closest("[data-basket-browse]");
    if (browse) {
      closeOverlay("basketOverlay");
      closeOverlay("onboarding");
      switchPage("tools");
      return;
    }
    if (event.target.closest("#toolAddBasket")) {
      if (!state.drawerTool) return;
      addToolToBasket(state.drawerTool);
      closeOverlay("toolOverlay");
      openBasket();
    }
    if (event.target.closest("#basketInstall")) startBasketInstall();
  });

  document.addEventListener("change", (event) => {
    const version = event.target.closest("[data-basket-version]");
    if (version) {
      const item = basket.items.find((entry) => entry.id === version.dataset.basketVersion);
      if (item) { item.version = version.value; renderBasket(); }
      return;
    }
    const edition = event.target.closest("[data-basket-edition]");
    if (edition) {
      const item = basket.items.find((entry) => entry.id === edition.dataset.basketEdition);
      if (item) { item.edition = edition.value; renderBasket(); }
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  if (!window.MiseUI) return;
  Object.assign(window.MiseUI, {
    openBasket,
    addToolToBasket,
    addItemsToBasket,
    removeFromBasket,
    syncToolDrawerButton,
    renderBasket,
    clearBasket: () => { basket.items = []; renderBasket(); }
  });
  bindBasketEvents();
  renderBasket();
  if (location.hash === "#basket") setTimeout(openBasket, 0);
});
