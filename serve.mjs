import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import { lstat, mkdir, mkdtemp, open, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "./docs/ui/meeting-notes-file.js";

const { blankMarkdown, parse, merge } = globalThis.MeetingNotesFile;
const root = fileURLToPath(new URL(".", import.meta.url));
const projectId = createHash("sha256").update(realpathSync(root)).digest("hex");
const docs = join(root, "docs");
const specs = join(root, "specs");
const temporary = join(root, ".tmp");
const notesPath = join(specs, "MEETING_NOTES.md");
const notesRoute = "/__meeting-notes";
const contextPath = join(specs, "PRD_CONTEXT.md");
const prdPath = join(specs, "PRD.md");
const prdRoute = "/__prd";
const imageRoute = "/__prd-image/";
const references = join(specs, "references");
const imageDirectory = join(references, "prd-images");
const imageName = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(?:png|jpg|webp)$/;
const host = "127.0.0.1";
const maxRequestBytes = 512 * 1024;
const maxImageBytes = 4 * 1024 * 1024;
const maxImageCount = 5;
const maxEncodedImageBytes = Math.ceil(maxImageBytes / 3) * 4;
const maxPrdRequestBytes = maxRequestBytes * 6 + maxImageCount * (maxEncodedImageBytes + 256);
const decoder = new TextDecoder("utf-8", { fatal: true });
const mimeTypes = new Map(Object.entries({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
}));
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};
const privateHeaders = { "Cross-Origin-Resource-Policy": "same-origin" };

class RequestError extends Error {
  constructor(status, message, lockedRecord) {
    super(message);
    this.status = status;
    this.lockedRecord = lockedRecord;
  }
}

function send(response, status, mime, body, extras = {}) {
  response.writeHead(status, { ...headers, "Content-Type": mime, ...extras });
  response.end(body);
}

function json(response, status, body) {
  send(response, status, "application/json; charset=utf-8", JSON.stringify(body), privateHeaders);
}

