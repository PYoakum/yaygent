#!/usr/bin/env bun

/**
 * Unified installation script for yaygent subdirectories
 * Installs packages for: action-plan, goal-keeper, goals-maker, output-eval, goals-cli
 * Optionally installs ffmpeg and downloads TTS models
 */

import { $ } from "bun";
import { existsSync } from "fs";
import { join } from "path";
import { spawn } from "child_process";

const SUBDIRS = [
  "action-plan",
  "goal-keeper",
  "goals-maker",
  "output-eval",
  "goals-cli",
];

const ROOT_DIR = join(import.meta.dir, "..");
const SCRIPTS_DIR = import.meta.dir;

// Colors for terminal output
const colors = {
  red: (text) => `\x1b[31m${text}\x1b[0m`,
  green: (text) => `\x1b[32m${text}\x1b[0m`,
  yellow: (text) => `\x1b[33m${text}\x1b[0m`,
  blue: (text) => `\x1b[34m${text}\x1b[0m`,
  cyan: (text) => `\x1b[36m${text}\x1b[0m`,
};

// Parse command line arguments
function parseArgs() {
  const args = process.argv.slice(2);
  return {
    skipFfmpeg: args.includes("--skip-ffmpeg"),
    skipTts: args.includes("--skip-tts"),
    help: args.includes("--help") || args.includes("-h"),
  };
}

function showHelp() {
  console.log("");
  console.log("Usage: bun run install-all [options]");
  console.log("");
  console.log("Options:");
  console.log("  --skip-ffmpeg    Skip ffmpeg installation check");
  console.log("  --skip-tts       Skip TTS model download");
  console.log("  --help, -h       Show this help message");
  console.log("");
}

async function commandExists(cmd) {
  return new Promise((resolve) => {
    const proc = spawn("which", [cmd], { stdio: "pipe" });
    proc.on("close", (code) => resolve(code === 0));
  });
}

async function installPackages(dir) {
  const fullPath = join(ROOT_DIR, dir);
  const packageJsonPath = join(fullPath, "package.json");

  if (!existsSync(fullPath)) {
    console.log(colors.yellow(`[SKIP] Directory '${dir}' does not exist`));
    return { status: "skip", reason: "no-dir" };
  }

  if (!existsSync(packageJsonPath)) {
    console.log(colors.yellow(`[SKIP] ${dir} - No package.json found`));
    return { status: "skip", reason: "no-package-json" };
  }

  console.log(colors.blue(`[INSTALL] ${dir}`));

  try {
    await $`cd ${fullPath} && bun install`.quiet();
    console.log(colors.green(`[DONE] ${dir} installed successfully`));
    return { status: "success" };
  } catch (error) {
    console.log(colors.red(`[FAILED] ${dir}: ${error.message}`));
    return { status: "failed", error };
  }
}

async function runScript(scriptPath, name) {
  console.log(colors.blue(`[INSTALL] ${name}`));

  return new Promise((resolve) => {
    const proc = spawn("bun", [scriptPath], {
      stdio: "inherit",
      cwd: ROOT_DIR,
    });

    proc.on("close", (code) => {
      if (code === 0) {
        console.log(colors.green(`[DONE] ${name} completed successfully`));
        resolve({ status: "success" });
      } else {
        console.log(colors.yellow(`[WARN] ${name} completed with warnings`));
        resolve({ status: "warning" });
      }
    });

    proc.on("error", (err) => {
      console.log(colors.red(`[FAILED] ${name}: ${err.message}`));
      resolve({ status: "failed", error: err });
    });
  });
}

async function checkFfmpeg() {
  if (await commandExists("ffmpeg")) {
    console.log(colors.green("[OK] ffmpeg is installed"));
    return { status: "success" };
  }

  console.log(colors.yellow("[MISSING] ffmpeg not found, installing..."));
  console.log("");
  return runScript(join(SCRIPTS_DIR, "install-ffmpeg.js"), "ffmpeg");
}

async function downloadTts() {
  // Check if TTS is available
  const hasTts = (await commandExists("tts")) || (await commandExists("pipx"));

  if (!hasTts) {
    console.log(colors.yellow("[SKIP] TTS models - Coqui TTS not installed"));
    console.log(colors.yellow("       Install with: pipx install TTS"));
    return { status: "skip", reason: "no-tts" };
  }

  return runScript(join(SCRIPTS_DIR, "download-tts.js"), "TTS models");
}

async function main() {
  const opts = parseArgs();

  if (opts.help) {
    showHelp();
    process.exit(0);
  }

  console.log("");
  console.log("==========================================");
  console.log("  yaygent - Unified Package Installer");
  console.log("==========================================");
  console.log("");
  console.log(`Using package manager: ${colors.green("bun")}`);
  console.log("");

  const results = {
    success: 0,
    skip: 0,
    failed: 0,
    warning: 0,
  };

  // Step 1: Install npm packages for all subdirectories
  console.log(colors.cyan("Step 1: Installing npm packages..."));
  console.log("");

  for (const subdir of SUBDIRS) {
    const result = await installPackages(subdir);

    if (result.status === "success") {
      results.success++;
    } else if (result.status === "skip") {
      results.skip++;
    } else {
      results.failed++;
    }

    console.log("");
  }

  // Step 2: Check/install ffmpeg
  if (!opts.skipFfmpeg) {
    console.log(colors.cyan("Step 2: Checking ffmpeg..."));
    console.log("");

    const ffmpegResult = await checkFfmpeg();
    if (ffmpegResult.status === "success") {
      results.success++;
    } else if (ffmpegResult.status === "warning") {
      results.warning++;
    } else if (ffmpegResult.status === "skip") {
      results.skip++;
    } else {
      results.failed++;
    }

    console.log("");
  } else {
    console.log(colors.yellow("Step 2: Skipping ffmpeg (--skip-ffmpeg)"));
    console.log("");
  }

  // Step 3: Download TTS models
  if (!opts.skipTts) {
    console.log(colors.cyan("Step 3: Downloading TTS models..."));
    console.log("");

    const ttsResult = await downloadTts();
    if (ttsResult.status === "success") {
      results.success++;
    } else if (ttsResult.status === "warning") {
      results.warning++;
    } else if (ttsResult.status === "skip") {
      results.skip++;
    } else {
      results.failed++;
    }

    console.log("");
  } else {
    console.log(colors.yellow("Step 3: Skipping TTS models (--skip-tts)"));
    console.log("");
  }

  // Summary
  console.log("==========================================");
  console.log("  Installation Summary");
  console.log("==========================================");
  console.log(`  Installed: ${colors.green(results.success)}`);
  console.log(`  Warnings:  ${colors.yellow(results.warning)}`);
  console.log(`  Skipped:   ${colors.yellow(results.skip)}`);
  console.log(`  Failed:    ${colors.red(results.failed)}`);
  console.log("==========================================");
  console.log("");

  if (results.failed > 0) {
    console.log(colors.red("Some installations failed. Check the output above."));
    process.exit(1);
  }

  console.log(colors.green("Installation completed successfully!"));
}

main();
