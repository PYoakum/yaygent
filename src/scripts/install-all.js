#!/usr/bin/env bun

/**
 * Unified installation script for yaygent subdirectories
 * Installs packages for: action-plan, goal-keeper, goals-maker, output-eval, goals-cli
 */

import { $ } from "bun";
import { existsSync } from "fs";
import { join } from "path";

const SUBDIRS = [
  "action-plan",
  "goal-keeper",
  "goals-maker",
  "output-eval",
  "goals-cli",
];

const ROOT_DIR = join(import.meta.dir, "..");

// Colors for terminal output
const colors = {
  red: (text) => `\x1b[31m${text}\x1b[0m`,
  green: (text) => `\x1b[32m${text}\x1b[0m`,
  yellow: (text) => `\x1b[33m${text}\x1b[0m`,
  blue: (text) => `\x1b[34m${text}\x1b[0m`,
};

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

async function main() {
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
  };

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

  console.log("==========================================");
  console.log("  Installation Summary");
  console.log("==========================================");
  console.log(`  Installed: ${colors.green(results.success)}`);
  console.log(`  Skipped:   ${colors.yellow(results.skip)}`);
  console.log(`  Failed:    ${colors.red(results.failed)}`);
  console.log("==========================================");
  console.log("");

  if (results.failed > 0) {
    console.log(colors.red("Some packages failed to install."));
    process.exit(1);
  }

  console.log(colors.green("All packages installed successfully!"));
}

main();