async function readMarkdown(path, missing = "") {
  const name = basename(path);
  try {
    if (!(await lstat(specs)).isDirectory()) throw new RequestError(409, "项目的 specs 路径必须是普通目录。");
    const entry = await lstat(path);
    if (!entry.isFile()) throw new RequestError(409, `specs/${name} 必须是普通文件。`);
    const bytes = await readFile(path);
    try {
      return { bytes, markdown: decoder.decode(bytes), mode: entry.mode & 0o777 };
    } catch {
      throw new RequestError(422, `${name} 含无效的 UTF-8 字符。请转换为 UTF-8 后重试。`);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { bytes: null, markdown: missing, mode: 0o600 };
  }
}

async function replaceMarkdown(path, before, markdown, changedMessage) {
  await mkdir(temporary, { recursive: true });
  if (!(await lstat(temporary)).isDirectory()) {
    throw new RequestError(409, "项目的 .tmp 路径必须是普通目录。");
  }
  const stage = await mkdtemp(join(temporary, "markdown-"));
  const stagedFile = join(stage, basename(path));
  try {
    await writeFile(stagedFile, markdown, { encoding: "utf-8", flag: "wx", mode: before.mode });
    await mkdir(specs, { recursive: true });
    const current = await readMarkdown(path);
    if (before.bytes ? !current.bytes?.equals(before.bytes) : current.bytes !== null) {
      throw new RequestError(409, changedMessage);
    }
    await rename(stagedFile, path);
  } finally {
    // A failed cleanup should not turn a completed replacement into a failed save.
    await rm(stagedFile, { force: true }).catch(() => {});
    await rmdir(stage).catch(() => {});
  }
}

let queuedWrite = Promise.resolve();

function saveNotes({ drafts, cancellations, edits }) {
  const write = queuedWrite.then(async () => {
    const before = await readMarkdown(notesPath, blankMarkdown);
    let result;
    try {
      result = merge(before.markdown, drafts, cancellations, edits);
    } catch (error) {
      throw new RequestError(409, error.message, error.lockedRecord);
    }
    if (result.markdown !== before.markdown) {
      await replaceMarkdown(notesPath, before, result.markdown, "纪要文件在保存期间有更新，请重试。");
    }
    return { records: result.records, warnings: result.warnings };
  });
  queuedWrite = write.catch(() => {});
  return write;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNewDraft(draft) {
  if (!isObject(draft) || Object.hasOwn(draft, "completedAt") || Object.hasOwn(draft, "deletedAt")) return false;
  if (draft.kind === "memo") {
    return ["status", "history", "taskId"].every((field) => !Object.hasOwn(draft, field));
  }
  return draft.status === "待处理" && draft.history === "" && draft.taskId === "";
}

async function readJson(request, limit, subject) {
  const mime = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (mime !== "application/json") throw new RequestError(415, `请以 JSON 提交${subject}。`);
  if (Number(request.headers["content-length"]) > limit) {
    throw new RequestError(413, `单次提交的${subject}过大。`);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes <= limit) chunks.push(chunk);
  }
  if (bytes > limit) throw new RequestError(413, `单次提交的${subject}过大。`);
  try {
    return JSON.parse(decoder.decode(Buffer.concat(chunks)));
  } catch {
    throw new RequestError(400, `${subject}无法读取为 UTF-8 JSON。`);
  }
}

async function readChanges(request) {
  const changes = await readJson(request, maxRequestBytes, "纪要改动");
  if (!isObject(changes) || Object.keys(changes).length !== 3 ||
      !["drafts", "cancellations", "edits"].every((field) => Array.isArray(changes[field])) ||
      !changes.drafts.every(isNewDraft) || !changes.cancellations.every(isObject) || !changes.edits.every(isObject)) {
    throw new RequestError(400, "纪要改动的字段不正确。");
  }
  return changes;
}

function requireLocalDocument(request, origin, label) {
  const requestOrigin = request.headers.origin;
  const site = request.headers["sec-fetch-site"];
  if ((requestOrigin && requestOrigin !== origin) || (site && !["none", "same-origin"].includes(site))) {
    throw new RequestError(403, `只允许当前本地工作台访问${label}。`);
  }
  if (request.method === "POST" && requestOrigin !== origin) {
    throw new RequestError(403, `只允许当前本地工作台保存${label}。`);
  }
}

async function notesRequest(request, response, origin) {
  requireLocalDocument(request, origin, "会议纪要");
  if (request.method === "GET") {
    json(response, 200, parse((await readMarkdown(notesPath, blankMarkdown)).markdown));
  } else if (request.method === "POST") {
    json(response, 200, await saveNotes(await readChanges(request)));
  } else {
    response.setHeader("Allow", "GET, POST");
    throw new RequestError(405, "此请求方式不可用。");
  }
}

function revisionOf(bytes) {
  return createHash("sha256").update(root).update("\0").update(bytes ?? "").digest("hex");
}

function matchesRaster(name, bytes) {
  switch (extname(name)) {
    case ".png": return bytes.subarray(0, 8).equals(pngSignature);
    case ".jpg": return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case ".webp": return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    default: return false;
  }
}

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function readPrdChanges(request) {
  const changes = await readJson(request, maxPrdRequestBytes, "说明 PRD 改动");
  if (!isObject(changes) || Object.keys(changes).length !== 3 ||
      typeof changes.context !== "string" || typeof changes.revision !== "string" ||
      !/^[a-f0-9]{64}$/.test(changes.revision) || !Array.isArray(changes.images)) {
    throw new RequestError(400, "说明 PRD 改动的字段不正确。");
  }

  const context = changes.context.replace(/\r\n?/g, "\n");
  if (Buffer.byteLength(context) > maxRequestBytes) throw new RequestError(413, "需求背景最多可保存 512 KiB。");
  if (changes.images.length > maxImageCount) throw new RequestError(413, "单次最多保存 5 张截图。");

  const linkedImages = new Set(Array.from(
    context.matchAll(/!\[(?:[^\]\\\n]|\\.)*\]\(references\/prd-images\/([^\s)]+)\)/g),
    (match) => match[1],
  ));
  const images = new Map();
  for (const image of changes.images) {
    if (!isObject(image) || Object.keys(image).length !== 2 || typeof image.name !== "string" ||
        !imageName.test(image.name) || !linkedImages.has(image.name) || images.has(image.name) ||
        typeof image.data !== "string") {
      throw new RequestError(400, "只接受在背景说明中引用的有效截图。");
    }
    if (image.data.length > maxEncodedImageBytes) throw new RequestError(413, "单张截图不得超过 4 MiB。");
    const bytes = Buffer.from(image.data, "base64");
    if (bytes.length > maxImageBytes) throw new RequestError(413, "单张截图不得超过 4 MiB。");
    if (bytes.toString("base64") !== image.data || !matchesRaster(image.name, bytes)) {
      throw new RequestError(422, "截图内容不是有效的 PNG、JPG 或 WebP。");
    }
    images.set(image.name, bytes);
  }
  return { context, revision: changes.revision, images };
}

