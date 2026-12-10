(() => {
  "use strict";

  const version = "<!-- pm-meeting-notes:v1 -->";
  const marker = "<!-- pm-meeting-note -->";
  const blankMarkdown = [
    version,
    "",
    "# 会议纪要",
    "",
    "本文件记录需求评审意见、处理进度与业务备忘。请在项目页面添加纪要，或按以下格式维护现有记录。",
    "",
    "每条纪要使用独立的二级标题（记录编号）和带标记的 JSON 代码块。请保留编号、字段及记录边界，正文中的多行文本以 JSON 字符串存储。",
    "",
  ].join("\n");
  const statuses = Object.freeze(["待处理", "处理中", "待确认", "已完成", "已取消"]);
  const commonFields = ["id", "date", "time", "opinion"];
  const actionFields = ["page", "priority", "acceptance"];
  const actionStringFields = [...actionFields, "status", "history", "taskId"];
  const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/;
  const jsonFence = "```";
  const backtick = jsonFence[0];

  function createId(now = new Date()) {
    const uuid = globalThis.crypto.randomUUID?.();
    const random = uuid ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
      (value) => value.toString(16).padStart(2, "0")).join("");
    return ["MN", now.toISOString().replace(/[-:.]/g, ""), random].join("-");
  }

  function isTimestamp(value) {
    return typeof value === "string" && utcPattern.test(value) && Number.isFinite(Date.parse(value));
  }

  function isMemo(record) {
    return record.kind === "memo";
  }

  function isDeleted(record) {
    return isMemo(record) ? Boolean(record.deletedAt) : record.status === "已取消";
  }

  function requiresFollowUp(record) {
    return !isMemo(record) && (record.status === "已完成" || record.status === "处理中");
  }

  function isRecord(record) {
    if (!record || typeof record !== "object" || Array.isArray(record) ||
      !commonFields.every((field) => typeof record[field] === "string") ||
      !idPattern.test(record.id) || !datePattern.test(record.date) ||
      !isTimestamp(record.time) || !record.opinion.trim()) return false;
    if (isMemo(record)) return !Object.hasOwn(record, "deletedAt") || isTimestamp(record.deletedAt);
    return actionStringFields.every((field) => typeof record[field] === "string") &&
      ["", "普通", "重要"].includes(record.priority) && statuses.includes(record.status) &&
      (!Object.hasOwn(record, "completedAt") || isTimestamp(record.completedAt)) &&
      (!Object.hasOwn(record, "parentId") || (typeof record.parentId === "string" &&
        idPattern.test(record.parentId) && record.parentId !== record.id));
  }

  function parseRecord(text) {
    try {
      const record = JSON.parse(text);
      return isRecord(record) ? record : null;
    } catch {
      return null;
    }
  }

  function openFence(line) {
    const character = /^ {0,3}(\S)/.exec(line)?.[1];
    if (character !== "~" && character !== backtick) return "";
    const source = line.replace(/^ {0,3}/, "");
    let length = 0;
    while (source[length] === character) length += 1;
    if (length < 3 || (character === backtick && source.slice(length).includes(backtick))) return "";
    return source.slice(0, length);
  }

  function closesFence(line, fence) {
    if (!/^ {0,3}\S/.test(line)) return false;
    const trimmed = line.replace(/^ {0,3}|[ \t]+$/g, "");
    return trimmed.startsWith(fence) && [...trimmed].every((character) => character === fence[0]);
  }

  function htmlBlockEnd(line) {
    const start = line.replace(/^ {0,3}/, "");
    if (start.startsWith("<!--")) return /-->/;
    if (start.startsWith("<?")) return /\?>/;
    if (start.startsWith("<![CDATA[")) return /\]\]>/;
    if (/^<![A-Z]/.test(start)) return />/;
    const tag = /^<(script|pre|style|textarea)(?=[\s>]|$)/i.exec(start)?.[1];
    return tag ? new RegExp("</" + tag + ">", "i") : null;
  }

  function scan(markdown) {
    const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
    const entries = new Map();
    const warnings = [];
    let fence = "";
    let htmlEnd = null;

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (fence) {
        if (closesFence(line, fence)) fence = "";
        continue;
      }
      if (htmlEnd) {
        if (htmlEnd.test(line)) htmlEnd = null;
        continue;
      }
      if (line.startsWith("<!-- pm-meeting-notes:") && line.trimEnd() !== version) {
        warnings.push("纪要文件的版本标记不受支持。");
      }
      if (line.trimEnd() !== marker) {
        fence = openFence(line);
        htmlEnd = htmlBlockEnd(line);
        if (htmlEnd?.test(line)) htmlEnd = null;
        continue;
      }

      if (lines[index + 1]?.trimEnd() !== jsonFence + "json") {
        warnings.push("第 " + (index + 1) + " 行的纪要缺少 JSON 代码块。");
        continue;
      }
      const bodyStart = index + 2;
      let bodyEnd = bodyStart;
      while (bodyEnd < lines.length && !closesFence(lines[bodyEnd], jsonFence)) bodyEnd += 1;
      if (bodyEnd === lines.length) {
        warnings.push("第 " + (index + 1) + " 行的纪要 JSON 代码块未关闭。");
        break;
      }
      let headingIndex = index - 1;
      while (headingIndex >= 0 && !lines[headingIndex].trim()) headingIndex -= 1;
      const record = parseRecord(lines.slice(bodyStart, bodyEnd).join("\n"));
      if (!record || lines[headingIndex]?.trimEnd() !== "## " + record.id) {
        warnings.push("第 " + (index + 1) + " 行的纪要字段无效，或标题与编号不匹配。");
      } else if (entries.has(record.id)) {
        warnings.push("纪要编号重复：" + record.id);
      } else {
        entries.set(record.id, { record, bodyStart, bodyEnd });
      }
      index = bodyEnd;
    }

    if (fence || htmlEnd) warnings.push("文件存在未关闭的 Markdown 代码块或 HTML 内容。");
    return { lines, entries, warnings };
  }

  function parse(markdown) {
    const { entries, warnings } = scan(markdown);
    return { records: Array.from(entries.values(), ({ record }) => record), warnings };
  }

  function canonical(record) {
    return JSON.stringify(record, (_key, value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return value;
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
    });
  }

  function format(record) {
    return ["## " + record.id, "", marker, jsonFence + "json",
      JSON.stringify(record, null, 2), jsonFence].join("\n");
  }

  function appendHistory(history, event) {
    return history ? history + "\n" + event : event;
  }

  function cancelRecord(record, time) {
    if (isDeleted(record)) return record;
    if (isMemo(record)) return { ...record, deletedAt: time };
    const event = time + " · 在页面取消（原状态：" + record.status + "）。";
    return { ...record, status: "已取消", history: appendHistory(record.history, event) };
  }

  function merge(markdown, drafts, cancellations = [], edits = []) {
    const { lines, entries, warnings } = scan(markdown.trim() ? markdown : blankMarkdown);
    if (warnings.length) throw new Error("纪要文件需要检查后再保存。" + warnings[0]);

    const replacements = new Map();
    for (const { expected, time } of cancellations) {
      if (!isRecord(expected) || !isTimestamp(time)) throw new Error("待取消纪要的信息不完整。");
      const entry = entries.get(expected.id);
      const cancelled = cancelRecord(expected, time);
      if (entry && canonical(entry.record) === canonical(cancelled)) continue;
      if (!entry || canonical(entry.record) !== canonical(expected)) {
        throw new Error("纪要 " + expected.id + " 已在文件中变化。请重新读取文件后取消。");
      }
      entry.record = cancelled;
      replacements.set(entry.bodyStart, entry);
    }

    for (const { id, expectedOpinion, opinion } of edits) {
      if (typeof id !== "string" || !idPattern.test(id) || typeof expectedOpinion !== "string" ||
          typeof opinion !== "string" || !opinion.trim()) {
        throw new Error("待修改纪要的信息不完整。");
      }
      const entry = entries.get(id);
      const current = entry?.record;
      if (current && !isDeleted(current) && current.opinion === opinion) continue;
      if (current && requiresFollowUp(current)) {
        const error = new Error(`该纪要当前为「${current.status}」，请使用「追加修改」继续。`);
        error.lockedRecord = current;
        throw error;
      }
      if (!current || isDeleted(current) || current.opinion !== expectedOpinion) {
        throw new Error("纪要 " + id + " 的意见已在文件中变化。请重新读取文件后修改。");
      }
      entry.record = { ...current, opinion };
      if (!isMemo(current) && current.status === "待确认") {
        entry.record.status = "待处理";
        entry.record.history = appendHistory(current.history,
          `${new Date().toISOString()} · 用户补充意见（待确认 → 待处理）。`);
      }
      replacements.set(entry.bodyStart, entry);
    }

    const additions = [];
    for (const draft of drafts) {
      if (!isRecord(draft)) throw new Error("待保存的纪要信息不完整。");
      const existing = entries.get(draft.id)?.record;
      if (existing) {
        const fields = isMemo(draft) ? commonFields : [...commonFields, ...actionFields, "parentId"];
        if (isMemo(existing) !== isMemo(draft) || !fields.every((field) => existing[field] === draft[field])) {
          throw new Error("纪要编号 " + draft.id + " 已存在且内容不同。请重新读取文件。");
        }
        continue;
      }
      if (!isMemo(draft) && draft.parentId) {
        const parent = entries.get(draft.parentId)?.record;
        if (!parent || isMemo(parent)) throw new Error("追加修改的来源纪要不存在。");
      }
      additions.push(format(draft));
      entries.set(draft.id, { record: draft });
    }

    for (const item of [...replacements.values()].sort((first, second) => second.bodyStart - first.bodyStart)) {
      lines.splice(item.bodyStart, item.bodyEnd - item.bodyStart,
        ...JSON.stringify(item.record, null, 2).split("\n"));
    }
    let merged = lines.join("\n");
    if (additions.length) {
      const separator = merged.endsWith("\n\n") ? "" : merged.endsWith("\n") ? "\n" : "\n\n";
      merged += separator + additions.join("\n\n") + "\n";
    }
    return { markdown: merged, records: Array.from(entries.values(), ({ record }) => record), warnings };
  }

  globalThis.MeetingNotesFile = Object.freeze({
    blankMarkdown, statuses, createId, isMemo, isDeleted, requiresFollowUp, parse, merge,
  });
})();
