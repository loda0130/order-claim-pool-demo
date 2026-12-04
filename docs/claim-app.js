import { HOUR, products, shops, skus } from "./claim-data.js";
import {
  availableGroup, countriesByQuantity, groupProducts, initialState, isPending, nowFor, poolGroups,
  simulateCompetingClaim, submitClaim, totals, updateOrders, upgradeState,
} from "./claim-model.js";
import {
  claimedRow, countdown, countryText, detailsList, filterClaimed, filterForm, filterMine, filterPool, filterSources,
  mineRow, money, myTabs, opsTabs, orderDetails, poolDetails, poolRow, skuImagePreview, sourceDetails, sourceRow, stamp, sub,
  tableHead, thumbnail,
} from "./claim-views.js";

const byId = (id) => document.getElementById(id);
const storageKey = `claim-pool-v1:${new URL(".", location.href).pathname}`;
const views = {
  pool: { title: "商家抢单池", section: "商家中心", heading: "可抢商品", description: "同主营大类可接单，按本店图片相似度排序。" },
  mine: { title: "我的抢单", section: "商家中心", heading: "承接订单", description: "查看本店承接的商品和履约进度。" },
  ops: { title: "运营抢单池", section: "运营中心", description: "查看待抢余量、追溯承接关系和过期处理。" },
};
const filters = byId("view-filters");
const shopSelect = byId("shop-select");
const tableBody = byId("list-body");
const statusTabs = byId("status-tabs");
const claimDialog = byId("claim-dialog");
const confirmDialog = byId("confirm-dialog");
const detailsDialog = byId("details-dialog");
const claimForm = byId("claim-form");
const skuRows = byId("sku-rows");
const phrase = byId("claim-phrase");
const submitButton = byId("submit-claim");
const claimAll = byId("claim-all");
const actionButton = byId("submit-action");
const selected = new Set();
const pageSize = 6;

let storageAvailable = true;
let state;
await changeState();
let view;
let shop = readShop();
let mineTab = "all";
let opsTab = "pending";
let page = 1;
let matches = [];
let compiledFilters = {};
let currentForm;
let actionRequest;
let dialogTrigger;
let expirySignature;

shopSelect.innerHTML = Object.entries(shops).map(([key, info]) =>
  `<option value="${key}">${info.name} · ${info.category}</option>`).join("");
shopSelect.value = shop;

function readShop() {
  try {
    const stored = sessionStorage.getItem("claim-pool-shop");
    if (Object.hasOwn(shops, stored)) return stored;
  } catch {
    // Shop selection defaults to the first demo shop when storage is unavailable.
  }
  return "b";
}

function readState() {
  if (!storageAvailable) return null;
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    return data?.generation && Array.isArray(data.orders) && Array.isArray(data.sources) ? data : null;
  } catch {
    return null;
  }
}

function saveState(next) {
  if (!storageAvailable) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    storageAvailable = false;
  }
}

function changeState(operation = (current) => ({ state: current })) {
  const apply = () => {
    const existing = readState() ?? state;
    const current = existing ? upgradeState(existing) : initialState();
    const outcome = operation(current, nowFor(current));
    state = outcome.state;
    if (state !== existing) saveState(state);
    return outcome;
  };
  return navigator.locks ? navigator.locks.request(storageKey, apply) : Promise.resolve(apply());
}

window.addEventListener("storage", async (event) => {
  if (event.key !== storageKey) return;
  await changeState();
  render();
});

function renderRoute(focusHeading = false) {
  const route = location.hash.slice(1);
  view = Object.hasOwn(views, route) ? route : "pool";
  for (const link of document.querySelectorAll("[data-view]")) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const { title, section, description } = views[view];
  document.title = `${title} · 电商管理后台`;
  byId("page-title").textContent = title;
  byId("section-name").textContent = section;
  byId("breadcrumb-page").textContent = title;
  byId("page-description").textContent = description;
  byId("shop-field").hidden = view === "ops";
  prepareView();
  if (focusHeading) byId("page-title").focus();
}

function prepareView() {
  page = 1;
  compiledFilters = {};
  selected.clear();
  filters.innerHTML = filterForm(view === "ops" ? opsTab : view);
  feedback();
  render();
}

