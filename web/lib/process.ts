import { mkdirSync } from "node:fs";
import { createWriteStream } from "node:fs";
import { dirname } from "node:path";

type RunCommandOptions = {
  cmd: string[];
  cwd: string;
  env?: Record<string, string>;
  stdin?: "ignore" | "pipe";
};

export type CommandResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

export async function runCommand(options: RunCommandOptions): Promise<CommandResult> {
  const process = Bun.spawn({
    cmd: options.cmd,
    cwd: options.cwd,
    env: options.env,
    stdin: options.stdin ?? "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);

  return { stdout, stderr, exitCode };
}

export async function runCommandOrThrow(options: RunCommandOptions) {
  const result = await runCommand(options);
  if (result.exitCode !== 0) {
    throw new Error(result.stderr.trim() || result.stdout.trim() || `Command failed: ${options.cmd.join(" ")}`);
  }
  return result;
}

async function readStreamByLine(
  stream: ReadableStream<Uint8Array>,
  onLine: (line: string) => Promise<void> | void,
  onChunk?: (chunk: string) => Promise<void> | void,
) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    const chunk = decoder.decode(value, { stream: true });
    if (chunk && onChunk) {
      await onChunk(chunk);
    }

    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      await onLine(line);
    }
  }

  const tail = buffer + decoder.decode();
  if (tail) {
    await onLine(tail);
  }
}

type StreamCommandOptions = RunCommandOptions & {
  logPath: string;
  onStdoutLine?: (line: string) => Promise<void> | void;
  onStderrLine?: (line: string) => Promise<void> | void;
};

export async function streamCommand(options: StreamCommandOptions) {
  mkdirSync(dirname(options.logPath), { recursive: true });
  const log = createWriteStream(options.logPath, { flags: "a" });

  const process = Bun.spawn({
    cmd: options.cmd,
    cwd: options.cwd,
    env: options.env,
    stdin: options.stdin ?? "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdoutPromise = readStreamByLine(
    process.stdout,
    async (line) => {
      log.write(`[stdout] ${line}\n`);
      await options.onStdoutLine?.(line);
    },
    async (chunk) => {
      if (chunk) {
        log.write(chunk);
      }
    },
  );

  const stderrPromise = readStreamByLine(process.stderr, async (line) => {
    log.write(`[stderr] ${line}\n`);
    await options.onStderrLine?.(line);
  });

  const exitCode = await process.exited;
  await Promise.all([stdoutPromise, stderrPromise]);
  log.end();

  return { exitCode };
}
