import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { AppConfig } from "../config";
import { runCommand } from "./process";

type QmdState = {
  timer: Timer | null;
  running: boolean;
  rerun: boolean;
  scheduledReason: string | null;
  lastReason: string | null;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastExitCode: number | null;
  lastError: string | null;
};

export function createQmdManager(config: AppConfig) {
  const state: QmdState = {
    timer: null,
    running: false,
    rerun: false,
    scheduledReason: null,
    lastReason: null,
    lastStartedAt: null,
    lastFinishedAt: null,
    lastExitCode: null,
    lastError: null,
  };

  async function log(message: string) {
    await mkdir(join(config.logsRoot, "qmd"), { recursive: true });
    await appendFile(join(config.logsRoot, "qmd", "qmd.log"), `${new Date().toISOString()} ${message}\n`);
  }

  async function runInit(reason: string) {
    if (state.running) {
      state.rerun = true;
      return;
    }

    state.running = true;
    state.scheduledReason = null;
    state.lastReason = reason;
    state.lastStartedAt = new Date().toISOString();
    state.lastError = null;
    await log(`qmd:init requested: ${reason}`);

    try {
      const result = await runCommand({
        cmd: [config.bunBin, "run", "qmd:init"],
        cwd: config.repoRoot,
      });

      state.lastExitCode = result.exitCode;
      state.lastFinishedAt = new Date().toISOString();
      state.lastError = result.exitCode === 0 ? null : (result.stderr.trim() || result.stdout.trim() || "qmd:init failed");
      await log(`qmd:init exit=${result.exitCode}`);
      if (result.stderr.trim() || result.exitCode !== 0) {
        await log(result.stderr.trim() || result.stdout.trim());
      }
    } finally {
      state.running = false;
      if (state.rerun) {
        state.rerun = false;
        scheduleInit("rerun");
      }
    }
  }

  function scheduleInit(reason: string) {
    if (state.timer) {
      clearTimeout(state.timer);
    }

    state.scheduledReason = reason;
    state.timer = setTimeout(() => {
      state.timer = null;
      void runInit(reason);
    }, config.qmdInitDebounceMs);
  }

  async function run(kind: "search" | "query" | "get" | "status" | "doctor", value?: string) {
    const cmd =
      kind === "doctor"
        ? [config.bunBin, "run", "qmd:doctor"]
        : kind === "status"
          ? [config.bunBin, "run", "qmd:status"]
          : kind === "search"
            ? [config.bunBin, "run", "qmd:search", "--", value ?? ""]
            : kind === "query"
              ? [config.bunBin, "run", "qmd:query", "--", value ?? ""]
              : [config.bunBin, "run", "qmd:get", "--", value ?? ""];

    const result = await runCommand({
      cmd,
      cwd: config.repoRoot,
    });

    return {
      kind,
      input: value ?? "",
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      background: getState(),
    };
  }

  function getState() {
    return {
      running: state.running,
      scheduledReason: state.scheduledReason,
      lastReason: state.lastReason,
      lastStartedAt: state.lastStartedAt,
      lastFinishedAt: state.lastFinishedAt,
      lastExitCode: state.lastExitCode,
      lastError: state.lastError,
    };
  }

  return {
    run,
    scheduleInit,
    getState,
  };
}