window.addEventListener("hashchange", () => renderRoute(true));
shopSelect.addEventListener("change", () => {
  shop = shopSelect.value;
  try {
    sessionStorage.setItem("claim-pool-shop", shop);
  } catch {
    // Shop selection still applies to the current tab.
  }
  prepareView();
});
filters.addEventListener("submit", (event) => {
  event.preventDefault();
  compiledFilters = Object.fromEntries([...new FormData(filters)].map(([key, value]) => [key, value.trim().toLowerCase()]));
  if (compiledFilters.country) compiledFilters.country = compiledFilters.country.toUpperCase();
  const more = filters.querySelector("summary");
  if (more) more.textContent = compiledFilters.country ? `更多筛选 · ${countryText(compiledFilters.country)}` : "更多筛选";
  page = 1;
  selected.clear();
  feedback();
  render();
});
filters.addEventListener("reset", () => {
  compiledFilters = {};
  const more = filters.querySelector("summary");
  if (more) more.textContent = "更多筛选";
  page = 1;
  selected.clear();
  feedback();
  render();
});

function sourcesFor(order) {
  return state.sources.filter((source) => order.sourceIds.includes(source.id));
}

function recordsFor(now) {
  if (view === "pool") {
    return groupProducts(poolGroups(state, shop, now).filter((group) => filterPool(group, compiledFilters, now)));
  }
  if (view === "mine") {
    return state.orders.filter((order) => order.shop === shop && (mineTab === "all" || order.status === mineTab)
      && filterMine(order, compiledFilters));
  }
  if (opsTab === "claimed") {
    return state.orders.filter((order) => filterClaimed(order, sourcesFor(order), compiledFilters));
  }
  return state.sources.filter((source) => !source.claimId && (opsTab === "pending" ? source.expiresAt > now : source.expiresAt <= now)
    && filterSources(source, compiledFilters))
    .sort((a, b) => opsTab === "pending" ? a.expiresAt - b.expiresAt : b.expiresAt - a.expiresAt);
}

function renderTabs() {
  statusTabs.hidden = view === "pool";
  if (view === "pool") return;
  const merchant = view === "mine";
  const active = merchant ? mineTab : opsTab;
  const tabs = merchant ? myTabs : opsTabs;
  const orders = merchant ? state.orders.filter((order) => order.shop === shop) : [];
  const focusedTab = statusTabs.contains(document.activeElement) ? document.activeElement.dataset.tab : null;
  statusTabs.setAttribute("aria-label", merchant ? "承接订单状态" : "运营订单状态");
  statusTabs.innerHTML = Object.entries(tabs).map(([key, label]) => {
    const count = key === "all" ? orders.length : orders.filter((order) => order.status === key).length;
    return `<button class="button status-tab" data-action="tab" data-tab="${key}" aria-pressed="${key === active}" type="button">
      ${label}${merchant ? ` <span class="tab-count">${count}</span>` : ""}</button>`;
  }).join("");
  if (focusedTab) statusTabs.querySelector(`[data-tab="${focusedTab}"]`)?.focus();
}

function render(now = nowFor(state)) {
  const mode = view === "ops" ? opsTab : view;
  const heading = view === "ops" ? opsTabs[opsTab] : views[view].heading;
  byId("records-heading").textContent = heading;
  if (!byId("demo-controls").hidden) byId("demo-clock").textContent = `当前演示时间 ${stamp(now)}`;
  expirySignature = state.sources.filter((source) => isPending(source, now)).map(({ id }) => id).join(",");
  renderTabs();

  const tableRegion = byId("table-region");
  const active = document.activeElement;
  const focused = active.closest("#list-head, #list-body") ? active.dataset : null;
  matches = recordsFor(now);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  page = Math.min(page, pages);
  const rows = matches.slice((page - 1) * pageSize, page * pageSize);
  byId("record-count").textContent = `共 ${matches.length} 条`;
  byId("page-position").textContent = `第 ${page} / ${pages} 页`;
  byId("previous-page").disabled = page === 1;
  byId("next-page").disabled = page === pages;
  tableRegion.dataset.mode = mode;
  // Header controls stay mounted across filter and state changes.
  const head = byId("list-head");
  if (head.dataset.mode !== mode) {
    head.dataset.mode = mode;
    head.innerHTML = tableHead(mode);
  }
  const rowMarkup = rows.map((record) => {
    if (mode === "pool") return poolRow(record, now);
    if (mode === "mine") return mineRow(record, selected.has(record.id));
    if (mode === "claimed") return claimedRow(record, sourcesFor(record));
    return sourceRow(record, mode, now);
  });
  const columnCount = { pool: 7, mine: 7, claimed: 8, pending: 8, expired: 9 };
  const emptyMessage = Object.values(compiledFilters).some(Boolean) ? "没有符合筛选条件的记录" : `暂无${heading}`;
  tableBody.innerHTML = rowMarkup.join("") || `<tr><td class="empty-state" colspan="${columnCount[mode]}">${emptyMessage}</td></tr>`;
  updateSelection();
  if (focused?.action) {
    findAction(focused.action, focused.id)?.focus({ preventScroll: true });
  } else if (focused?.select && focused.select !== "page") {
    tableBody.querySelector(`[data-select="${focused.select}"]`)?.focus({ preventScroll: true });
  }
}

