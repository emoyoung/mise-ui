(function () {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  let step = 1;
  let installing = false;
  let done = false;
  let installTimer = null;
  let onbCategory = "all";

  function selectedBasket() {
    return basket.items;
  }

  function updateFooter() {
    const count = selectedBasket().length;
    $("#onbSkip").hidden = step === 3 || installing;
    if (step === 1) {
      $("#onbNext").textContent = "开始挑选工具";
      $("#onbNext").disabled = installing;
      $("#onbFootNote").textContent = "检测只读取本机，不会上传任何信息。";
    } else if (step === 2) {
      $("#onbNext").textContent = `查看安装清单 (${count})`;
      $("#onbNext").disabled = installing || count === 0;
      $("#onbFootNote").textContent = count ? "只加入清单，不会立刻安装。" : "至少挑一个工具，或暂时跳过。";
    } else {
      $("#onbNext").textContent = done ? "进入 mise-ui" : `统一安装 ${count} 个工具`;
      $("#onbNext").disabled = installing || (!done && count === 0);
      $("#onbFootNote").textContent = done ? "安装完成。新开终端后生效；已运行的 shell 需要重新加载。" : "统一执行，可随时取消；已完成的步骤会保留。";
    }
  }

  function renderOnbTools() {
    const list = $("#onbToolList");
    if (!list) return;
    const tools = TOOLS.filter((tool) => onbCategory === "all" || tool.group === onbCategory);
    const scrollTop = list.scrollTop;
    list.innerHTML = tools.map((tool) => {
      const item = basket.items.find((entry) => entry.id === tool.id);
      const editions = tool.editions || [];
      const version = item?.version || tool.latest;
      const edition = item?.edition || tool.defaultEdition || "";
      const versions = versionChoices(tool, version);
      return `<div class="onb-tool-row ${item ? "picked" : ""}" data-onb-row="${tool.id}">
        <span class="tool-ic ${tool.tone || ""}">${esc(tool.letter)}</span>
        <div class="onb-tool-main">
          <div class="onb-tool-name">${esc(tool.name)}
            ${tool.recommended ? '<span class="pill accent">推荐</span>' : ""}
            <span class="tiny muted">${esc(tool.groupLabel)}</span>
          </div>
          <div class="onb-tool-desc">${esc(tool.kind)} · 当前 ${esc(tool.current)}</div>
        </div>
        <select class="mini-select" data-onb-version="${tool.id}" aria-label="${esc(tool.name)} 版本">
          ${versions.map((option) => `<option value="${esc(option)}" ${option === version ? "selected" : ""}>${esc(option)}</option>`).join("")}
        </select>
        ${editions.length ? `<select class="mini-select" data-onb-edition="${tool.id}" aria-label="${esc(tool.name)} ${esc(tool.editionLabel || "类型")}">
          ${editions.map((option) => `<option value="${esc(option.id)}" ${option.id === edition ? "selected" : ""}>${esc(option.label)}</option>`).join("")}
        </select>` : ""}
        <button class="btn sm ${item ? "ghost" : "primary"}" data-onb-toggle="${tool.id}">${item ? "已加入" : "加入"}</button>
      </div>`;
    }).join("");
    list.scrollTop = scrollTop;
    $("#onbPickedCount").textContent = selectedBasket().length;
    updateFooter();
  }

  function setStep(next) {
    step = next;
    $$("[data-onb-step]").forEach((section) => { section.hidden = Number(section.dataset.onbStep) !== step; });
    $$("[data-dot]").forEach((dot) => {
      const value = Number(dot.dataset.dot);
      dot.classList.toggle("on", value === step);
      dot.classList.toggle("done", value < step);
    });
    $("#onbBack").hidden = step === 1 || installing;
    $("#onbSkip").hidden = step === 3 || installing;
    if (step === 2) renderOnbTools();
    if (step === 3) renderBasket();
    updateFooter();
  }

  function resetOnboarding() {
    clearTimeout(installTimer);
    step = 1;
    installing = false;
    done = false;
    onbCategory = "all";
    if (window.MiseUI?.clearBasket) window.MiseUI.clearBasket();
    $("#onbMissing").hidden = true;
    $("#onbProgress").hidden = true;
    $("#onbScopeRow").hidden = false;
    $("#onbBar").style.width = "0%";
    $("#onbPct").textContent = "0%";
    $("#onbLog").textContent = "";
    $$("#onbCategories button").forEach((button) => button.classList.toggle("on", button.dataset.onbCategory === "all"));
    const installButton = $("#onbInstallMise");
    if (installButton) {
      installButton.disabled = false;
      installButton.innerHTML = '<svg class="ic"><use href="#i-download"/></svg>使用 WinGet 安装';
    }
    renderOnbTools();
    setStep(1);
  }

  function addFromToolRow(id) {
    const existing = basket.items.find((item) => item.id === id);
    if (existing) {
      window.MiseUI.removeFromBasket(id);
      renderOnbTools();
      return;
    }
    const version = $$("[data-onb-version]").find((select) => select.dataset.onbVersion === id)?.value || defaultVersion(id);
    const edition = $$("[data-onb-edition]").find((select) => select.dataset.onbEdition === id)?.value;
    window.MiseUI.addToolToBasket(id, { version, edition, source: "首次启动", silent: true });
    window.MiseUI.toast(`已加入安装清单 · ${basketMeta(id).name}`);
    renderOnbTools();
  }

  function fillFromPreset(id) {
    const preset = PRESETS.find((entry) => entry.id === id);
    if (!preset) return;
    window.MiseUI.addItemsToBasket(preset.tools.map((tool) => ({ id: tool.id, version: tool.version, edition: tool.edition })), preset.name);
    renderOnbTools();
  }

  function startInstall() {
    if (installing) return;
    const tools = selectedBasket().map((item) => ({ ...item }));
    if (!tools.length) { window.MiseUI.toast("请先挑选至少一个工具"); return; }
    installing = true;
    done = false;
    $("#onbNext").disabled = true;
    $("#onbBack").hidden = true;
    $("#onbSkip").hidden = true;
    $("#onbProgress").hidden = false;
    $("#onbLog").textContent = "";
    $("#onbBar").style.width = "0%";
    $("#onbPct").textContent = "0%";
    $("#onbStepText").textContent = "准备安装";
    const scopeFlag = basket.scope === "global" ? "use --global" : "install";
    const lines = [
      `$ mise ${scopeFlag} ${tools.map((tool) => `${tool.id}@${tool.version}`).join(" ")}`,
      ...tools.map((tool) => `[plan] ${tool.id}@${tool.version}${tool.edition ? ` (${tool.edition})` : ""} → ${basketMeta(tool.id).name}`),
      ...tools.map((tool) => `[ok] ${tool.id}@${tool.version} · 已处理`),
      "[done] 安装完成；新终端可能需要重新加载 Shell"
    ];
    let index = 0;
    const tick = () => {
      if (index >= lines.length) {
        installing = false;
        done = true;
        $("#onbNext").disabled = false;
        $("#onbNext").textContent = "进入 mise-ui";
        $("#onbFootNote").textContent = "安装完成。新开终端后生效；已运行的 shell 需要重新加载。";
        $("#onbStepText").textContent = "安装完成";
        $("#onbPct").textContent = "100%";
        $("#onbBar").style.width = "100%";
        $("#onbSkip").hidden = true;
        const scopeLabel = basket.scope === "global" ? "全局" : "仅安装";
        $("#onbScopeRow").hidden = true;
        window.MiseUI.clearBasket();
        $("#onbBasketList").innerHTML = `<div class="plan-box completed-list">
          <div class="plan-row completed-head"><span class="dot green"></span><b>清单已清空，${tools.length} 个工具已就绪</b></div>
          ${tools.map((tool) => `<div class="plan-row"><span class="tool-ic ${toolTone(tool.id)}">${esc(presetToolLetter(tool.id))}</span><span>${esc(basketMeta(tool.id).name)}</span><span class="mono">${esc(tool.version)}</span><span class="pill green">完成</span></div>`).join("")}
        </div>`;
        $("#onbBasketSummary").textContent = `已就绪 ${tools.length} 个工具 · 范围：${scopeLabel} · 安装清单已清空`;
        $$("[data-dot]").forEach((dot) => { dot.classList.add("done"); dot.classList.remove("on"); });
        window.MiseUI.toast("统一安装完成（原型）");
        return;
      }
      $("#onbLog").textContent += `${lines[index]}\n`;
      index += 1;
      const pct = Math.round(index / lines.length * 100);
      $("#onbBar").style.width = `${pct}%`;
      $("#onbPct").textContent = `${pct}%`;
      $("#onbStepText").textContent = index === 1 ? "执行 mise" : "安装工具";
      $("#onbLog").scrollTop = $("#onbLog").scrollHeight;
      installTimer = setTimeout(tick, 340);
    };
    tick();
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!window.MiseUI) return;
    window.MiseUI.resetOnboarding = resetOnboarding;

    $("#onbClose").addEventListener("click", () => {
      clearTimeout(installTimer);
      installing = false;
      window.MiseUI.setDemo("main");
    });
    $("#onbNext").addEventListener("click", () => {
      if (done) {
        window.MiseUI.setDemo("main");
        window.MiseUI.switchPage("overview");
        return;
      }
      if (step < 3) {
        setStep(step + 1);
      } else {
        startInstall();
      }
    });
    $("#onbSkip").addEventListener("click", () => {
      window.MiseUI.setDemo("main");
      window.MiseUI.switchPage("overview");
      window.MiseUI.toast(selectedBasket().length ? "已保留安装清单，稍后可统一安装" : "已跳过首次安装，随时可以从工具页开始");
    });
    $("#onbBack").addEventListener("click", () => {
      if (installing || done) return;
      setStep(Math.max(1, step - 1));
    });
    $("#onbMissingToggle").addEventListener("click", () => {
      const box = $("#onbMissing");
      box.hidden = !box.hidden;
    });
    $("#onbInstallMise").addEventListener("click", () => {
      const button = $("#onbInstallMise");
      button.disabled = true;
      button.textContent = "正在通过 WinGet 安装…";
      setTimeout(() => {
        $("#onbMissing").hidden = true;
        window.MiseUI.toast("mise 2026.12.6 已安装（原型）");
        button.disabled = false;
        button.innerHTML = '<svg class="ic"><use href="#i-download"/></svg>使用 WinGet 安装';
      }, 900);
    });
    $("#onbCategories").addEventListener("click", (event) => {
      const button = event.target.closest("[data-onb-category]");
      if (!button) return;
      onbCategory = button.dataset.onbCategory;
      $$("#onbCategories button").forEach((item) => item.classList.toggle("on", item === button));
      renderOnbTools();
    });
    $("#onbToolList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-onb-toggle]");
      if (button) addFromToolRow(button.dataset.onbToggle);
    });
    $("#onbToolList").addEventListener("change", (event) => {
      const version = event.target.closest("[data-onb-version]");
      const edition = event.target.closest("[data-onb-edition]");
      const id = version?.dataset.onbVersion || edition?.dataset.onbEdition;
      if (!id) return;
      const item = basket.items.find((entry) => entry.id === id);
      if (!item) return;
      if (version) item.version = version.value;
      if (edition) item.edition = edition.value;
      window.MiseUI.renderBasket();
    });
    document.addEventListener("click", (event) => {
      const fill = event.target.closest("[data-onb-preset-fill]");
      if (fill) fillFromPreset(fill.dataset.onbPresetFill);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !$("#onboarding").hidden) window.MiseUI.setDemo("main");
    });

    resetOnboarding();
  });
})();
