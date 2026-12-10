import { fork, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL(".", import.meta.url)));
const service = join(root, "serve.mjs");
const projectId = createHash("sha256").update(root).digest("hex");
const defaultPort = 4173;
const preferredPorts = Array.from({ length: 32 }, (_, index) => defaultPort + index);
const address = (port) => `http://127.0.0.1:${port}/`;
let child;
let stopping = false;

function stop() {
  stopping = true;
  child?.kill();
}

function startService(port) {
  child = fork(service, [String(port)], { cwd: root, execArgv: [], stdio: ["ignore", "inherit", "inherit", "ipc"] });
  const instance = child;
  const stopped = new Promise((resolve) => instance.once("close", resolve));
  const ready = new Promise((resolve) => {
    const timeout = setTimeout(() => {
      instance.kill();
      finish({ code: "TIMEOUT" });
    }, 10000);

    function finish(result) {
      clearTimeout(timeout);
      resolve(result);
    }

    instance.on("message", (message) => {
      if (message.type === "demo-ready") finish({ port: message.port });
      if (message.type === "demo-error") finish({ code: message.code });
    });
    instance.once("error", (error) => finish({ code: error.code }));
    instance.once("close", () => finish({ code: "EARLY_EXIT" }));
  });
  return { ready, stopped };
}

async function matchesProject(port) {
  try {
    const response = await fetch(new URL("__demo-health", address(port)), {
      method: "HEAD", redirect: "error", signal: AbortSignal.timeout(700),
    });
    return response.status === 204 && response.headers.get("x-demo-project") === projectId;
  } catch {
    return false;
  }
}

function openBrowser(url) {
  const command = process.platform === "win32" ? "rundll32.exe" : "/usr/bin/open";
  const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  if (!["win32", "darwin"].includes(process.platform)) {
    console.log(`请在浏览器中打开 ${url}`);
    return;
  }
  return new Promise((resolve) => {
    const browser = spawn(command, args, { stdio: "ignore", windowsHide: true });
    browser.once("error", () => {
      console.error(`无法自动打开浏览器，请手动访问 ${url}`);
      resolve();
    });
    browser.once("close", (code) => {
      if (code) console.error(`无法自动打开浏览器，请手动访问 ${url}`);
      resolve();
    });
  });
}

async function launch() {
  if (Number(process.versions.node.split(".")[0]) < 18) throw new Error("需要 Node.js 18 或更高版本。");
  if (!statSync(service, { throwIfNoEntry: false })?.isFile()) throw new Error("项目缺少 serve.mjs，请检查模板文件。");
  const running = await Promise.all(preferredPorts.map(matchesProject));
  if (stopping) return;
  const existing = preferredPorts[running.indexOf(true)];
  if (existing) return reuse(existing);

  for (const port of [...preferredPorts, 0]) {
    if (stopping) return;
    const instance = startService(port);
    const result = await instance.ready;
    if (result.port && !stopping) {
      const url = address(result.port);
      console.log(`项目  ${basename(root)}\n访问地址  ${url}\n停止服务  在此窗口按 Ctrl+C`);
      await openBrowser(url);
      await instance.stopped;
      if (!stopping) throw new Error("本地服务已退出，请检查上方信息。");
      return;
    }

    await instance.stopped;
    child = undefined;
    if (stopping) return;
    if (result.code !== "EADDRINUSE") throw new Error(`本地工作台启动失败（${result.code}）。`);
    if (await matchesProject(port)) {
      if (stopping) return;
      return reuse(port);
    }
  }
}

function reuse(port) {
  const url = address(port);
  console.log(`项目  ${basename(root)}\n访问地址  ${url}\n已复用本项目服务。在原启动窗口按 Ctrl+C 停止服务。`);
  return openBrowser(url);
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  await launch();
} catch (error) {
  stop();
  console.error(error.message);
  process.exitCode = 1;
}