function refreshClock() {
  const now = nowFor(state);
  const signature = state.sources.filter((source) => isPending(source, now)).map(({ id }) => id).join(",");
  const timeFilterChanged = view === "pool" && compiledFilters.remaining
    && recordsFor(now).flatMap((group) => group.countries.map(({ key }) => key)).join(",")
      !== matches.flatMap((group) => group.countries.map(({ key }) => key)).join(",");
  if (expirySignature !== signature || timeFilterChanged) render(now);
  for (const timer of tableBody.querySelectorAll("[data-deadline]")) {
    const at = Number(timer.dataset.deadline);
    timer.textContent = countdown(at, now);
    timer.dataset.urgent = at - now <= HOUR;
  }
  if (byId("demo-controls").open) byId("demo-clock").textContent = `当前演示时间 ${stamp(now)}`;
}

function updateSelection() {
  const actions = byId("batch-actions");
  actions.hidden = view !== "mine";
  if (view !== "mine") return;
  const eligible = new Set(matches.filter((order) => order.status === "pending").map(({ id }) => id));
  for (const id of selected) {
    if (!eligible.has(id)) selected.delete(id);
  }
  const all = byId("list-head").querySelector('[data-select="page"]');
  const visible = [...tableBody.querySelectorAll("[data-select]")];
  const checked = visible.filter((checkbox) => checkbox.checked).length;
  all.disabled = !visible.length;
  all.checked = visible.length > 0 && checked === visible.length;
  all.indeterminate = checked > 0 && checked < visible.length;
  if (!actions.childElementCount) {
    actions.innerHTML = `<span id="selection-count" class="muted" role="status"></span>
      <button class="button button-secondary" data-action="batch-ship" type="button">批量发货</button>
      <button class="button button-secondary" data-action="batch-cancel" type="button">批量取消</button>`;
  }
  byId("selection-count").textContent = `已选 ${selected.size} 单`;
  for (const button of actions.querySelectorAll("button")) button.disabled = !selected.size;
}

byId("table-region").addEventListener("change", (event) => {
  const checkbox = event.target;
  if (!checkbox.dataset.select) return;
  const affected = checkbox.dataset.select === "page" ? [...tableBody.querySelectorAll("[data-select]")] : [checkbox];
  for (const input of affected) {
    input.checked = checkbox.checked;
    if (input.checked) selected.add(input.dataset.select);
    else selected.delete(input.dataset.select);
  }
  updateSelection();
});

function changePage(direction) {
  page += direction;
  render();
  if (document.activeElement.disabled) byId(direction > 0 ? "previous-page" : "next-page").focus();
}
byId("previous-page").addEventListener("click", () => changePage(-1));
byId("next-page").addEventListener("click", () => changePage(1));

function feedback(message = "", error = false) {
  const node = byId("view-feedback");
  node.textContent = message;
  node.classList.toggle("feedback-error", error);
}

const newId = () => crypto.randomUUID();
const findAction = (action, id) => [...document.querySelectorAll("[data-action]")]
  .find((button) => button.dataset.action === action && button.dataset.id === id);

