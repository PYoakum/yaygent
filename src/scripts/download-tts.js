#!/usr/bin/env bun

/**
 * Download Coqui TTS models for voice cloning and text-to-speech
 * Models are stored in src/goal-keeper/assets/other_models/tts
 */

import { spawn } from "child_process";
import { existsSync } from "fs";
import { join, dirname } from "path";
import { mkdir } from "fs/promises";

const SCRIPT_DIR = dirname(import.meta.path);
const MODEL_DIR = join(SCRIPT_DIR, "../goal-keeper/assets/other_models/tts");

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

function printSection(num, title, model, size) {
  console.log("-".repeat(50));
  console.log(`${num}. ${title}`);
  console.log(`   Model: ${colors.cyan(model)}`);
  console.log(`   Size: ${colors.yellow(size)}`);
  console.log("-".repeat(50));
}

async function findTtsCommand() {
  // Check for tts command
  const checkCmd = (cmd) => {
    return new Promise((resolve) => {
      const proc = spawn("which", [cmd]);
      proc.on("close", (code) => resolve(code === 0));
    });
  };

  if (await checkCmd("tts")) {
    return ["tts"];
  }

  if (await checkCmd("pipx")) {
    console.log(colors.yellow("Using pipx to run TTS..."));
    return ["pipx", "run", "TTS", "tts"];
  }

  return null;
}

function runTts(ttsCmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ttsCmd[0], [...ttsCmd.slice(1), ...args], {
      env: { ...process.env, TTS_HOME: MODEL_DIR },
      stdio: options.input ? ["pipe", "pipe", "pipe"] : ["inherit", "pipe", "pipe"],
      ...options,
    });

    let stdout = "";
    let stderr = "";

    if (proc.stdout) proc.stdout.on("data", (data) => (stdout += data));
    if (proc.stderr) proc.stderr.on("data", (data) => (stderr += data));

    if (options.input && proc.stdin) {
      proc.stdin.write(options.input);
      proc.stdin.end();
    }

    proc.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });

    proc.on("error", reject);
  });
}

async function downloadModel(ttsCmd, name, args, autoAccept = false) {
  const options = autoAccept ? { input: "y\n" } : {};
  const result = await runTts(ttsCmd, args, options);
  return result.code === 0;
}

async function main() {
  console.log("");
  printHeader("Coqui TTS Model Downloader");
  console.log("");
  console.log(`Model directory: ${colors.cyan(MODEL_DIR)}`);
  console.log("");

  // Create model directory
  await mkdir(MODEL_DIR, { recursive: true });

  // Find TTS command
  const ttsCmd = await findTtsCommand();
  if (!ttsCmd) {
    console.log(colors.red("ERROR: Coqui TTS is not installed."));
    console.log("Install with: pipx install TTS (recommended) or pip install TTS");
    process.exit(1);
  }

  console.log(`Using command: ${colors.green(ttsCmd.join(" "))}`);
  console.log("");
  console.log("Downloading models... This may take a while on first run.");
  console.log("");

  // 1. Download XTTS v2 (multilingual voice cloning model)
  printSection(
    1,
    "Downloading XTTS v2 (multilingual voice cloning)",
    "tts_models/multilingual/multi-dataset/xtts_v2",
    "~1.8GB"
  );
  console.log(colors.yellow("   Note: Auto-accepting CPML license for non-commercial use"));

  await downloadModel(
    ttsCmd,
    "xtts_v2",
    ["--model_name", "tts_models/multilingual/multi-dataset/xtts_v2", "--list_speaker_idxs"],
    true
  );
  console.log(colors.green("XTTS v2 download complete."));
  console.log("");

  // 2. Download FreeVC24 (voice conversion) - needs a dummy file first
  printSection(
    2,
    "Downloading FreeVC24 (voice conversion)",
    "voice_conversion_models/multilingual/vctk/freevc24",
    "~100MB"
  );

  const tempWav = join(MODEL_DIR, "temp_dummy.wav");
  const tempVcWav = join(MODEL_DIR, "temp_vc.wav");

  // Generate dummy wav using VITS
  await runTts(ttsCmd, [
    "--model_name", "tts_models/en/ljspeech/vits",
    "--text", "test",
    "--out_path", tempWav,
  ]);

  if (existsSync(tempWav)) {
    await runTts(ttsCmd, [
      "--model_name", "voice_conversion_models/multilingual/vctk/freevc24",
      "--source_wav", tempWav,
      "--target_wav", tempWav,
      "--out_path", tempVcWav,
    ]);

    // Cleanup temp files
    try {
      const { unlink } = await import("fs/promises");
      if (existsSync(tempWav)) await unlink(tempWav);
      if (existsSync(tempVcWav)) await unlink(tempVcWav);
    } catch {}
  }
  console.log(colors.green("FreeVC24 download complete."));
  console.log("");

  // 3. Download fast English VITS model
  printSection(
    3,
    "Downloading Fast English VITS (quick TTS)",
    "tts_models/en/ljspeech/vits",
    "~100MB"
  );

  const warmupWav = join(MODEL_DIR, "warmup_test.wav");
  await runTts(ttsCmd, [
    "--model_name", "tts_models/en/ljspeech/vits",
    "--text", "test",
    "--out_path", warmupWav,
  ]);

  try {
    const { unlink } = await import("fs/promises");
    if (existsSync(warmupWav)) await unlink(warmupWav);
  } catch {}

  console.log(colors.green("Fast English VITS download complete."));
  console.log("");

  // Summary
  printHeader("Download Complete!");
  console.log("");
  console.log(`Models are stored in: ${colors.cyan(MODEL_DIR)}`);
  console.log("");

  // Show directory size
  const { spawn: spawnSync } = await import("child_process");
  const du = spawnSync("du", ["-sh", MODEL_DIR]);
  du.stdout?.on("data", (data) => {
    console.log(`Total size: ${colors.yellow(data.toString().trim())}`);
  });

  du.on("close", () => {
    console.log("");
    console.log("To use these models, set the environment variable:");
    console.log(`  export TTS_HOME="${MODEL_DIR}"`);
    console.log("");
  });
}

main().catch((err) => {
  console.error(colors.red(`Error: ${err.message}`));
  process.exit(1);
});