async function checkImageDirectory(create = false) {
  for (const path of [specs, references, imageDirectory]) {
    if (create) await mkdir(path, { recursive: true });
    if (!(await lstat(path)).isDirectory()) throw new RequestError(409, "截图必须放在项目内的普通目录中。");
  }
}

async function readImage(path) {
  const entry = await lstat(path);
  if (!entry.isFile() || entry.size > maxImageBytes) throw new RequestError(404, "截图不存在。");
  return readFile(path);
}

async function writeImage(name, bytes, created) {
  const path = join(imageDirectory, name);
  let file;
  try {
    file = await open(path, "wx", 0o600);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if ((await readImage(path)).equals(bytes)) return;
    throw new RequestError(409, "已有同名截图，内容未覆盖。");
  }
  created.push(path);
  try {
    await file.writeFile(bytes);
  } finally {
    await file.close();
  }
}

let queuedPrdWrite = Promise.resolve();

function savePrd({ context, revision, images }) {
  const write = queuedPrdWrite.then(async () => {
    const before = await readMarkdown(contextPath);
    const changed = context !== before.markdown;
    const currentRevision = revisionOf(before.bytes);
    if (changed && revision !== currentRevision) {
      throw new RequestError(409, "背景说明文件已更新。当前草稿已保留，请核对文件后重新整理内容。");
    }

    const created = [];
    try {
      if (images.size) {
        await checkImageDirectory(true);
        for (const [name, bytes] of images) await writeImage(name, bytes, created);
      }
      if (changed) {
        await replaceMarkdown(contextPath, before, context, "背景说明文件在保存期间有更新，请重试。");
      }
    } catch (error) {
      await Promise.allSettled(created.map((path) => rm(path, { force: true })));
      throw error;
    }
    return { revision: changed ? revisionOf(context) : currentRevision };
  });
  queuedPrdWrite = write.catch(() => {});
  return write;
}

async function prdRequest(request, response, origin) {
  requireLocalDocument(request, origin, "说明 PRD");
  if (request.method === "GET") {
    const [context, prd] = await Promise.all([readMarkdown(contextPath), readMarkdown(prdPath)]);
    json(response, 200, { context: context.markdown, prd: prd.markdown, revision: revisionOf(context.bytes) });
  } else if (request.method === "POST") {
    json(response, 200, await savePrd(await readPrdChanges(request)));
  } else {
    response.setHeader("Allow", "GET, POST");
    throw new RequestError(405, "此请求方式不可用。");
  }
}