function showDialog(dialog, trigger) {
  dialogTrigger = trigger;
  dialog.showModal();
}

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("close", () => {
    const trigger = dialogTrigger;
    dialogTrigger = null;
    const replacement = trigger?.dataset.action ? findAction(trigger.dataset.action, trigger.dataset.id) : null;
    const target = trigger?.isConnected ? trigger : replacement;
    (target && !target.disabled ? target : byId("page-title")).focus({ preventScroll: true });
  });
}

function openDetails(title, content, trigger, preview = false) {
  detailsDialog.classList.toggle("sku-preview-dialog", preview);
  byId("details-heading").textContent = title;
  byId("details-body").innerHTML = content;
  showDialog(detailsDialog, trigger);
}

function readEntries() {
  return [...skuRows.querySelectorAll("[data-sku-row]")].map((row) => ({
    row,
    countryKey: row.closest("tbody").dataset.countryKey,
    key: row.dataset.skuRow,
    checked: row.querySelector("[data-sku-check]").checked,
    value: row.querySelector("[data-sku-value]").value,
  }));
}

function openClaim(group, trigger) {
  currentForm = {
    product: group.product, currency: group.currency, countries: group.countries,
    generation: state.generation, shop, id: newId(),
  };
  phrase.value = "";
  byId("claim-error").textContent = "";
  byId("claim-demo-feedback").textContent = "";
  byId("claim-demo").open = false;
  submitButton.disabled = false;
  drawClaimLines();
  showDialog(claimDialog, trigger);
  skuRows.querySelector("[data-sku-check]")?.focus();
}

function claimLine(line, country, currency) {
  const label = skus[line.sku].name;
  const price = money(line.price, currency);
  const context = `${countryText(country)} · ${label} · ${price}`;
  return `<tr data-sku-row="${line.key}" data-available="${line.quantity}"><td class="selection-cell">
      <input type="checkbox" data-sku-check aria-label="勾选 ${context}"></td>
      <td><div class="item-cell">${thumbnail(skus[line.sku].image)}${label}</div></td>
      <td class="numeric">${price}</td>
      <td class="numeric" data-sku-remaining>${line.quantity} 件</td>
      <td><div class="stepper">
        <button type="button" class="button button-secondary" data-step="-1" aria-label="减少 ${context} 数量">−</button>
        <input type="text" inputmode="numeric" autocomplete="off" maxlength="7" data-sku-value aria-label="${context} 本次数量">
        <button type="button" class="button button-secondary" data-step="1" aria-label="增加 ${context} 数量">+</button>
      </div></td><td class="numeric" data-sku-total>—</td></tr>`;
}

function drawClaimLines(previous = []) {
  const { product, currency, countries } = currentForm;
  const shipTimes = countries.flatMap((group) => group.sources.map((source) => source.shipBy));
  byId("claim-product").textContent = products[product].name
    + (shipTimes.length ? ` · 最晚上网 ${stamp(Math.min(...shipTimes))}` : "");
  for (const section of [...skuRows.tBodies]) section.remove();
  skuRows.insertAdjacentHTML("beforeend", countries.map(({ key, country, lines }) => {
    const count = new Set(lines.filter((line) => line.quantity > 0).map((line) => line.sku)).size;
    return `<tbody class="claim-country" data-country-key="${key}">
      <tr class="claim-country-heading"><th colspan="6" scope="rowgroup"><strong>${countryText(country)}</strong>
      <span class="muted">${count} 项 SKU · ${totals(lines).quantity} 件可抢</span></th></tr>
      ${lines.map((line) => claimLine(line, country, currency)).join("")}</tbody>`;
  }).join(""));
  const saved = new Map(previous.map((entry) => [`${entry.countryKey}/${entry.key}`, entry]));
  for (const { row, countryKey, key } of readEntries()) {
    const draft = saved.get(`${countryKey}/${key}`);
    if (!draft) continue;
    row.querySelector("[data-sku-check]").checked = draft.checked;
    row.querySelector("[data-sku-value]").value = draft.value;
  }
  summarizeClaim();
}

