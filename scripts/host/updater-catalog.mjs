// bin/systemd-update.mjs
import { spawn as spawn2 } from "node:child_process";
import { once } from "node:events";
import { readFile as readFile2, readdir, readlink as readlink2, rename as rename2, rm as rm2, symlink as symlink2, writeFile as writeFile2 } from "node:fs/promises";
import { join as join2 } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { findGreenRelease } from "./green-release.mjs";

// src/server/auto-update.ts
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readlink, rename, rm, symlink, writeFile } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { dirname, join } from "node:path";
var AUTO_UPDATE_OWNER = "LukaszZAtos";
var AUTO_UPDATE_REPO = "mcp-aio";
var AUTO_UPDATE_MAX_ATTEMPTS = 3;
var GITHUB_API = "https://api.github.com";
var GITHUB_CODELOAD = "https://codeload.github.com";
var SHA_RE = /^[0-9a-f]{40}$/;
var BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
function parseBoolean(raw) {
  const value = raw?.trim().toLowerCase();
  return value === "1" || value === "true";
}
function parseIntervalHours(raw) {
  const value = Number.parseFloat(raw?.trim() ?? "");
  if (!Number.isFinite(value) || value <= 0) return 12;
  return Math.min(24 * 30, Math.max(1 / 60, value));
}
function readAutoUpdateConfig(env = process.env, home) {
  const rawBranch = env.AGENT_ENV_AUTO_UPDATE_BRANCH?.trim();
  return {
    enabled: parseBoolean(env.AGENT_ENV_AUTO_UPDATE),
    intervalHours: parseIntervalHours(env.AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS),
    branch: rawBranch && BRANCH_RE.test(rawBranch) && !rawBranch.includes("..") ? rawBranch : "main",
    dir: env.AGENT_ENV_AUTO_UPDATE_DIR?.trim() || join(home, "auto-update")
  };
}
function emptyAutoUpdateState() {
  return {
    version: 1,
    lastCheckAt: null,
    lastResult: "idle",
    reason: null,
    foundSha: null,
    currentSha: null,
    previousSha: null,
    pendingSha: null,
    lastSuccessSha: null,
    failedSha: null,
    failedAttempts: 0,
    retryAfterAt: null,
    nextCheckAt: null,
    updatedAt: null
  };
}
function redactAutoUpdateText(text, env = process.env) {
  let out = String(text ?? "");
  for (const [key, value] of Object.entries(env)) {
    if (!value || value.length < 6) continue;
    if (!/(TOKEN|SECRET|KEY|PASSWORD|PASSCODE|CREDENTIAL|AUTH)/i.test(key)) continue;
    out = out.split(value).join("[REDACTED]");
  }
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+/g, "[REDACTED]");
  out = out.replace(/\b(?:aenv|trc)_[A-Za-z0-9_]+/g, "[REDACTED]");
  out = out.replace(/\b(?:sk|pk)-[A-Za-z0-9_-]{8,}/g, "[REDACTED]");
  out = out.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  out = out.replace(/([?&](?:token|key|secret|password|access_token)=)[^&\s]+/gi, "$1[REDACTED]");
  return out.slice(0, 600);
}
function isState(value) {
  if (!value || typeof value !== "object") return false;
  const record = value;
  return record.version === 1 && typeof record.lastResult === "string" && typeof record.failedAttempts === "number";
}
async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}
`, { mode: 384 });
  await rename(temp, path);
}
async function resolveFreePort() {
  return await new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port2 = typeof address === "object" && address ? address.port : 0;
      server.close(() => port2 ? resolve(port2) : reject(new Error("no free port")));
    });
  });
}
function updateCommandError(stderr) {
  const lines = stderr.split(/\r?\n/).filter((line) => line.trim() && !/^npm (?:notice\b|(?:error|ERR!) A complete log of this run)/i.test(line));
  const codes = lines.filter((line) => /^npm (?:error|ERR!) (?:code|errno|syscall) /i.test(line));
  // The tail of a Node stack is often just closing braces and a version.
  const causes = lines.filter(line => /^\s*(?:(?:\w*Error|Caused by)(?: \[\w+\])?:|code: ['"][A-Z_]+['"])/.test(line))
  if (causes.length) return redactAutoUpdateText([...codes.slice(0, 3), ...causes.slice(0, 3)].join(' | '))
  const details = lines.filter((line) => !codes.includes(line));
  return redactAutoUpdateText([...codes.slice(0, 3), ...details.slice(-3)].join(" | "));
}
async function defaultRunCommand(command, args, cwd) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      timeout: 6e5,
      env: { PATH: process.env.PATH, HOME: cwd, npm_config_cache: join(cwd, ".npm-build-cache"), npm_config_maxsockets: "8", npm_config_fetch_timeout: "90000", npm_config_update_notifier: "false" },
      stdio: ["ignore", "ignore", "pipe"]
    });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-16384);
    });
    child.once("error", (error) => reject(new Error(`${command} failed to start: ${error.message}`)));
    child.once("close", (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      const tail = updateCommandError(stderr);
      reject(new Error(`${command} ${args.join(" ")} exited ${code ?? signal ?? "unknown"}${tail ? `: ${tail}` : ""}`));
    });
  });
}
async function defaultExtractTarball(archive, destination) {
  await mkdir(destination, { recursive: true });
  await defaultRunCommand("tar", ["-xzf", archive, "-C", destination, "--strip-components=1"], destination);
}
async function defaultHealthCheck(context, timeoutMs) {
  const entry = join(context.versionDir, "console", "dist-server", "server.mjs");
  if (!existsSync(entry)) throw new Error("built server entry is missing");
  const child = spawn(process.execPath, ["--enable-source-maps", "--max-old-space-size=192", "dist-server/server.mjs"], {
    cwd: join(context.versionDir, "console"),
    env: {
      PATH: process.env.PATH,
      HOME: context.home,
      AGENT_ENV_WORKSPACE_DIR: context.home,
      AGENT_ENV_BIND_HOST: "127.0.0.1",
      NODE_ENV: "production",
      PORT: String(context.port),
      AGENT_ENV_HOME: context.home,
      AGENT_ENV_AUTO_UPDATE: "0"
    },
    stdio: ["ignore", "ignore", "pipe"]
  });
  let stderr = "";
  child.stderr?.on("data", (chunk) => {
    stderr = (stderr + chunk.toString("utf8")).slice(-1e3);
  });
  let exited = null;
  child.once("exit", (code, signal) => {
    exited = { code, signal };
  });
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      const exitNow = exited;
      if (exitNow) {
        throw new Error(`new server exited before health check (${exitNow.code ?? exitNow.signal ?? "unknown"})${stderr ? `: ${redactAutoUpdateText(stderr)}` : ""}`);
      }
      try {
        const response = await fetch(`http://127.0.0.1:${context.port}/api/health`, { signal: AbortSignal.timeout(2e3) });
        if (response.ok) {
          const body = await response.json();
          if (body.ok === true) return;
        }
      } catch {
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("new server did not answer /api/health in time");
  } finally {
    if (!exited) {
      child.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 3e3);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}