async function imageRequest(request, response, origin, name) {
  requireLocalDocument(request, origin, "说明 PRD 截图");
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    throw new RequestError(405, "此请求方式不可用。");
  }
  if (!imageName.test(name)) throw new RequestError(404, "截图不存在。");
  try {
    await checkImageDirectory();
    const bytes = await readImage(join(imageDirectory, name));
    if (!matchesRaster(name, bytes)) throw new RequestError(404, "截图不存在。");
    send(response, 200, mimeTypes.get(extname(name)), request.method === "HEAD" ? undefined : bytes, privateHeaders);
  } catch (error) {
    if (error.code === "ENOENT") throw new RequestError(404, "截图不存在。");
    throw error;
  }
}

async function staticFile(pathname) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    throw new RequestError(400, "页面路径无效。");
  }
  const parts = path === "/" ? ["index.html"] : path.slice(1).split("/");
  const mime = mimeTypes.get(extname(parts.at(-1)).toLowerCase());
  if (!path.startsWith("/") || !mime || parts.some((part) => !part || part.startsWith(".") || /[\\:\x00-\x1f]/.test(part))) {
    throw new RequestError(404, "页面或资源不存在。");
  }
  try {
    let file = docs;
    for (const part of parts) {
      if (!(await lstat(file)).isDirectory()) throw new RequestError(404, "页面或资源不存在。");
      file = join(file, part);
    }
    if (!(await lstat(file)).isFile()) throw new RequestError(404, "页面或资源不存在。");
    return { file, mime };
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") throw new RequestError(404, "页面或资源不存在。");
    throw error;
  }
}

const server = createServer({ requestTimeout: 15000, headersTimeout: 5000 }, async (request, response) => {
  try {
    const port = server.address().port;
    const allowedHosts = [host, "localhost"].map((address) => port === 80 ? address : `${address}:${port}`);
    if (!allowedHosts.includes(request.headers.host)) throw new RequestError(403, "只允许从本机地址访问工作台。");
    const pathname = request.url.split("?", 1)[0];
    const origin = `http://${request.headers.host}`;
    if (pathname === "/__demo-health") {
      requireLocalDocument(request, origin, "本地工作台状态");
      if (request.method !== "HEAD") {
        response.setHeader("Allow", "HEAD");
        throw new RequestError(405, "此请求方式不可用。");
      }
      send(response, 204, "text/plain", undefined, { ...privateHeaders, "X-Demo-Project": projectId });
      return;
    }
    if (pathname === notesRoute) {
      await notesRequest(request, response, origin);
      return;
    }
    if (pathname === prdRoute) {
      await prdRequest(request, response, origin);
      return;
    }
    if (pathname.startsWith(imageRoute)) {
      await imageRequest(request, response, origin, pathname.slice(imageRoute.length));
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      throw new RequestError(405, "此请求方式不可用。");
    }
    const { file, mime } = await staticFile(pathname);
    send(response, 200, mime, request.method === "HEAD" ? undefined : await readFile(file));
  } catch (error) {
    if (response.destroyed) return;
    const status = error instanceof RequestError ? error.status : 500;
    json(response, status, {
      error: status === 500 ? "无法读取或保存项目文件，请检查文件权限后重试。" : error.message,
      lockedRecord: status === 409 ? error.lockedRecord : undefined,
    });
  }
});

const portArg = process.argv[2] ?? "4173";
const port = Number(portArg);
if (!/^\d+$/.test(portArg) || port > 65535 || process.argv.length > 3) {
  console.error("用法：node serve.mjs [端口]");
  process.exitCode = 1;
} else {
  server.on("error", (error) => {
    if (process.connected) process.send({ type: "demo-error", code: error.code }, () => {});
    if (error.code !== "EADDRINUSE" || !process.connected) {
      console.error(error.code === "EADDRINUSE" ? `端口 ${port} 已占用，可用 node serve.mjs 指定其他端口。` : error.message);
    }
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    const listeningPort = server.address().port;
    console.log(`本地工作台  http://${host}:${listeningPort}/`);
    if (process.connected) {
      process.once("disconnect", () => {
        server.close();
        server.closeAllConnections?.();
      });
      process.send({ type: "demo-ready", port: listeningPort }, () => {});
    }
  });
}