function refreshClaimCountries(now) {
  currentForm.countries = countriesByQuantity(currentForm.countries.map((country) => {
    const latest = availableGroup(state, country.key, now, currentForm.shop);
    const prices = new Map(latest.lines.map((line) => [line.key, line]));
    const lines = country.lines.map((line) => prices.get(line.key) ?? { ...line, quantity: 0 });
    const known = new Set(lines.map((line) => line.key));
    lines.push(...latest.lines.filter((line) => !known.has(line.key)));
    return { ...country, ...latest, lines };
  }));
}

function summarizeClaim() {
  const entries = readEntries();
  const { countries, currency } = currentForm;
  const byCountry = new Map(countries.map((group) => [group.key, group]));
  const remaining = new Map(countries.map((group) => [group.key, []]));
  let selectedLines = 0;
  let items = 0;
  let amount = 0;
  let invalid = false;
  for (const entry of entries) {
    const { row, key, countryKey } = entry;
    const line = byCountry.get(countryKey).lines.find((item) => item.key === key);
    const input = row.querySelector("[data-sku-value]");
    const quantity = Number(entry.value);
    const valid = /^\d+$/.test(entry.value) && quantity > 0 && quantity <= line.quantity;
    input.disabled = !entry.checked;
    row.querySelector("[data-sku-check]").disabled = !entry.checked && !line.quantity;
    if (entry.checked && !valid) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
    row.querySelector('[data-step="-1"]').disabled = !entry.checked || !line.quantity || (valid && quantity <= 1);
    row.querySelector('[data-step="1"]').disabled = !entry.checked || !line.quantity || (valid && quantity >= line.quantity);
    row.querySelector("[data-sku-total]").textContent = entry.checked && valid ? money(line.price * quantity, currency) : "—";
    if (entry.checked) {
      selectedLines += 1;
      if (valid) {
        items += quantity;
        amount += line.price * quantity;
      } else {
        invalid = true;
      }
    }
    const leftover = line.quantity - (entry.checked && valid ? quantity : 0);
    remaining.get(countryKey).push({
      quantity: leftover,
      label: `${skus[line.sku].name}（${money(line.price, currency)}）${leftover} 件`,
    });
  }
  const preview = countries.map(({ key, country }) => {
    const lines = remaining.get(key);
    const detail = lines.some((line) => line.quantity) ? lines.map((line) => line.label).join("、") : "0 件";
    return `${countryText(country)} ${detail}`;
  }).join("；");
  claimAll.disabled = !countries.some((group) => group.lines.some((line) => line.quantity > 0));
  byId("claim-summary").textContent = `已选 ${selectedLines} 项 SKU · 共 ${items} 件 · 接单金额 ${money(amount, currency)}`;
  byId("claim-remainder").textContent = invalid ? "请先填写有效数量，以查看提交后的剩余量。" : `提交后剩余：${preview}`;
}

function fillClaimAll() {
  for (const { row } of readEntries()) {
    const available = Number(row.dataset.available);
    row.querySelector("[data-sku-check]").checked = available > 0;
    row.querySelector("[data-sku-value]").value = available > 0 ? String(available) : "";
  }
  byId("claim-error").textContent = "";
  summarizeClaim();
}

skuRows.addEventListener("change", (event) => {
  if (!event.target.hasAttribute("data-sku-check")) return;
  const input = event.target.closest("tr").querySelector("[data-sku-value]");
  if (event.target.checked && !input.value) input.value = "1";
  byId("claim-error").textContent = "";
  summarizeClaim();
});
skuRows.addEventListener("input", (event) => {
  if (event.target.hasAttribute("data-sku-value")) {
    byId("claim-error").textContent = "";
    summarizeClaim();
  }
});
phrase.addEventListener("input", () => {
  byId("claim-error").textContent = "";
});
skuRows.addEventListener("click", (event) => {
  const { step } = event.target.dataset;
  if (!step) return;
  const row = event.target.closest("tr");
  const input = row.querySelector("[data-sku-value]");
  const quantity = Number(row.dataset.available);
  const current = /^\d+$/.test(input.value) ? Number(input.value) : 0;
  input.value = Math.min(quantity, Math.max(1, current + Number(step)));
  byId("claim-error").textContent = "";
  summarizeClaim();
  if (event.target.disabled) input.focus();
});

