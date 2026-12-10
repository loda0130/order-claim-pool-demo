(() => {
  "use strict";

  const loopback = location.protocol === "http:" && ["localhost", "127.0.0.1"].includes(location.hostname);
  const publicDocs = !loopback && ["http:", "https:"].includes(location.protocol) && globalThis.PublicProjectDocuments;
  if (!loopback && !publicDocs && location.protocol !== "file:") return;

  const disk = globalThis.MeetingNotesFile;
  const slots = [...document.querySelectorAll("[data-meeting-notes]")];
  if (!disk || !slots.length) return;

  const endpoint = new URL("../__meeting-notes", document.currentScript.src);
  const startLocalMessage = "请在项目目录运行 node serve.mjs，再从本地服务打开页面，读写项目会议纪要。";
  const clock = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "medium" });
  const drafts = new Map();
  const edits = new Map();
  const cancellations = new Map();
  const expanded = new Set();
  let records = [];
  let busy = false;
  let warningAttached = false;
  let confirmDelete;

  const dialog = document.createElement("dialog");
  dialog.className = "mn-dialog";
  dialog.setAttribute("aria-labelledby", "mn-title");
  dialog.innerHTML = `
    <header class="mn-header">
      <h2 id="mn-title">会议纪要</h2>
      <button type="button" class="button button-text" data-mn-action="close" aria-label="关闭会议纪要">关闭</button>
    </header>
    <div class="mn-scroll" hidden>
      ${publicDocs ? '<p class="mn-view-note">只读 · 内容来自公开仓库已推送的版本。</p>' : ""}
      <section class="mn-group" aria-labelledby="mn-action-title">
        <h3 id="mn-action-title">Codex 修改事项</h3>
        <ol id="mn-list" class="mn-list" role="list" aria-labelledby="mn-action-title"></ol>
        ${loopback ? '<button id="mn-add" type="button" class="button button-text" data-mn-action="add" title="Enter 移到下一条，Shift + Enter 在同一条内换行">＋ 新增修改事项</button>' : ""}
      </section>
      <section class="mn-group" aria-labelledby="mn-memo-title">
        <h3 id="mn-memo-title">业务备忘</h3>
        <ol id="mn-memos" class="mn-list" role="list" aria-labelledby="mn-memo-title"></ol>
        ${loopback ? '<button id="mn-add-memo" type="button" class="button button-text" data-mn-action="add-memo" title="Enter 移到下一条，Shift + Enter 在同一条内换行">＋ 新增业务备忘</button>' : ""}
      </section>
      ${loopback ? '<button type="button" class="button button-text" data-mn-action="undo-delete" hidden>撤销删除</button>' : ""}
    </div>
    ${loopback ? `<div class="mn-confirm" id="mn-confirm" role="group" aria-label="确认删除" hidden>
      <p>删除这一条？关闭保存后，它会移出清单，历史仍留在文件中。</p>
      <div class="mn-actions">
        <button type="button" class="button button-secondary" data-mn-action="dismiss">返回</button>
        <button type="button" class="button button-danger" data-mn-action="confirm">删除</button>
      </div>
    </div>` : ""}
    <footer class="mn-footer" hidden>
      <p id="mn-message" class="mn-message" role="status" aria-live="polite"></p>
    </footer>
  `;
  document.body.append(dialog);

  const byId = (id) => dialog.querySelector(`#mn-${id}`);
  const actionButton = (action) => dialog.querySelector(`[data-mn-action="${action}"]`);
  const editor = dialog.querySelector(".mn-scroll");
  const taskList = byId("list");
  const memoList = byId("memos");
  const entries = slots.map((slot) => {
    const button = document.createElement("button");
    button.className = "button button-secondary mn-entry";
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    button.innerHTML = `
      <svg class="mn-icon" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 2.5h7l3 3v12H5z M12 2.5v4h3 M8 10h4 M8 13h4"/>
      </svg>
      <span>会议纪要</span><span class="mn-count" hidden></span>
    `;
    button.addEventListener("click", () => {
      editor.hidden = true;
      dialog.showModal();
      if (!loopback && !publicDocs) {
        report(startLocalMessage, "warning");
        return;
      }
      void run(loadRecords);
    });
    slot.append(button);
    return button;
  });

  function localDate(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, "0")).join("-");
  }

  function isDirty() {
    return Boolean(cancellations.size || edits.size || [...drafts.values()].some((entry) => entry.opinion.trim()));
  }

  function warnBeforeUnload(event) {
    event.preventDefault();
    event.returnValue = "";
  }

  function syncDirty() {
    const dirty = isDirty();
    if (dirty && !warningAttached) window.addEventListener("beforeunload", warnBeforeUnload);
    if (!dirty && warningAttached) window.removeEventListener("beforeunload", warnBeforeUnload);
    warningAttached = dirty;
  }

  function report(text, tone = "") {
    const message = byId("message");
    message.className = tone ? `mn-message mn-${tone}` : "mn-message";
    message.textContent = text;
    message.parentElement.hidden = !text;
  }

  function makeText(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  }

  function rowButton(label, action, id, className = "button-text") {
    const button = makeText("button", `button ${className}`, label);
    button.type = "button";
    button.dataset.mnAction = action;
    button.dataset.mnId = id;
    return button;
  }

  function newDraft(isMemo, opinion = "", parentId) {
    const now = new Date();
    const entry = { id: disk.createId(now), opinion };
    if (isMemo) entry.kind = "memo";
    else Object.assign(entry, { page: "", priority: "", status: "待处理", acceptance: "", history: "", taskId: "" });
    if (opinion.trim()) Object.assign(entry, { date: localDate(now), time: now.toISOString() });
    if (parentId) entry.parentId = parentId;
    drafts.set(entry.id, entry);
    return entry;
  }

  function fillDetails(details, entry) {
    const fields = [
      ["记录 ID", entry.time ? entry.id : "填写后显示"],
      ["会议日期", entry.date || "—"],
      ["记录时间", entry.time ? clock.format(new Date(entry.time)) : "—"],
    ];
    if (!disk.isMemo(entry)) fields.push(
      ["实际完成时间", entry.completedAt ? clock.format(new Date(entry.completedAt)) :
        entry.status === "已完成" ? "未记录" : "—"],
      ["状态", entry.status === "已完成" ? "已处理" : entry.status],
      ["来源纪要编号", entry.parentId],
      ["验收要求", entry.acceptance],
      ["处理记录", entry.history],
      ["关联任务", entry.taskId],
    );
    details.replaceChildren(...fields.filter(([, value]) => value).flatMap(([label, value]) =>
      [makeText("dt", "", label), makeText("dd", "", value)]));
  }

  function makeOpinionEditor(entry, index, isMemo, locked) {
    const input = document.createElement("textarea");
    input.className = "mn-opinion";
    input.rows = 1;
    input.placeholder = isMemo ? "例如开发依赖、上线前的业务准备" : "输入需要 Codex 修改的事项";
    input.value = locked ? entry.opinion : edits.get(entry.id)?.opinion ?? entry.opinion;
    input.toggleAttribute("data-mn-locked", locked);
    input.readOnly = busy || locked;
    input.setAttribute("aria-label", `第 ${index + 1} 条${isMemo ? "业务备忘" : "修改意见"}`);
    return input;
  }

  function makeRow(entry, index) {
    const isMemo = disk.isMemo(entry);
    const locked = disk.requiresFollowUp(entry);
    const row = makeText("li", "mn-row", "");
    row.dataset.mnId = entry.id;
    const main = makeText("div", "mn-row-main", "");
    const number = makeText("span", "mn-number", String(index + 1));
    number.setAttribute("aria-hidden", "true");
    main.append(number);
    if (!isMemo) {
      const state = makeText("span", "mn-state", "");
      const complete = entry.status === "已完成";
      state.dataset.mnState = complete ? "complete" : "pending";
      state.setAttribute("role", "img");
      state.setAttribute("aria-label", complete ? "已处理" : "待处理");
      state.title = complete ? "已处理" : entry.status;
      main.append(state);
    }
    const opinion = loopback ? makeOpinionEditor(entry, index, isMemo, locked)
      : makeText("p", "mn-opinion mn-opinion-readonly", entry.opinion);
    const actions = makeText("div", "mn-row-actions", "");
    const details = makeText("dl", "mn-details", "");
    details.id = `mn-details-${entry.id}`;
    details.hidden = !expanded.has(entry.id);
    if (!details.hidden) fillDetails(details, entry);
    const toggle = rowButton(details.hidden ? "查看详情" : "收起详情", "details", entry.id);
    toggle.setAttribute("aria-controls", details.id);
    toggle.setAttribute("aria-expanded", String(!details.hidden));
    actions.append(toggle);
    if (loopback) {
      const remove = rowButton("删除", "delete", entry.id, "button-delete");
      remove.setAttribute("aria-label", `删除第 ${index + 1} 条${isMemo ? "业务备忘" : "修改事项"}`);
      if (locked) actions.append(rowButton("追加修改", "append", entry.id));
      actions.append(remove);
    }
    main.append(opinion, actions);
    row.append(main, details);
    return row;
  }

  function resizeOpinion(input) {
    if (!dialog.open || editor.hidden) return;
    input.style.height = "0px";
    input.style.height = `${input.scrollHeight}px`;
  }

  function focusOpinion(list, id) {
    const row = id ? [...list.children].find((item) => item.dataset.mnId === id) : list.firstElementChild;
    (row?.querySelector("textarea") ?? byId(list === memoList ? "add-memo" : "add")).focus();
  }

  function render() {
    const visible = records.filter((entry) => !disk.isDeleted(entry) && !cancellations.has(entry.id));
    const rows = [...visible, ...drafts.values()];
    for (const list of [taskList, memoList]) {
      const isMemo = list === memoList;
      const group = rows.filter((entry) => disk.isMemo(entry) === isMemo);
      if (!group.length && loopback) group.push(newDraft(isMemo));
      list.replaceChildren(...(group.length ? group.map(makeRow) : [makeText("li", "mn-empty", isMemo ? "暂无业务备忘" : "暂无修改事项")]));
      list.querySelectorAll("textarea").forEach(resizeOpinion);
    }
    const pending = visible.filter((entry) => !disk.isMemo(entry) && entry.status === "待处理").length;
    for (const button of entries) {
      const badge = button.querySelector(".mn-count");
      badge.hidden = !pending;
      badge.textContent = pending ? String(pending) : "";
      button.setAttribute("aria-label", pending ? `会议纪要，${pending} 条待处理` : "会议纪要");
    }
    if (loopback) actionButton("undo-delete").hidden = !cancellations.size;
    syncDirty();
  }

  function findRecord(id) {
    return drafts.get(id) ?? records.find((entry) => entry.id === id);
  }

  function updateOpinion(input) {
    if (input.readOnly) return;
    const row = input.closest(".mn-row");
    const { mnId: id } = row.dataset;
    const opinion = input.value;
    const entry = findRecord(id);
    if (drafts.has(id)) {
      if (!entry.time && opinion.trim()) {
        const now = new Date();
        Object.assign(entry, { date: localDate(now), time: now.toISOString() });
        const details = row.querySelector(".mn-details");
        if (!details.hidden) fillDetails(details, entry);
      }
      entry.opinion = opinion;
    } else if (entry.opinion === opinion) {
      edits.delete(id);
    } else {
      edits.set(id, { id, expectedOpinion: entry.opinion, opinion });
    }
    resizeOpinion(input);
    syncDirty();
  }

  function appendDraftRow(list, draft) {
    const row = makeRow(draft, list.children.length);
    list.append(row);
    const input = row.querySelector("textarea");
    resizeOpinion(input);
    input.focus();
    syncDirty();
  }

  function addRow(list) {
    const last = list.lastElementChild;
    const lastInput = last?.querySelector("textarea");
    if (lastInput && drafts.has(last.dataset.mnId) && !lastInput.value.trim()) {
      lastInput.focus();
      return;
    }
    appendDraftRow(list, newDraft(list === memoList));
  }

  function appendFollowUp(id) {
    const parent = findRecord(id);
    if (!parent || !disk.requiresFollowUp(parent)) return;
    const opinion = edits.get(id)?.opinion ?? parent.opinion;
    edits.delete(id);
    appendDraftRow(taskList, newDraft(false, opinion, id));
    report("");
  }

  function removeRow(row) {
    const list = row.parentElement;
    const { mnId: id } = row.dataset;
    const next = row.nextElementSibling?.dataset.mnId || row.previousElementSibling?.dataset.mnId;
    if (!drafts.delete(id)) {
      cancellations.set(id, { expected: findRecord(id), time: new Date().toISOString() });
    }
    expanded.delete(id);
    render();
    focusOpinion(list, next);
  }

  function dismissConfirm(restoreFocus = true) {
    if (restoreFocus) confirmDelete?.focus();
    confirmDelete = undefined;
    byId("confirm").hidden = true;
  }

  function saveChanges() {
    const changed = [...edits.values()].filter((entry) => !cancellations.has(entry.id));
    const empty = changed.find((entry) => !entry.opinion.trim());
    if (empty) {
      const list = disk.isMemo(findRecord(empty.id)) ? memoList : taskList;
      report("已有记录的内容为空。请填写内容，或删除这一条。", "warning");
      focusOpinion(list, empty.id);
      return null;
    }
    return {
      drafts: [...drafts.values()].filter((entry) => entry.opinion.trim()),
      cancellations: [...cancellations.values()],
      edits: changed,
    };
  }

  async function requestNotes(changes) {
    const response = await fetch(endpoint, {
      cache: "no-store",
      mode: "same-origin",
      ...(changes && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) }),
    });
    if (!response.headers.get("content-type")?.includes("application/json")) throw new Error(startLocalMessage);
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error || "项目纪要暂时无法访问。");
      error.lockedRecord = result.lockedRecord;
      throw error;
    }
    return result;
  }

  async function loadRecords() {
    report("正在读取项目纪要…");
    try {
      const result = publicDocs ? disk.parse(await publicDocs.read("MEETING_NOTES.md")) : await requestNotes();
      records = result.records;
      editor.hidden = false;
      render();
      report(result.warnings.join(" "), "warning");
      if (loopback) focusOpinion(taskList);
    } catch (error) {
      report(`读取失败。${publicDocs ? "暂时无法读取公开仓库的会议纪要，请稍后重试。" :
        error.message === "Failed to fetch" ? startLocalMessage : error.message}`, "error");
    }
  }

  function closeDialog() {
    if (loopback) dismissConfirm(false);
    expanded.clear();
    drafts.clear();
    dialog.close();
    report("");
    syncDirty();
  }

  async function requestClose() {
    if (!loopback || !isDirty()) {
      closeDialog();
      return;
    }
    const changes = saveChanges();
    if (!changes) return;
    try {
      const result = await requestNotes(changes);
      records = result.records;
      edits.clear();
      cancellations.clear();
      closeDialog();
      render();
    } catch (error) {
      if (error.lockedRecord) {
        const { id } = error.lockedRecord;
        records = records.map((entry) => entry.id === id ? error.lockedRecord : entry);
        render();
        [...taskList.children].find((row) => row.dataset.mnId === id)
          ?.querySelector('[data-mn-action="append"]')?.focus();
      }
      report(`改动尚未写入 specs/MEETING_NOTES.md，仍保留在当前页。${error.message}`, "error");
    }
  }

  async function run(operation) {
    busy = true;
    dialog.setAttribute("aria-busy", "true");
    editor.querySelectorAll("textarea").forEach((input) => { input.readOnly = true; });
    try {
      await operation();
    } finally {
      busy = false;
      dialog.removeAttribute("aria-busy");
      editor.querySelectorAll("textarea").forEach((input) => {
        input.readOnly = input.hasAttribute("data-mn-locked");
      });
    }
  }

  if (loopback) editor.addEventListener("input", (event) => updateOpinion(event.target));
  if (loopback) editor.addEventListener("keydown", (event) => {
    if (!event.target.matches("textarea:not([readonly])") || event.key !== "Enter" || event.shiftKey ||
      event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (busy || confirmDelete) return;
    const row = event.target.closest(".mn-row");
    const next = row.nextElementSibling;
    if (next && !event.ctrlKey && !event.metaKey) next.querySelector("textarea").focus();
    else addRow(row.parentElement);
  });
  window.addEventListener("resize", () => editor.querySelectorAll("textarea").forEach(resizeOpinion));

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (busy) return;
    if (confirmDelete) dismissConfirm();
    else void run(requestClose);
  });

  dialog.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mn-action]");
    if (!button || busy) return;
    const { mnAction: action, mnId: id } = button.dataset;
    if (!loopback && action !== "close" && action !== "details") return;
    if (confirmDelete && !["confirm", "dismiss", "close"].includes(action)) return;
    switch (action) {
      case "close":
        if (confirmDelete) dismissConfirm();
        else void run(requestClose);
        break;
      case "add": addRow(taskList); break;
      case "add-memo": addRow(memoList); break;
      case "append": appendFollowUp(id); break;
      case "details": {
        const details = button.closest(".mn-row").querySelector(".mn-details");
        if (details.hidden) {
          fillDetails(details, findRecord(id));
          expanded.add(id);
        } else {
          details.replaceChildren();
          expanded.delete(id);
        }
        details.hidden = !details.hidden;
        button.textContent = details.hidden ? "查看详情" : "收起详情";
        button.setAttribute("aria-expanded", String(!details.hidden));
        break;
      }
      case "delete":
        if (drafts.has(id)) removeRow(button.closest(".mn-row"));
        else {
          confirmDelete = button;
          byId("confirm").hidden = false;
          actionButton("dismiss").focus();
        }
        break;
      case "dismiss": dismissConfirm(); break;
      case "confirm": {
        const row = confirmDelete?.closest(".mn-row");
        dismissConfirm(false);
        if (row) removeRow(row);
        break;
      }
      case "undo-delete": {
        const restoredId = [...cancellations.keys()].at(-1);
        cancellations.delete(restoredId);
        render();
        focusOpinion(disk.isMemo(findRecord(restoredId)) ? memoList : taskList, restoredId);
        break;
      }
    }
  });
})();