var AutoUpdateManager = class {
  constructor(home, options = {}) {
    this.scheduler = null;
    this.timer = null;
    this.running = null;
    const envConfig = readAutoUpdateConfig(options.env ?? process.env, home);
    this.config = { ...envConfig, ...options.config ?? {} };
    this.deps = {
      ...options,
      fetch: options.fetch ?? globalThis.fetch,
      runCommand: options.runCommand ?? defaultRunCommand,
      extractTarball: options.extractTarball ?? defaultExtractTarball,
      now: options.now ?? (() => Date.now()),
      log: options.log ?? ((line) => process.stderr.write(`${line}
`)),
      freePort: options.freePort ?? resolveFreePort
    };
  }
  get statePath() {
    return join(this.config.dir, "state.json");
  }
  get currentLink() {
    return join(this.config.dir, "current");
  }
  setRestartHandler(handler) {
    this.restartHandler = handler;
  }
  async loadState() {
    try {
      const parsed = JSON.parse(await readFile(this.statePath, "utf8"));
      if (isState(parsed)) return { ...emptyAutoUpdateState(), ...parsed };
    } catch {
    }
    return emptyAutoUpdateState();
  }
  async saveState(state) {
    await mkdir(this.config.dir, { recursive: true, mode: 448 });
    await writeJsonAtomic(this.statePath, state);
  }
  async snapshot() {
    const { version: _version, ...state } = await this.loadState();
    return {
      enabled: this.config.enabled,
      intervalHours: this.config.intervalHours,
      branch: this.config.branch,
      dir: this.config.dir,
      state: {
        ...state,
        reason: state.reason ? redactAutoUpdateText(state.reason) : null
      }
    };
  }
  async readCurrentSha() {
    try {
      const target = await readlink(this.currentLink);
      const match = /(?:^|\/)([0-9a-f]{40})\/?$/.exec(target);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  }
  async pointCurrentTo(sha) {
    await mkdir(join(this.config.dir, "versions"), { recursive: true });
    const temp = join(this.config.dir, `.current-${randomBytes(6).toString("hex")}`);
    await symlink(`versions/${sha}`, temp);
    await rename(temp, this.currentLink);
  }
  async rollbackLink(sha) {
    if (sha && SHA_RE.test(sha) && existsSync(join(this.config.dir, "versions", sha))) {
      await this.pointCurrentTo(sha);
    } else {
      await rm(this.currentLink, { force: true });
    }
  }
  intervalMs() {
    return Math.round(this.config.intervalHours * 36e5);
  }
  logSafe(prefix, text) {
    this.deps.log(`${prefix} ${redactAutoUpdateText(text)}`);
  }
  async fetchOriginSha() {
    const url = `${GITHUB_API}/repos/${AUTO_UPDATE_OWNER}/${AUTO_UPDATE_REPO}/commits/${encodeURIComponent(this.config.branch)}`;
    const response = await this.deps.fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "mcp-aio-auto-update"
      },
      signal: AbortSignal.timeout(2e4)
    });
    if (!response.ok) throw new Error(`GitHub commit check answered ${response.status}`);
    const body = await response.json();
    if (typeof body.sha !== "string" || !SHA_RE.test(body.sha)) {
      throw new Error("GitHub commit check returned no valid SHA");
    }
    return body.sha;
  }
  async installDependencies(cwd, args) {
    try {
      await this.deps.runCommand('npm', args, cwd)
    } catch (error) {
      // Retry only transport failures, reusing verified tarballs from this staging directory.
      if (!(error instanceof Error) ||
          !/npm (?:error|ERR!) code (?:ECONNRESET|ETIMEDOUT|EAI_AGAIN|ERR_SOCKET_TIMEOUT)\b/i.test(error.message)) throw error
      await this.deps.runCommand('npm', [
        ...args, '--prefer-offline', '--maxsockets=2', '--fetch-timeout=90000',
      ], cwd)
    }
  }

  async downloadAndPrepare(sha) {
    if (!SHA_RE.test(sha)) throw new Error("refusing invalid SHA");
    const versionsDir = join(this.config.dir, "versions");
    const tempDir = join(this.config.dir, "tmp");
    const versionDir = join(versionsDir, sha);
    const archive = join(tempDir, `${sha}.tgz`);
    await mkdir(versionsDir, { recursive: true, mode: 448 });
    await mkdir(tempDir, { recursive: true, mode: 448 });
    await rm(versionDir, { recursive: true, force: true });
    await rm(archive, { force: true });
    const url = `${GITHUB_CODELOAD}/${AUTO_UPDATE_OWNER}/${AUTO_UPDATE_REPO}/tar.gz/${sha}`;
    const response = await this.deps.fetch(url, {
      headers: { "User-Agent": "mcp-aio-auto-update" },
      signal: AbortSignal.timeout(3e5)
    });
    if (!response.ok) throw new Error(`tarball download answered ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0) throw new Error("tarball download was empty");
    await writeFile(archive, bytes, { mode: 384 });
    const staging = join(tempDir, `${sha}-src`);
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });
    try {
      await this.deps.extractTarball(archive, staging);
      const packageJson = join(staging, "console", "package.json");
      const rootPackageJson = join(staging, "package.json");
      if (!existsSync(packageJson) || !existsSync(rootPackageJson)) {
        throw new Error("downloaded archive is not the mcp-aio repository");
      }
      await this.deps.prepareSource?.(staging);
      const consoleDir = join(staging, "console");
      await this.installDependencies(consoleDir, ["ci", "--include=dev", "--no-audit", "--no-fund"]);
      await this.deps.runCommand("npm", ["run", "build"], consoleDir);
      await rm(join(consoleDir, ".npm-build-cache"), { recursive: true, force: true });
      if (!existsSync(join(staging, "console", "dist-server", "server.mjs"))) {
        throw new Error("build finished without console/dist-server/server.mjs");
      }
      await rename(staging, versionDir);
      return versionDir;
    } finally {
      await rm(archive, { force: true });
      await rm(staging, { recursive: true, force: true });
    }
  }
  async verifyVersion(sha, versionDir) {
    const home = await mkdtemp(join(this.config.dir, "tmp", "probe-"));
    try {
      const probe = { versionDir, port: await this.deps.freePort(), home };
      if (this.deps.healthCheck) await this.deps.healthCheck(probe);
      else await defaultHealthCheck(probe, this.deps.healthTimeoutMs ?? 6e4);
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 4 });
    }
  }
  /**
   * One check-and-update pass. Returns the new state; never throws for an
   * expected remote/build failure, because the failure is recorded instead.
   */
  checkOnce() {
    if (!this.running) {
      this.running = this.performCheck().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }
  async performCheck() {
    const state = await this.loadState();
    if (!this.config.enabled) return state;
    const now = this.deps.now();
    const nowIso = new Date(now).toISOString();
    state.lastCheckAt = nowIso;
    state.updatedAt = nowIso;
    state.nextCheckAt = new Date(now + this.intervalMs()).toISOString();
    let sha;
    try {
      sha = await this.fetchOriginSha();
    } catch (error) {
      state.lastResult = "failure";
      state.reason = redactAutoUpdateText(`github check failed: ${error instanceof Error ? error.message : String(error)}`);
      await this.saveState(state);
      this.logSafe("[auto-update]", state.reason);
      return state;
    }
    state.foundSha = sha;
    const active2 = await this.readCurrentSha();
    if (active2) state.currentSha = active2;
    if (sha === state.currentSha) {
      state.lastResult = "idle";
      state.reason = "up_to_date";
      await this.saveState(state);
      return state;
    }
    if (state.failedSha === sha && state.failedAttempts >= AUTO_UPDATE_MAX_ATTEMPTS) {
      state.lastResult = "failure";
      state.reason = "attempt_limit_reached";
      await this.saveState(state);
      return state;
    }
    if (state.failedSha === sha && state.retryAfterAt && now < Date.parse(state.retryAfterAt)) {
      state.lastResult = "idle";
      state.reason = "backoff";
      await this.saveState(state);
      return state;
    }
    const previousSha = await this.readCurrentSha() ?? state.currentSha;
    const previousAssetsSha = state.previousSha;
    let switched = false;
    let stage = "download";
    try {
      const versionDir = await this.downloadAndPrepare(sha);
      stage = "health";
      await this.verifyVersion(sha, versionDir);
      stage = "switch";
      await this.pointCurrentTo(sha);
      switched = true;
      state.pendingSha = sha;
      state.previousSha = previousSha;
      state.currentSha = previousSha;
      await this.saveState(state);
      stage = "restart";
      const handler = this.deps.restart ?? this.restartHandler;
      if (!handler) throw new Error("no restart handler is registered");
      await handler({ versionDir, sha, previousSha });
      state.currentSha = sha;
      state.lastSuccessSha = sha;
      state.previousSha = previousSha;
      state.pendingSha = null;
      state.lastResult = "success";
      state.reason = "updated";
      state.failedSha = null;
      state.failedAttempts = 0;
      state.retryAfterAt = null;
      state.updatedAt = new Date(this.deps.now()).toISOString();
      await this.saveState(state);
      this.logSafe("[auto-update]", `updated to ${sha}`);
      return state;
    } catch (error) {
      if (switched) await this.rollbackLink(previousSha);
      if (stage === "health" && sha !== previousSha) {
        await rm(join(this.config.dir, "versions", sha), { recursive: true, force: true, maxRetries: 3 }).catch(() => {
        });
      }
      const reason = redactAutoUpdateText(`${stage} failed: ${error instanceof Error ? error.message : String(error)}`);
      const previousFailedSha = state.failedSha;
      const previousFailedAttempts = state.failedAttempts;
      state.currentSha = switched ? previousSha : previousSha ?? state.currentSha;
      state.previousSha = previousAssetsSha;
      state.pendingSha = null;
      state.lastResult = "rollback";
      state.reason = reason;
      state.failedSha = sha;
      state.failedAttempts = previousFailedSha === sha ? previousFailedAttempts + 1 : 1;
      state.retryAfterAt = new Date(this.deps.now() + this.intervalMs()).toISOString();
      state.nextCheckAt = state.retryAfterAt;
      state.updatedAt = new Date(this.deps.now()).toISOString();
      await this.saveState(state);
      this.logSafe("[auto-update]", reason);
      return state;
    }
  }
  /**
   * Called after the HTTP server is listening. A pending update becomes the
   * recorded current version only after the new process actually boots.
   */
  async markBooted() {
    if (!existsSync(this.statePath)) return;
    const state = await this.loadState();
    if (!state.pendingSha) return;
    const active2 = await this.readCurrentSha();
    if (active2 !== state.pendingSha) return;
    state.currentSha = state.pendingSha;
    state.lastSuccessSha = state.pendingSha;
    state.previousSha = state.previousSha;
    state.pendingSha = null;
    state.lastResult = "success";
    state.reason = "updated";
    state.failedSha = null;
    state.failedAttempts = 0;
    state.retryAfterAt = null;
    state.updatedAt = new Date(this.deps.now()).toISOString();
    await this.saveState(state);
  }
  start() {
    if (!this.config.enabled || this.scheduler) return;
    const generation = /* @__PURE__ */ Symbol();
    this.scheduler = generation;
    const schedule = (delayMs) => {
      if (this.scheduler !== generation) return;
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.checkOnce().then((state) => {
          const remaining = Date.parse(state.nextCheckAt ?? "") - this.deps.now();
          schedule(remaining > 0 ? Math.min(remaining, this.intervalMs()) : this.intervalMs());
        }).catch((error) => {
          this.logSafe("[auto-update]", `scheduler error: ${error instanceof Error ? error.message : String(error)}`);
          schedule(this.intervalMs());
        });
      }, Math.max(0, delayMs));
      this.timer.unref?.();
    };
    void this.loadState().then((state) => {
      const remaining = Date.parse(state.nextCheckAt ?? "") - this.deps.now();
      schedule(Math.min(remaining > 0 ? remaining : this.deps.initialDelayMs ?? 6e4, this.intervalMs()));
    });
  }
  stop() {
    this.scheduler = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
};

// bin/systemd-update.mjs
var dir = process.env.AGENT_ENV_AUTO_UPDATE_DIR;
if (!dir?.startsWith("/")) throw new Error("An absolute AGENT_ENV_AUTO_UPDATE_DIR is required");
var versions = join2(dir, "versions");
var link = join2(dir, "current");
var valid = (sha) => /^[0-9a-f]{40}$/.test(sha);
var port = Number(process.env.PORT);
var bootstrap = process.argv[2] === "--bootstrap";
var active;
var stopping = false;
async function prepareSource(root) {
  const file = join2(root, "console/server.ts");
  const source = await readFile2(file, "utf8");
  const listen = "httpServer.listen(port, '0.0.0.0',";
  const managed = "    void autoUpdate.markBooted()";
  if (!source.includes(managed) || !source.includes("    autoUpdate.start()")) throw new Error("Review upstream scheduler before upgrading");
  const patched = source.replace(listen, "httpServer.listen(port, '127.0.0.1',").replace("listening on http://0.0.0.0:", "listening on http://127.0.0.1:").replace(/    void autoUpdate\.markBooted\(\)[\s\S]*?    autoUpdate\.start\(\)/, "    // The supervisor owns activation and scheduling.");
  if (!patched.includes("httpServer.listen(port, '127.0.0.1',") && !patched.includes("httpServer.listen(port, bindHost,")) throw new Error("Review upstream listener before upgrading");
  if (patched.includes("autoUpdate.start()")) throw new Error("Cannot isolate the scheduler");
  await writeFile2(file, patched);
  const guard = join2(root, "console/agent-env-mcp-server/src/irreversible/guard.ts");
  const original = await readFile2(guard, "utf8");
  if (original.includes("        hint: grantHint(action),")) {
    await writeFile2(guard, original.replace(
      "        hint: grantHint(action),",
      "        hint: 'Ask the operator to grant consent for this action before retrying. Use dryRun to preview without execution.',"
    ));
  }
}
async function stopChild() {
  const child = active;
  active = void 0;
  if (!child || child.exitCode !== null || child.signalCode) return;
  const ended = once(child, "exit");
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 1e4);
  try {
    await ended;
  } finally {
    clearTimeout(timer);
  }
}
async function boot(sha) {
  if (!valid(sha) || stopping) throw new Error("Invalid release or service stopping");
  const cwd = join2(versions, sha, "console");
  const child = spawn2(process.execPath, ["dist-server/server.mjs"], {
    cwd,
    stdio: "inherit",
    env: { ...process.env, AGENT_ENV_BIND_HOST: "127.0.0.1" }
  });
  let ready = false;
  active = child;
  child.once("exit", () => {
    if (ready && active === child && !stopping) process.exit(1);
  });
  await once(child, "spawn");
  const deadline = Date.now() + 9e4;
  while (Date.now() < deadline && !stopping && child.exitCode === null && !child.signalCode) {
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/api/health", { signal: AbortSignal.timeout(2e3) });
      if (response.ok && (await response.json()).ok === true && child.exitCode === null && !child.signalCode) {
        ready = true;
        console.log("[supervisor] healthy", sha);
        return;
      }
    } catch {
    }
    await sleep(350);
  }
  await stopChild();
  throw new Error("New release did not become healthy");
}
async function prune(keep) {
  for (const sha of await readdir(versions)) {
    if (valid(sha) && !keep.includes(sha)) await rm2(join2(versions, sha), { recursive: true, force: true, maxRetries: 3 });
  }
}
var manager = new AutoUpdateManager(dir, {
  prepareSource,
  healthTimeoutMs: 9e4,
  async restart({ sha, previousSha }) {
    if (bootstrap) return;
    await stopChild();
    try {
      await boot(sha);
    } catch (error) {
      if (!stopping) await boot(previousSha).catch(() => process.exit(1));
      throw error;
    }
    await prune([sha, previousSha]).catch(() => console.warn("[supervisor] cleanup failed"));
  }
});
// Set to 0 only to ship the branch tip without waiting for CI.
if (process.env.AGENT_ENV_AUTO_UPDATE_REQUIRE_CI !== "0") {
  manager.fetchOriginSha = async () => findGreenRelease({
    owner: AUTO_UPDATE_OWNER,
    repo: AUTO_UPDATE_REPO,
    branch: manager.config.branch,
    current: await manager.readCurrentSha(),
    log: console.log
  });
}
if (bootstrap) {
  if (await readlink2(link).catch(() => null)) throw new Error("Already initialized");
  const state = await manager.checkOnce();
  console.log(state.lastResult, state.reason, state.currentSha);
  if (state.lastResult !== "success") process.exitCode = 1;
} else {
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => {
    stopping = true;
    manager.stop();
    await stopChild();
    process.exit(0);
  });
  const state = await manager.loadState();
  const sha = state.currentSha;
  if (!valid(sha)) throw new Error("Missing last healthy release");
  if (await readlink2(link).catch(() => "") !== "versions/" + sha) {
    const temp = link + "." + process.pid;
    await symlink2("versions/" + sha, temp);
    await rename2(temp, link);
  }
  await boot(sha);
  if (manager.config.enabled) {
    const checked = await manager.checkOnce();
    console.log("[supervisor] update check", checked.lastResult, checked.foundSha, "next", checked.nextCheckAt);
    manager.start();
  }
}