function claimRequest(draft) {
  const { id, generation, shop: claimant, countries } = currentForm;
  const parts = countries.map(({ key, version }) => ({
    key, version,
    entries: draft.filter((entry) => entry.checked && entry.countryKey === key)
      .map(({ key: skuKey, value }) => ({ key: skuKey, value })),
  })).filter((part) => part.entries.length);
  return { id, generation, shop: claimant, parts, confirmation: phrase.value };
}

claimForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  submitButton.disabled = true;
  const previous = readEntries();
  const request = claimRequest(previous);
  try {
    const outcome = await changeState((current, now) => submitClaim(current, request, now));
    render();
    if (outcome.orders?.length) {
      claimDialog.close();
      const orderNumbers = outcome.orders.map(({ number }) => number).join("、");
      feedback(`接单成功，承接订单 ${orderNumbers} 已进入「我的抢单」待发货。`);
      return;
    }
    const country = currentForm.countries.find((group) => group.key === outcome.key)?.country;
    byId("claim-error").textContent = country ? `${countryText(country)} · ${outcome.error}` : outcome.error;
    if (["conflict", "expired"].includes(outcome.code)) {
      refreshClaimCountries(nowFor(state));
      drawClaimLines(previous);
      phrase.value = "";
      phrase.focus();
    } else if (outcome.code === "confirmation") {
      phrase.focus();
    } else if (outcome.code === "quantity") {
      (skuRows.querySelector("[aria-invalid=true]") ?? skuRows.querySelector("[data-sku-check]"))?.focus();
    }
  } catch {
    byId("claim-error").textContent = "接单暂未完成，请重试。";
  } finally {
    submitButton.disabled = false;
  }
});

function openAction(action, ids, trigger) {
  const batch = ids.length > 1;
  const label = action === "reset" ? "重置演示数据" : action === "ship" ? (batch ? "批量发货" : "确认发货") : (batch ? "批量取消" : "取消订单");
  actionRequest = { action, ids, shop, generation: state.generation };
  byId("action-heading").textContent = label;
  byId("action-message").textContent = {
    reset: "将恢复示例订单、初始时间和可抢数量。当前浏览器中的演示操作记录将清除。",
    ship: `确认后，${ids.length} 笔待发货订单将标记为已发货，并生成模拟物流单号。`,
    cancel: `确认后，${ids.length} 笔待发货订单将进入模拟退款流程，已承接的原单不会回到抢单池。`,
  }[action];
  byId("action-error").textContent = "";
  actionButton.textContent = action === "cancel" ? "确认取消" : action === "reset" ? "确认重置" : label;
  actionButton.className = `button button-${action === "ship" ? "primary" : "danger"}`;
  showDialog(confirmDialog, trigger);
}

byId("action-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (actionButton.disabled) return;
  actionButton.disabled = true;
  const { action, ids, shop: owner, generation } = actionRequest;
  try {
    const outcome = await changeState((current, now) => {
      if (action === "reset") return { state: initialState() };
      if (current.generation !== generation) return { state: current, error: "演示数据已重置，请返回列表重选订单。" };
      return updateOrders(current, ids, owner, action, now);
    });
    render();
    if (outcome.error) {
      byId("action-error").textContent = outcome.error;
      return;
    }
    confirmDialog.close();
    if (action === "reset") prepareView();
    feedback({
      reset: "已重置演示数据。",
      ship: `已模拟发货 ${ids.length} 单，物流状态已更新。`,
      cancel: `已取消 ${ids.length} 单，模拟退款处理中。`,
    }[action]);
  } catch {
    byId("action-error").textContent = "操作暂未完成，请重试。";
  } finally {
    actionButton.disabled = false;
  }
});

async function simulate(action, trigger) {
  trigger.disabled = true;
  try {
    const request = claimRequest(readEntries());
    const targets = request.parts.length ? request.parts : currentForm.countries;
    const outcome = await changeState((current, now) => {
      if (current.generation !== request.generation) return { state: current, error: "演示数据已重置。" };
      const available = targets.map((part) => ({ part, first: availableGroup(current, part.key, now, request.shop).sources[0] }))
        .filter(({ first }) => first);
      if (!available.length) return { state: current, error: "当前没有可抢原单。" };
      if (action === "compete") {
        const part = available[0].part;
        return simulateCompetingClaim(current, { shop: request.shop, key: part.key, entries: part.entries ?? [], id: newId() }, now);
      }
      const expiry = Math.min(...available.map(({ first }) => first.expiresAt));
      return { state: { ...current, offset: current.offset + expiry - now + 1000 } };
    });
    render();
    byId("claim-demo-feedback").textContent = outcome.error ?? (outcome.order
      ? `${shops[outcome.order.shop].name}已承接一笔原单。提交当前表单可核对最新余量。`
      : "已推进演示时间。提交当前表单可查看到期校验。");
  } catch {
    byId("claim-demo-feedback").textContent = "演示操作暂未完成，请重试。";
  } finally {
    trigger.disabled = false;
  }
}

