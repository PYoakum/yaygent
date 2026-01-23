#!/usr/bin/env bun

/**
 * yaygent - Main launcher
 * Goal-driven AI workflow system
 */

import { spawn } from "child_process";
import { createInterface } from "readline";
import { join, dirname } from "path";

const ROOT_DIR = dirname(import.meta.path);

const colors = {
  bold: (t) => `\x1b[1m${t}\x1b[0m`,
  dim: (t) => `\x1b[2m${t}\x1b[0m`,
  red: (t) => `\x1b[31m${t}\x1b[0m`,
  green: (t) => `\x1b[32m${t}\x1b[0m`,
  yellow: (t) => `\x1b[33m${t}\x1b[0m`,
  blue: (t) => `\x1b[34m${t}\x1b[0m`,
  magenta: (t) => `\x1b[35m${t}\x1b[0m`,
  cyan: (t) => `\x1b[36m${t}\x1b[0m`,
};

const MENU_OPTIONS = [
  { key: "1", label: "Goals Maker", desc: "Create new goals with AI assistance", script: "goals-maker/goals_maker.js" },
  { key: "2", label: "Goals CLI", desc: "TUI for managing and running workflows", script: "goals-cli/goals-cli.js", args: ["tui"] },
  { key: "3", label: "Goal Keeper", desc: "Start the session server", script: "goal-keeper/server.js" },
  { key: "4", label: "Run Workflow", desc: "Execute a workflow with goals file", script: "goals-cli/run-all.js" },
  { key: "q", label: "Quit", desc: "Exit yaygent" },
];

function clearScreen() {
  process.stdout.write("\x1b[2J\x1b[H");
}

function printHeader() {
  console.log("");
  console.log(colors.cyan("  ╔═══════════════════════════════════════════════════╗"));
  console.log(colors.cyan("  ║") + colors.bold("              yaygent                              ") + colors.cyan("║"));
  console.log(colors.cyan("  ║") + colors.dim("     Goal-driven AI workflow system                ") + colors.cyan("║"));
  console.log(colors.cyan("  ╚═══════════════════════════════════════════════════╝"));
  console.log("");
}

function printMenu() {
  console.log(colors.yellow("  Select an option:"));
  console.log("");

  for (const opt of MENU_OPTIONS) {
    if (opt.key === "q") {
      console.log("");
    }
    const key = colors.green(`[${opt.key}]`);
    const label = colors.bold(opt.label);
    const desc = colors.dim(opt.desc);
    console.log(`    ${key} ${label}`);
    console.log(`        ${desc}`);
  }

  console.log("");
}

function runScript(scriptPath, args = []) {
  return new Promise((resolve) => {
    const fullPath = join(ROOT_DIR, scriptPath);
    const proc = spawn("bun", [fullPath, ...args], {
      stdio: "inherit",
      cwd: ROOT_DIR,
    });

    proc.on("close", (code) => {
      resolve(code);
    });

    proc.on("error", (err) => {
      console.error(colors.red(`Error: ${err.message}`));
      resolve(1);
    });
  });
}

async function promptSelection() {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    // Enable raw mode for single keypress
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();

    process.stdout.write(colors.cyan("  > "));

    process.stdin.once("data", (key) => {
      const char = key.toString().toLowerCase();

      if (process.stdin.isTTY) {
        process.stdin.setRawMode(false);
      }
      rl.close();

      // Handle Ctrl+C
      if (key[0] === 3) {
        console.log("");
        resolve("q");
        return;
      }

      console.log(char);
      resolve(char);
    });
  });
}

async function main() {
  // Check for direct command argument
  const arg = process.argv[2];

  if (arg === "--help" || arg === "-h") {
    console.log("");
    console.log("Usage: bun run yaygent [command]");
    console.log("");
    console.log("Commands:");
    console.log("  maker      Launch Goals Maker TUI");
    console.log("  cli        Launch Goals CLI TUI");
    console.log("  server     Start Goal Keeper server");
    console.log("  run        Run workflow with goals file");
    console.log("");
    console.log("Without arguments, shows interactive menu.");
    console.log("");
    return;
  }

  // Direct command shortcuts
  if (arg === "maker") {
    await runScript("goals-maker/goals_maker.js");
    return;
  }
  if (arg === "cli") {
    await runScript("goals-cli/goals-cli.js", ["tui"]);
    return;
  }
  if (arg === "server") {
    await runScript("goal-keeper/server.js");
    return;
  }
  if (arg === "run") {
    await runScript("goals-cli/run-all.js", process.argv.slice(3));
    return;
  }

  // Interactive menu
  clearScreen();
  printHeader();
  printMenu();

  const selection = await promptSelection();

  const option = MENU_OPTIONS.find((opt) => opt.key === selection);

  if (!option) {
    console.log(colors.yellow("  Invalid selection. Please try again."));
    process.exit(1);
  }

  if (option.key === "q") {
    console.log(colors.dim("  Goodbye!"));
    console.log("");
    return;
  }

  console.log("");
  console.log(colors.blue(`  Starting ${option.label}...`));
  console.log("");

  const code = await runScript(option.script, option.args || []);
  process.exit(code);
}

main().catch((err) => {
  console.error(colors.red(`Error: ${err.message}`));
  process.exit(1);
});
