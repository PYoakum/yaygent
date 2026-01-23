#!/usr/bin/env bun

/**
 * Install ffmpeg for audio/video processing
 * Supports macOS (Homebrew), Linux (apt/yum/pacman), and provides manual instructions for Windows
 */

import { spawn } from "child_process";
import { platform } from "os";

const colors = {
  red: (text) => `\x1b[31m${text}\x1b[0m`,
  green: (text) => `\x1b[32m${text}\x1b[0m`,
  yellow: (text) => `\x1b[33m${text}\x1b[0m`,
  blue: (text) => `\x1b[34m${text}\x1b[0m`,
  cyan: (text) => `\x1b[36m${text}\x1b[0m`,
};

function printHeader(text) {
  console.log("=".repeat(50));
  console.log(`  ${text}`);
  console.log("=".repeat(50));
}

async function commandExists(cmd) {
  return new Promise((resolve) => {
    const proc = spawn("which", [cmd], { stdio: "pipe" });
    proc.on("close", (code) => resolve(code === 0));
  });
}

async function runCommand(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    console.log(colors.blue(`Running: ${cmd} ${args.join(" ")}`));
    const proc = spawn(cmd, args, {
      stdio: "inherit",
      ...options,
    });

    proc.on("close", (code) => {
      resolve({ code });
    });

    proc.on("error", (err) => {
      reject(err);
    });
  });
}

async function installMacOS() {
  // Check for Homebrew
  if (!(await commandExists("brew"))) {
    console.log(colors.yellow("Homebrew not found. Installing Homebrew first..."));
    console.log("");

    const result = await runCommand("/bin/bash", [
      "-c",
      '$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)',
    ]);

    if (result.code !== 0) {
      console.log(colors.red("Failed to install Homebrew."));
      console.log("Please install manually: https://brew.sh");
      return false;
    }
  }

  console.log(colors.blue("Installing ffmpeg via Homebrew..."));
  console.log("");

  const result = await runCommand("brew", ["install", "ffmpeg"]);
  return result.code === 0;
}

async function installLinux() {
  // Detect package manager
  if (await commandExists("apt-get")) {
    console.log(colors.blue("Installing ffmpeg via apt..."));
    console.log("");

    await runCommand("sudo", ["apt-get", "update"]);
    const result = await runCommand("sudo", ["apt-get", "install", "-y", "ffmpeg"]);
    return result.code === 0;
  }

  if (await commandExists("yum")) {
    console.log(colors.blue("Installing ffmpeg via yum..."));
    console.log("");

    // Enable EPEL and RPM Fusion for ffmpeg
    await runCommand("sudo", ["yum", "install", "-y", "epel-release"]);
    await runCommand("sudo", ["yum", "localinstall", "-y", "--nogpgcheck",
      "https://download1.rpmfusion.org/free/el/rpmfusion-free-release-$(rpm -E %rhel).noarch.rpm"]);
    const result = await runCommand("sudo", ["yum", "install", "-y", "ffmpeg"]);
    return result.code === 0;
  }

  if (await commandExists("dnf")) {
    console.log(colors.blue("Installing ffmpeg via dnf..."));
    console.log("");

    await runCommand("sudo", ["dnf", "install", "-y",
      "https://download1.rpmfusion.org/free/fedora/rpmfusion-free-release-$(rpm -E %fedora).noarch.rpm"]);
    const result = await runCommand("sudo", ["dnf", "install", "-y", "ffmpeg"]);
    return result.code === 0;
  }

  if (await commandExists("pacman")) {
    console.log(colors.blue("Installing ffmpeg via pacman..."));
    console.log("");

    const result = await runCommand("sudo", ["pacman", "-S", "--noconfirm", "ffmpeg"]);
    return result.code === 0;
  }

  console.log(colors.yellow("Could not detect package manager."));
  console.log("Please install ffmpeg manually for your distribution.");
  return false;
}

function showWindowsInstructions() {
  console.log(colors.yellow("Windows detected. Please install ffmpeg manually:"));
  console.log("");
  console.log("Option 1: Using winget (recommended)");
  console.log(colors.cyan("  winget install ffmpeg"));
  console.log("");
  console.log("Option 2: Using Chocolatey");
  console.log(colors.cyan("  choco install ffmpeg"));
  console.log("");
  console.log("Option 3: Manual download");
  console.log(colors.cyan("  https://ffmpeg.org/download.html"));
  console.log("  Download, extract, and add to PATH");
  console.log("");
}

async function main() {
  console.log("");
  printHeader("ffmpeg Installer");
  console.log("");

  // Check if ffmpeg is already installed
  if (await commandExists("ffmpeg")) {
    console.log(colors.green("ffmpeg is already installed!"));
    console.log("");

    // Show version
    await runCommand("ffmpeg", ["-version"]);
    return;
  }

  console.log(colors.yellow("ffmpeg not found. Installing..."));
  console.log("");

  const os = platform();
  let success = false;

  switch (os) {
    case "darwin":
      console.log(`Platform: ${colors.cyan("macOS")}`);
      console.log("");
      success = await installMacOS();
      break;

    case "linux":
      console.log(`Platform: ${colors.cyan("Linux")}`);
      console.log("");
      success = await installLinux();
      break;

    case "win32":
      console.log(`Platform: ${colors.cyan("Windows")}`);
      console.log("");
      showWindowsInstructions();
      return;

    default:
      console.log(colors.red(`Unsupported platform: ${os}`));
      console.log("Please install ffmpeg manually: https://ffmpeg.org/download.html");
      process.exit(1);
  }

  console.log("");

  if (success) {
    printHeader("Installation Complete!");
    console.log("");

    // Verify installation
    if (await commandExists("ffmpeg")) {
      console.log(colors.green("ffmpeg installed successfully!"));
      console.log("");
      await runCommand("ffmpeg", ["-version"]);
    }
  } else {
    console.log(colors.red("Installation may have failed."));
    console.log("Please try installing ffmpeg manually: https://ffmpeg.org/download.html");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(colors.red(`Error: ${err.message}`));
  process.exit(1);
});