async function copyDraft(order) {
  await changeState((current) => ({
    state: { ...current, drafts: [...current.drafts, { product: order.product, shop, orderId: order.id }] },
  }));
  feedback(`已生成「${products[order.product].name}」的示例商品草稿。`);
}

const actions = {
  tab: (button) => {
    const tab = button.dataset.tab;
    if ((view === "mine" ? mineTab : opsTab) === tab) return;
    if (view === "mine") mineTab = tab;
    else opsTab = tab;
    prepareView();
    statusTabs.querySelector(`[data-tab="${tab}"]`)?.focus({ preventScroll: true });
  },
  claim: (button, key) => {
    const group = recordsFor(nowFor(state)).find((record) => record.key === key);
    if (group) openClaim(group, button);
    else {
      render();
      feedback("当前商品已无可抢量。", true);
    }
  },
  "pool-detail": (button, key) => {
    const group = recordsFor(nowFor(state)).find((record) => record.key === key);
    if (group) openDetails("商品详情", poolDetails(group), button);
    else {
      render();
      feedback("当前商品已无可抢量。", true);
    }
  },
  "sku-preview": (button) => {
    const { product, sku } = button.dataset;
    openDetails(skus[sku].name, skuImagePreview(product, sku), button, true);
  },
  "order-product": (button, id) => {
    const order = state.orders.find((record) => record.id === id);
    openDetails("承接商品详情", orderDetails(order), button);
  },
  "claimed-detail": (button, id) => {
    const order = state.orders.find((record) => record.id === id);
    openDetails("承接订单详情", orderDetails(order, sourcesFor(order)), button);
  },
  "source-detail": (button, id) => {
    const source = state.sources.find((record) => record.id === id);
    openDetails("原订单详情", sourceDetails(source, nowFor(state)), button);
  },
  logistics: (button, id) => {
    const order = state.orders.find((record) => record.id === id);
    const { number, carrier, shippedAt } = order.shipping;
    const progress = order.status === "signed" ? "已签收" : "运输中";
    openDetails("物流详情", detailsList([["承接订单号", order.number], ["物流单号", number], ["承运商", carrier], ["物流状态", progress]])
      + `<section class="detail-section"><h3>模拟物流轨迹</h3><ul class="tracking-list">
      <li>${progress}${sub(stamp(shippedAt + (order.status === "signed" ? 2 * HOUR : 0)))}</li>
      <li>已揽收${sub(stamp(shippedAt))}</li></ul></section>`, button);
  },
  copy: (_button, id) => copyDraft(state.orders.find((record) => record.id === id)),
  ship: (button, id) => openAction("ship", [id], button),
  cancel: (button, id) => openAction("cancel", [id], button),
  "batch-ship": (button) => openAction("ship", [...selected], button),
  "batch-cancel": (button) => openAction("cancel", [...selected], button),
  "close-dialog": (button) => button.closest("dialog").close(),
  "claim-all": fillClaimAll,
  "reset-demo": (button) => openAction("reset", [], button),
  advance: async (button) => {
    const hours = Number(button.dataset.hours);
    await changeState((current) => ({ state: { ...current, offset: current.offset + hours * HOUR } }));
    render();
    feedback(`演示时间已推进 ${hours} 小时。`);
  },
  compete: (button) => simulate("compete", button),
  "claim-expire": (button) => simulate("expire", button),
};

document.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button || button.disabled) return;
  try {
    await actions[button.dataset.action](button, button.dataset.id);
  } catch {
    feedback("操作暂未完成，请重试。", true);
  }
});

renderRoute();
setInterval(refreshClock, 1000);
