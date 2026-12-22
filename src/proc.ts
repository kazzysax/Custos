import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";

export interface RunResult {
  readonly code: number;
  readonly output: string;
  readonly timedOut: boolean;
}

export interface RunOptions {
  readonly cwd: string;
  readonly timeoutMs?: number;
  readonly env?: NodeJS.ProcessEnv;
}

const MAX_OUTPUT = 4_000_000;
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|DATABASE_URL/i;

/** The environment for code under review: the repo's scripts never see the crew's credentials. */
export function scrubbedEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean = Object.fromEntries(Object.entries(env).filter(([name]) => !SECRET_NAME.test(name)));
  return { ...clean, CI: "1", NO_COLOR: "1", FORCE_COLOR: "0" };
}

/**
 * Finds a program on PATH by absolute path. Windows looks in the working directory first, so starting
 * plain "git" inside a repo under review could run a git.exe planted there.
 */
export function locate(program: string, path: string = process.env.PATH ?? ""): string {
  if (isAbsolute(program)) return program;
  const names = process.platform === "win32" ? [`${program}.exe`] : [program];
  for (const folder of path.split(delimiter)) {
    if (!isAbsolute(folder)) continue;
    const found = names.map((name) => join(folder, name)).find((file) => existsSync(file));
    if (found) return found;
  }
  throw new Error(`${program} was not found on PATH`);
}

export function killTree(pid: number): void {
  if (process.platform === "win32") {
    const taskkill = join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "taskkill.exe");
    spawnSync(taskkill, ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // It exited between the timeout and the kill.
  }
}

/** Runs a program without a shell and never rejects: a failed start is reported as exit code 127. */
export function run(command: string, args: readonly string[], options: RunOptions): Promise<RunResult> {
  let program: string;
  try {
    program = locate(command);
  } catch (error) {
    return Promise.resolve({ code: 127, output: error instanceof Error ? error.message : String(error), timedOut: false });
  }
  return new Promise((resolve) => {
    const child = spawn(program, [...args], {
      cwd: options.cwd,
      env: options.env ?? scrubbedEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    let output = "";
    let timedOut = false;
    const collect = (chunk: Buffer): void => {
      if (output.length < MAX_OUTPUT) output += chunk.toString("utf8");
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killTree(child.pid);
    }, options.timeoutMs ?? 300_000);
    child.once("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 127, output: `${output}${error.message}`, timedOut });
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({ code: timedOut ? 124 : (code ?? 1), output, timedOut });
    });
  });
}

/** npm's own entry script, so npm can be started without a shell on Windows too. */
export function npmCli(nodePath: string = process.execPath): string {
  const home = dirname(nodePath);
  const candidates = [
    join(home, "node_modules", "npm", "bin", "npm-cli.js"),
    join(home, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`npm was not found next to ${nodePath}`);
  return found;
}

export function npm(args: readonly string[], options: RunOptions): Promise<RunResult> {
  return run(process.execPath, [npmCli(), ...args], options);
}
