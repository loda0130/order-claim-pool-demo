(async () => {
  "use strict";

  const { HOUR, merchantListings, products, shops, skus } = globalThis.ClaimData;
  const {
    claimableMatches, initialState, isListingActive, isPending, nowFor, poolOrders, simulateCompetingClaim, simulateOrderPush, submitClaim,
    updateOrders, updateTrackingNumber, upgradeState,
  } = globalThis.ClaimModel;
  const {
    appMineCard, appPoolCard, claimableListingDetails, claimableProductTable, claimableSourceSummary, claimedRow, comparisonDetails, countdown, countryText,
    detailsList, escapeText, filterClaimed, filterForm, filterMine, filterPool, poolFulfillmentDeadlines, fulfillmentDeadlineText,
    filterOpsOrder, filterSources, mineRow, myTabs, opsOrderRow, opsTabs, orderDetails, originalSkuSummary, poolDetails, poolRow, reminderItems, skuChoices,
    skuImagePreview, sourceDetails, sourceRow, stamp, sub, tableHead,
  } = globalThis.ClaimViews;

  const byId = (id) => document.getElementById(id);
  const storageKey = `claim-pool-v1:${new URL(".", location.href).pathname}`;
  const reminderKey = `${storageKey}:order-reminders`;
  const pushPreferenceKey = `${storageKey}:push-enabled`;
  const newOrderPushKey = `${storageKey}:new-order-push`;
  const appViews = { "app-pool": "pool", "app-mine": "mine" };
  const views = {
    pool: { title: "商家抢单池", section: "商家中心", heading: "可抢订单", description: "仅显示本店有同款商品匹配的订单。" },
    mine: { title: "我的抢单", section: "商家中心", heading: "承接订单", description: "查看本店承接的商品和履约进度。" },
    ops: { title: "运营抢单池", section: "运营中心", description: "查看待抢订单、追溯承接关系和过期处理。" },
    orders: { title: "运营订单列表", section: "订单管理", heading: "订单明细", description: "按子订单查看承接商品、发货状态和履约时限。" },
  };
  const filters = byId("view-filters");
  const shopSelect = byId("shop-select");
  const tableBody = byId("list-body");
  const tableRegion = byId("table-region");
  const appCards = byId("app-card-list");
  const appFilterToggle = byId("app-filter-toggle");
  const statusTabs = byId("status-tabs");
  const claimDialog = byId("claim-dialog");
  const confirmDialog = byId("confirm-dialog");
  const detailsDialog = byId("details-dialog");
  const listingDetailsDialog = byId("listing-details-dialog");
  const reminderDialog = byId("order-reminder");
  const pushButton = byId("receive-push");
  const pushNotice = byId("push-notice");
  const claimForm = byId("claim-form");
  const skuRows = byId("sku-rows");
  const phrase = byId("claim-phrase");
  const submitButton = byId("submit-claim");
  const actionButton = byId("submit-action");
  const trackingInput = byId("tracking-number");
  const selected = new Set();
  const dialogTriggers = new WeakMap();
  const pageSize = 6;

  let storageAvailable = true;
  let state;
  await changeState();
  let view;
  let appMode = false;
  let shop = readShop();
  let mineTab = "all";
  let opsTab = "pending";
  let page = 1;
  let matches = [];
  let compiledFilters = {};
  let currentForm;
  let actionRequest;
  let expirySignature;
  const reminderHistory = readReminders();
  let reminderIds = [];
  let pushEnabled = readPushPreference();
  let pushAudio;
  let pushTimeout;

  shopSelect.innerHTML = Object.entries(shops).map(([key, info]) =>
    `<option value="${key}">${info.name}</option>`).join("");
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

  function readReminders() {
    try {
      return JSON.parse(sessionStorage.getItem(reminderKey)) ?? {};
    } catch {
      return {};
    }
  }

  function readPushPreference() {
    try {
      return localStorage.getItem(pushPreferenceKey) === "true";
    } catch {
      return false;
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
    const locks = location.protocol === "file:" ? undefined : navigator.locks;
    return locks ? locks.request(storageKey, apply) : Promise.resolve(apply());
  }

  window.addEventListener("storage", async (event) => {
    if (event.key === pushPreferenceKey) {
      pushEnabled = event.newValue === "true";
      renderPushPreference();
      return;
    }
    if (event.key === newOrderPushKey) {
      if (event.newValue?.startsWith(`${shop}:`)) showPushNotice("新订单", "收到 1 笔新的待发货订单。");
      return;
    }
    if (event.key !== storageKey) return;
    const generation = state.generation;
    await changeState();
    render();
    showOrderReminder(undefined, generation === state.generation);
  });

  function isMerchantView() {
    return view === "pool" || view === "mine";
  }

  function renderRoute(focusHeading = false) {
    const route = location.hash.slice(1);
    appMode = Object.hasOwn(appViews, route);
    view = appMode ? appViews[route] : Object.hasOwn(views, route) ? route : "pool";
    const activeRoute = appMode ? route : view;
    for (const link of document.querySelectorAll("[data-view]")) {
      if (link.dataset.view === activeRoute) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const { title, section, description } = views[view];
    document.title = `${title}${appMode ? " APP" : ""} · 电商管理后台`;
    document.body.classList.toggle("claim-app-view", appMode);
    byId("app-navigation").hidden = !appMode;
    appFilterToggle.hidden = !appMode;
    appFilterToggle.setAttribute("aria-expanded", "false");
    filters.hidden = appMode;
    tableRegion.hidden = appMode;
    appCards.hidden = !appMode;
    byId("page-title").textContent = title;
    byId("section-name").textContent = section;
    byId("breadcrumb-page").textContent = title;
    byId("page-description").textContent = description;
    byId("merchant-tools").hidden = !isMerchantView();
    byId("simulate-new-order").hidden = !isMerchantView();
    if (!isMerchantView()) pushNotice.hidden = true;
    renderPushPreference();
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

  window.addEventListener("hashchange", () => {
    renderRoute(true);
    showOrderReminder();
  });
  appFilterToggle.addEventListener("click", () => {
    filters.hidden = !filters.hidden;
    appFilterToggle.setAttribute("aria-expanded", String(!filters.hidden));
  });
  document.addEventListener("visibilitychange", () => showOrderReminder());
  shopSelect.addEventListener("change", () => {
    shop = shopSelect.value;
    pushNotice.hidden = true;
    try {
      sessionStorage.setItem("claim-pool-shop", shop);
    } catch {
      // Shop selection still applies to the current tab.
    }
    prepareView();
    showOrderReminder(shopSelect);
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
      const offers = poolOrders(state, shop, now).filter((offer) => filterPool(offer, compiledFilters, now));
      if (compiledFilters.amountOrder) {
        const direction = compiledFilters.amountOrder === "asc" ? 1 : -1;
        offers.sort((a, b) => direction * (a.source.income - b.source.income));
      }
      return offers;
    }
    if (view === "mine") {
      return state.orders.filter((order) => order.shop === shop && (mineTab === "all" || order.status === mineTab)
        && filterMine(order, compiledFilters));
    }
    if (view === "orders") {
      return state.orders.filter((order) => filterOpsOrder(order, compiledFilters))
        .sort((a, b) => b.claimedAt - a.claimedAt);
    }
    if (opsTab === "claimed") {
      return state.orders.filter((order) => filterClaimed(order, sourcesFor(order), compiledFilters));
    }
    const pending = opsTab === "pending";
    return state.sources.filter((source) => !source.claimId && (pending ? source.expiresAt > now : source.expiresAt <= now)
      && filterSources(source, compiledFilters))
      .sort((a, b) => pending ? a.expiresAt - b.expiresAt : b.expiresAt - a.expiresAt);
  }

  function renderTabs() {
    statusTabs.hidden = view !== "mine" && view !== "ops";
    if (statusTabs.hidden) return;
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

    const active = document.activeElement;
    const focused = active.closest("#list-head, #list-body, #app-card-list") ? active.dataset : null;
    matches = recordsFor(now);
    const pages = Math.max(1, Math.ceil(matches.length / pageSize));
    page = Math.min(page, pages);
    const rows = matches.slice((page - 1) * pageSize, page * pageSize);
    byId("record-count").textContent = `共 ${matches.length} 条`;
    byId("page-position").textContent = `第 ${page} / ${pages} 页`;
    byId("previous-page").disabled = page === 1;
    byId("next-page").disabled = page === pages;
    const hasFilters = Object.entries(compiledFilters).some(([key, value]) => key !== "amountOrder" && value);
    const emptyMessage = hasFilters ? "没有符合筛选条件的记录" : `暂无${heading}`;
    if (appMode) {
      tableBody.replaceChildren();
      appCards.innerHTML = rows.map((record) => view === "pool" ? appPoolCard(record, now)
        : appMineCard(record, selected.has(record.id), now)).join("") || `<p class="app-list-empty">${emptyMessage}</p>`;
    } else {
      appCards.replaceChildren();
      renderTable(rows, mode, now, emptyMessage);
    }
    updateSelection();
    refreshClaimableStatuses(now);
    if (focused?.action) {
      findAction(focused.action, focused.id)?.focus({ preventScroll: true });
    } else if (focused?.select && focused.select !== "page") {
      recordList().querySelector(`[data-select="${focused.select}"]`)?.focus({ preventScroll: true });
    }
  }

  function recordList() {
    return appMode ? appCards : tableBody;
  }

  function renderTable(rows, mode, now, emptyMessage) {
    tableRegion.dataset.mode = mode;
    // Header controls stay mounted across filter and state changes.
    const head = byId("list-head");
    if (head.dataset.mode !== mode) {
      head.dataset.mode = mode;
      head.innerHTML = tableHead(mode);
    }
    const rowMarkup = rows.map((record) => {
      if (mode === "pool") return poolRow(record, now);
      if (mode === "mine") return mineRow(record, selected.has(record.id), now);
      if (mode === "claimed") return claimedRow(record, sourcesFor(record));
      if (mode === "orders") return opsOrderRow(record, sourcesFor(record));
      return sourceRow(record, mode, now, mode === "pending" ? claimableMatches(record) : []);
    });
    const columnCount = { pool: 6, mine: 8, claimed: 8, pending: 9, expired: 9, orders: 8 };
    tableBody.innerHTML = rowMarkup.join("") || `<tr><td class="empty-state" colspan="${columnCount[mode]}">${emptyMessage}</td></tr>`;
  }

  function refreshClock() {
    const now = nowFor(state);
    const signature = state.sources.filter((source) => isPending(source, now)).map(({ id }) => id).join(",");
    const timeFilterChanged = view === "pool" && compiledFilters.remaining
      && recordsFor(now).map(({ source }) => source.id).join(",") !== matches.map(({ source }) => source.id).join(",");
    if (expirySignature !== signature || timeFilterChanged) render(now);
    for (const timer of recordList().querySelectorAll("[data-deadline]")) {
      const at = Number(timer.dataset.deadline);
      timer.textContent = countdown(at, now);
      timer.dataset.urgent = at - now <= HOUR;
    }
    for (const timer of document.querySelectorAll("[data-fulfillment-by]")) {
      const message = fulfillmentDeadlineText(Number(timer.dataset.fulfillmentBy), now, timer.dataset.fulfillmentAction);
      if (timer.textContent !== message) timer.textContent = message;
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
    actions.hidden = appMode && !selected.size;
    if (!appMode) {
      const all = byId("list-head").querySelector('[data-select="page"]');
      const visible = [...tableBody.querySelectorAll("[data-select]")];
      const checked = visible.filter((checkbox) => checkbox.checked).length;
      all.disabled = !visible.length;
      all.checked = visible.length > 0 && checked === visible.length;
      all.indeterminate = checked > 0 && checked < visible.length;
    }
    if (!actions.childElementCount) {
      actions.innerHTML = `<span id="selection-count" class="muted" role="status"></span>
        <button class="button button-secondary" data-action="batch-ship" type="button">批量发货</button>
        <button class="button button-secondary" data-action="batch-cancel" type="button">批量取消</button>`;
    }
    byId("selection-count").textContent = `已选 ${selected.size} 单`;
    for (const button of actions.querySelectorAll("button")) button.disabled = !selected.size;
  }

  byId("claim-records").addEventListener("change", (event) => {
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
    dialogTriggers.set(dialog, trigger);
    dialog.showModal();
  }

  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      const trigger = dialogTriggers.get(dialog);
      if (trigger) {
        dialogTriggers.delete(dialog);
        const replacement = trigger.dataset.action ? findAction(trigger.dataset.action, trigger.dataset.id) : null;
        const target = trigger.isConnected ? trigger : replacement;
        (target && !target.disabled ? target : byId("page-title")).focus({ preventScroll: true });
      }
      showOrderReminder();
    });
  }

  function renderPushPreference() {
    pushButton.setAttribute("aria-pressed", String(pushEnabled));
    if (!pushEnabled) pushNotice.hidden = true;
  }

  function unlockPushAudio() {
    if (!pushEnabled || !globalThis.AudioContext) return;
    try {
      pushAudio ??= new AudioContext();
      if (pushAudio.state !== "running") void pushAudio.resume().catch(() => {});
    } catch {
      // The visual notice remains available if the browser blocks audio.
    }
  }

  function togglePush() {
    pushEnabled = !pushEnabled;
    renderPushPreference();
    unlockPushAudio();
    try {
      localStorage.setItem(pushPreferenceKey, String(pushEnabled));
    } catch {
      // The current tab still honours the preference.
    }
    feedback(pushEnabled ? "已开启推送提醒。" : "已关闭推送提醒。");
  }

  function playPushSound() {
    if (pushAudio?.state !== "running") return;
    const time = pushAudio.currentTime;
    const tone = pushAudio.createOscillator();
    const volume = pushAudio.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(660, time);
    tone.frequency.setValueAtTime(880, time + 0.1);
    volume.gain.setValueAtTime(0.13, time);
    volume.gain.exponentialRampToValueAtTime(0.001, time + 0.27);
    tone.connect(volume).connect(pushAudio.destination);
    tone.addEventListener("ended", () => volume.disconnect(), { once: true });
    tone.start(time);
    tone.stop(time + 0.28);
  }

  function showPushNotice(title, message) {
    if (!pushEnabled || !isMerchantView()) return;
    byId("push-notice-title").textContent = title;
    byId("push-notice-message").textContent = message;
    pushNotice.hidden = false;
    clearTimeout(pushTimeout);
    pushTimeout = setTimeout(() => { pushNotice.hidden = true; }, 3000);
    playPushSound();
  }

  function simulateNewOrder() {
    if (!isMerchantView()) return;
    try {
      localStorage.setItem(newOrderPushKey, `${shop}:${newId()}`);
    } catch {
      // A browser without storage can still show the notice in this tab.
    }
    showPushNotice("新订单", "收到 1 笔新的待发货订单（演示）。");
  }

  function showOrderReminder(trigger, asPush = false) {
    const openDialog = document.querySelector("dialog[open]");
    if (!isMerchantView() || (!asPush && (document.hidden || (openDialog && openDialog !== reminderDialog)))) return;
    const offers = poolOrders(state, shop, nowFor(state));
    const previous = reminderHistory[shop];
    const seen = new Set(previous?.generation === state.generation ? previous.ids : []);
    const newOffers = offers.filter(({ source }) => !seen.has(source.id));
    if (!newOffers.length) return;

    reminderHistory[shop] = { generation: state.generation, ids: offers.map(({ source }) => source.id) };
    try {
      sessionStorage.setItem(reminderKey, JSON.stringify(reminderHistory));
    } catch {
      // Keep the reminder history in the current tab if session storage is unavailable.
    }
    if (asPush) {
      showPushNotice("新可抢订单", `本店有 ${newOffers.length} 笔新订单可抢。`);
      return;
    }

    const ids = new Set(reminderDialog.open ? reminderIds : []);
    newOffers.forEach(({ source }) => ids.add(source.id));
    const recent = offers.filter(({ source }) => ids.has(source.id))
      .sort((a, b) => b.source.addedAt - a.source.addedAt);
    reminderIds = recent.map(({ source }) => source.id);
    byId("order-reminder-count").textContent = recent.length;
    byId("order-reminder-list").innerHTML = reminderItems(recent.slice(0, 3));
    const more = byId("order-reminder-more");
    more.hidden = recent.length <= 3;
    more.textContent = more.hidden ? "" : `另有 ${recent.length - 3} 笔，请前往抢单池查看。`;
    if (!reminderDialog.open) {
      const active = document.activeElement === document.body ? pushButton : document.activeElement;
      showDialog(reminderDialog, trigger ?? active);
    }
  }

  async function simulatePush(trigger) {
    if (!isMerchantView()) return;
    const recipient = shop;
    trigger.disabled = true;
    try {
      const outcome = await changeState((current, now) => simulateOrderPush(current, recipient, now));
      if (outcome.source) {
        render();
        if (shop === recipient) showOrderReminder(undefined, true);
      } else {
        feedback("当前店铺暂无可模拟的同款订单。");
      }
    } catch {
      feedback("模拟 Push 暂未完成，请重试。", true);
    } finally {
      trigger.disabled = false;
    }
  }

  function openRemindedOrders() {
    const ids = new Set(reminderIds);
    dialogTriggers.delete(reminderDialog);
    reminderDialog.close();
    const poolRoute = appMode ? "#app-pool" : "#pool";
    if (location.hash !== poolRoute) history.pushState(null, "", poolRoute);
    renderRoute();
    const index = matches.findIndex(({ source }) => ids.has(source.id));
    if (index === -1) {
      byId("table-region").focus();
      return;
    }
    page = Math.floor(index / pageSize) + 1;
    render();
    findAction("claim", matches[index].source.id)?.focus();
  }

  function openDetails(title, content, trigger, mode) {
    detailsDialog.classList.toggle("sku-preview-dialog", mode === "preview");
    detailsDialog.classList.toggle("compare-dialog", mode === "compare");
    detailsDialog.classList.toggle("claimable-dialog", mode === "claimable-products");
    byId("details-heading").textContent = title;
    const body = byId("details-body");
    body.innerHTML = content;
    showDialog(detailsDialog, trigger);
    body.scrollTop = 0;
  }

  function openClaimableProducts(trigger, id) {
    const source = state.sources.find((record) => record.id === id);
    if (!source || !isPending(source, nowFor(state))) {
      render();
      feedback("这笔订单已不可抢。", true);
      return;
    }
    const matches = claimableMatches(source);
    openDetails("可抢单商品", `${claimableSourceSummary(source)}
      <p class="claimable-order-status" role="status" data-claimable-source="${id}"></p>
      ${claimableProductTable(source, matches)}`, trigger, "claimable-products");
    refreshClaimableStatuses(nowFor(state));
  }

  function refreshClaimableStatuses(now) {
    if (!detailsDialog.open) return;
    const notice = detailsDialog.querySelector("[data-claimable-source]");
    if (!notice) return;
    const source = state.sources.find((record) => record.id === notice.dataset.claimableSource);
    const orderStatus = !source ? "原单已移除" : source.claimId ? "原单已被抢" : source.expiresAt <= now ? "原单已过期" : "";
    if (notice.textContent !== orderStatus) notice.textContent = orderStatus;
    for (const badge of detailsDialog.querySelectorAll("[data-listing-status]")) {
      const active = isListingActive(state, badge.dataset.listingStatus);
      badge.classList.toggle("badge-active", active);
      badge.classList.toggle("badge-inactive", !active);
      const label = active ? "在售" : "已下架";
      if (badge.textContent !== label) badge.textContent = label;
    }
  }

  function openClaimableListingDetail(trigger, id) {
    const listing = merchantListings[id];
    if (!listing) return;
    byId("listing-details-heading").textContent = `${products[listing.product].name} · 商品详情`;
    const body = byId("listing-details-body");
    body.innerHTML = claimableListingDetails(listing);
    showDialog(listingDetailsDialog, trigger);
    body.scrollTop = 0;
  }

  function withPoolOffer(id, viewOffer) {
    const offer = recordsFor(nowFor(state)).find(({ source }) => source.id === id);
    if (offer) {
      viewOffer(offer);
    } else {
      render();
      feedback("这笔订单已不可抢。", true);
    }
  }

  function displayClaim(offer, sku) {
    const { source, listing } = offer;
    byId("claim-product").innerHTML = originalSkuSummary(offer)
      + poolFulfillmentDeadlines(source, nowFor(state));
    byId("claim-listing").textContent = `${products[listing.product].name} · 商品 ID ${listing.id}`;
    skuRows.innerHTML = skuChoices(listing, sku, offer.original.quantity);
  }

  function openClaim(offer, trigger) {
    currentForm = { sourceId: offer.source.id, version: offer.version, generation: state.generation, shop, id: newId() };
    phrase.value = "";
    byId("claim-error").textContent = "";
    byId("claim-demo-feedback").textContent = "";
    byId("claim-demo").open = false;
    byId("claim-options").disabled = false;
    submitButton.disabled = false;
    displayClaim(offer);
    showDialog(claimDialog, trigger);
    claimDialog.querySelector(".dialog-content").scrollTop = 0;
    skuRows.querySelector("input:enabled")?.focus({ preventScroll: true });
  }

  claimForm.addEventListener("input", () => {
    byId("claim-error").textContent = "";
  });

  claimForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitButton.disabled) return;
    submitButton.disabled = true;
    const request = {
      ...currentForm, sku: new FormData(claimForm).get("fulfillment-sku"), confirmation: phrase.value,
    };
    try {
      const outcome = await changeState((current, now) => submitClaim(current, request, now));
      render();
      if (currentForm.id !== request.id) return;
      if (outcome.order) {
        claimDialog.close();
        feedback(`接单成功，承接订单 ${outcome.order.number} 已进入「我的抢单」待发货。`);
        return;
      }
      byId("claim-error").textContent = outcome.error;
      if (outcome.code === "unavailable") {
        currentForm.unavailable = true;
        byId("claim-options").disabled = true;
        claimForm.querySelector('[data-action="close-dialog"]').focus();
      } else if (outcome.code === "sku") {
        skuRows.querySelector("input:enabled")?.focus();
      } else {
        if (outcome.offer) {
          currentForm.version = outcome.offer.version;
          displayClaim(outcome.offer, request.sku);
          phrase.value = "";
        }
        phrase.focus();
      }
    } catch {
      byId("claim-error").textContent = "接单暂未完成，请重试。";
    } finally {
      if (currentForm.id === request.id) submitButton.disabled = Boolean(currentForm.unavailable);
    }
  });

  function openAction(action, ids, trigger) {
    const batch = ids.length > 1;
    const label = {
      reset: "重置演示数据", ship: batch ? "批量发货" : "标记发货",
      cancel: batch ? "批量取消" : "取消订单", tracking: "修改单号",
    }[action];
    const editingTracking = action === "tracking";
    const previousNumber = editingTracking ? state.orders.find((order) => order.id === ids[0])?.shipping?.number : undefined;
    actionRequest = { action, ids, shop, generation: state.generation, previousNumber };
    byId("action-heading").textContent = label;
    byId("action-message").textContent = {
      reset: "将恢复示例订单、初始时间和可抢数量。当前浏览器中的演示操作记录将清除。",
      ship: `确认后，${ids.length} 笔待发货订单将标记为已发货，并生成模拟物流单号。`,
      cancel: `确认后，${ids.length} 笔待发货订单将进入模拟退款流程，已承接的原单不会回到抢单池。`,
      tracking: "请输入更新后的物流单号。",
    }[action];
    byId("action-error").textContent = "";
    byId("tracking-field").hidden = !editingTracking;
    trackingInput.value = previousNumber ?? "";
    actionButton.textContent = { reset: "确认重置", ship: "确认发货", cancel: "确认取消", tracking: "保存单号" }[action];
    actionButton.className = `button button-${action === "ship" || editingTracking ? "primary" : "danger"}`;
    showDialog(confirmDialog, trigger);
    if (editingTracking) {
      trackingInput.focus();
      trackingInput.select();
    }
  }

  trackingInput.addEventListener("input", () => {
    byId("action-error").textContent = "";
  });

  byId("action-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (actionButton.disabled) return;
    actionButton.disabled = true;
    const { action, ids, shop: owner, generation, previousNumber } = actionRequest;
    const trackingNumber = trackingInput.value;
    try {
      const outcome = await changeState((current, now) => {
        if (action === "reset") return { state: initialState() };
        if (current.generation !== generation) return { state: current, error: "演示数据已重置，请返回列表重选订单。" };
        if (action === "tracking") return updateTrackingNumber(current, ids[0], owner, trackingNumber, previousNumber);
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
        tracking: "已更新物流单号。",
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
      const { sourceId, generation, shop } = currentForm;
      const outcome = await changeState((current, now) => {
        if (current.generation !== generation) return { state: current, error: "演示数据已重置。" };
        const source = current.sources.find((record) => record.id === sourceId);
        if (!source || !isPending(source, now)) return { state: current, error: "这笔订单已不可抢。" };
        if (action === "compete") {
          return simulateCompetingClaim(current, { shop, sourceId, id: newId() }, now);
        }
        return { state: { ...current, offset: current.offset + source.expiresAt - now + 1000 } };
      });
      render();
      byId("claim-demo-feedback").textContent = outcome.error ?? (outcome.order
        ? `${shops[outcome.order.shop].name}已承接这笔订单。提交当前表单可查看校验结果。`
        : "已推进演示时间。提交当前表单可查看到期校验。");
    } catch {
      byId("claim-demo-feedback").textContent = "演示操作暂未完成，请重试。";
    } finally {
      trigger.disabled = false;
    }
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
    claim: (button, id) => withPoolOffer(id, (offer) => openClaim(offer, button)),
    "pool-detail": (button, id) => withPoolOffer(id, (offer) => openDetails("原订单详情", poolDetails(offer, nowFor(state)), button)),
    "compare-images": (button, id) => withPoolOffer(id, (offer) => openDetails("对比图片", comparisonDetails(offer), button, "compare")),
    "sku-preview": (button) => {
      const { product, sku } = button.dataset;
      openDetails(skus[sku].name, skuImagePreview(product, sku), button, "preview");
    },
    "claimed-detail": (button, id) => {
      const order = state.orders.find((record) => record.id === id);
      openDetails("承接订单详情", orderDetails(order, sourcesFor(order), isMerchantView() ? nowFor(state) : undefined), button);
    },
    "source-detail": (button, id) => {
      const source = state.sources.find((record) => record.id === id);
      openDetails("原订单详情", sourceDetails(source, nowFor(state)), button);
    },
    "claimable-products": openClaimableProducts,
    "claimable-listing-detail": openClaimableListingDetail,
    logistics: (button, id) => {
      const order = state.orders.find((record) => record.id === id);
      const { number, carrier, shippedAt } = order.shipping;
      const progress = order.status === "signed" ? "已签收" : "运输中";
      openDetails("物流详情", detailsList([["承接订单号", order.number], ["物流单号", escapeText(number)], ["承运商", carrier], ["物流状态", progress]])
        + `<section class="detail-section"><h3>模拟物流轨迹</h3><ul class="tracking-list">
        <li>${progress}${sub(stamp(shippedAt + (order.status === "signed" ? 2 * HOUR : 0)))}</li>
        <li>已揽收${sub(stamp(shippedAt))}</li></ul></section>`, button);
    },
    ship: (button, id) => openAction("ship", [id], button),
    "receive-push": togglePush,
    "simulate-new-order": simulateNewOrder,
    "simulate-push": simulatePush,
    "open-reminded-orders": openRemindedOrders,
    tracking: (button, id) => openAction("tracking", [id], button),
    cancel: (button, id) => openAction("cancel", [id], button),
    "batch-ship": (button) => openAction("ship", [...selected], button),
    "batch-cancel": (button) => openAction("cancel", [...selected], button),
    "close-dialog": (button) => button.closest("dialog").close(),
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
    if (event.isTrusted && isMerchantView()) unlockPushAudio();
    const button = event.target.closest("button[data-action]");
    if (!button || button.disabled) return;
    try {
      await actions[button.dataset.action](button, button.dataset.id);
    } catch {
      feedback("操作暂未完成，请重试。", true);
    }
  });

  renderRoute();
  showOrderReminder();
  setInterval(refreshClock, 1000);
})();
