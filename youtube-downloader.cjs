const { spawn, execFile } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const fsPromises = require("node:fs/promises");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { app, ipcMain } = require("electron");

const execFileAsync = promisify(execFile);
const PROGRESS_CHANNEL = "vq2:youtube-progress";
const DOWNLOAD_CHANNEL = "vq2:youtube-download-mp3";
const CANCEL_CHANNEL = "vq2:youtube-cancel";
const TOOL_DIR = () => path.join(app.getPath("userData"), "runtime-cache", "youtube-tools");
const YTDLP_NAME = "yt-dlp.exe";
const FFMPEG_ARCHIVE = "ffmpeg-master-latest-win64-gpl.zip";
const NODE_VERSION = "24.23.0";
const NODE_ARCHIVE = `node-v${NODE_VERSION}-win-x64.zip`;
const YTDLP_URL = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YTDLP_NAME}`;
const YTDLP_SUMS_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS";
const FFMPEG_URL = `https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/${FFMPEG_ARCHIVE}`;
const FFMPEG_SUMS_URL = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/checksums.sha256";
const NODE_RELEASE_URL = `https://nodejs.org/download/release/v${NODE_VERSION}`;
const NODE_URL = `${NODE_RELEASE_URL}/${NODE_ARCHIVE}`;
const NODE_SUMS_URL = `${NODE_RELEASE_URL}/SHASUMS256.txt`;
const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

let activeJob = null;

function sendProgress(job, message, stage = "setup", percent = null) {
  if (job.sender.isDestroyed()) return;
  job.sender.send(PROGRESS_CHANNEL, { message, stage, percent });
}

function validateYoutubeUrl(input) {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    throw new Error("Вставь корректную ссылку на ролик YouTube.");
  }
  if (url.protocol !== "https:" || url.username || url.password || !ALLOWED_YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error("Подходит только HTTPS-ссылка на YouTube или youtu.be.");
  }
  return url.toString();
}

function requestHttps(url, onResponse, onError, redirects = 0) {
  if (redirects > 8) {
    onError(new Error("Слишком много перенаправлений при загрузке инструмента."));
    return null;
  }
  let target;
  try {
    target = new URL(url);
    if (target.protocol !== "https:") throw new Error("Загрузка инструмента остановлена: ожидался HTTPS.");
  } catch (error) {
    onError(error);
    return null;
  }
  const request = https.get(target, { headers: { "User-Agent": "Vocal-Quest-2/1.0" } }, (response) => {
    if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
      response.resume();
      let next;
      try {
        next = new URL(response.headers.location, target).toString();
      } catch (error) {
        onError(error);
        return;
      }
      requestHttps(next, onResponse, onError, redirects + 1);
      return;
    }
    onResponse(response);
  });
  request.on("error", onError);
  request.setTimeout(30_000, () => request.destroy(new Error("Превышено время ожидания сетевого ответа.")));
  return request;
}

function downloadText(url, maxBytes = 2_000_000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    try {
      requestHttps(url, (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          fail(new Error(`Не удалось получить контрольную сумму (HTTP ${response.statusCode || "?"}).`));
          return;
        }
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > maxBytes) {
            response.destroy(new Error("Слишком большой файл контрольных сумм."));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (settled) return;
          settled = true;
          resolve(Buffer.concat(chunks).toString("utf8"));
        });
        response.on("error", fail);
      }, fail);
    } catch (error) {
      fail(error);
    }
  });
}

function downloadFile(url, destination, { maxBytes, onProgress, shouldCancel } = {}) {
  return fsPromises.mkdir(path.dirname(destination), { recursive: true }).then(() => new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      void fsPromises.rm(destination, { force: true });
      reject(error);
    };
    try {
      requestHttps(url, (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          fail(new Error(`Не удалось скачать инструмент (HTTP ${response.statusCode || "?"}).`));
          return;
        }
        const total = Number(response.headers["content-length"]) || 0;
        if (maxBytes && total > maxBytes) {
          response.resume();
          fail(new Error("Размер загружаемого инструмента превышает допустимый."));
          return;
        }
        const output = fs.createWriteStream(destination);
        let received = 0;
        response.on("data", (chunk) => {
          if (shouldCancel?.()) {
            response.destroy(new Error("Загрузка отменена."));
            return;
          }
          received += chunk.length;
          if (maxBytes && received > maxBytes) {
            response.destroy(new Error("Размер загружаемого инструмента превышает допустимый."));
            return;
          }
          if (total) onProgress?.(Math.min(100, Math.floor(received / total * 100)));
        });
        response.on("error", fail);
        output.on("error", fail);
        output.on("finish", () => {
          if (settled) return;
          settled = true;
          resolve();
        });
        response.pipe(output);
      }, fail);
    } catch (error) {
      fail(error);
    }
  }));
}

function sha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex").toLowerCase()));
  });
}

function checksumFor(text, assetName) {
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    const filename = parts.at(-1)?.replace(/^\*/, "");
    if (filename === assetName && /^[\da-f]{64}$/i.test(parts[0] || "")) return parts[0].toLowerCase();
  }
  return null;
}

async function verifyChecksum(filePath, sumsUrl, assetName) {
  const sums = await downloadText(sumsUrl);
  const expected = checksumFor(sums, assetName);
  if (!expected) throw new Error(`В списке контрольных сумм нет ${assetName}.`);
  const actual = await sha256(filePath);
  if (actual !== expected) throw new Error(`Проверка SHA-256 не прошла для ${assetName}.`);
}

async function findFile(root, fileName) {
  const entries = await fsPromises.readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const found = await findFile(fullPath, fileName);
      if (found) return found;
    } else if (entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase()) {
      return fullPath;
    }
  }
  return null;
}

async function extractZip(zipPath, outputPath) {
  await fsPromises.mkdir(outputPath, { recursive: true });
  try {
    await execFileAsync("tar.exe", ["-xf", zipPath, "-C", outputPath], { windowsHide: true, timeout: 180_000 });
  } catch (error) {
    throw new Error(`Не удалось распаковать инструмент. ${error.message || "Проверь наличие tar.exe в Windows."}`);
  }
}

async function ensureYtDlp(job) {
  const directory = TOOL_DIR();
  const target = path.join(directory, YTDLP_NAME);
  await fsPromises.mkdir(directory, { recursive: true });
  let currentVersion = null;
  try {
    const result = await execFileAsync(target, ["--version"], { windowsHide: true, timeout: 15_000 });
    currentVersion = result.stdout.trim();
  } catch {
    currentVersion = null;
  }
  let latestVersion = null;
  if (currentVersion) {
    try {
      const release = JSON.parse(await downloadText("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest"));
      latestVersion = String(release.tag_name || "").replace(/^v/, "");
    } catch {
      latestVersion = currentVersion;
    }
  }
  if (currentVersion && currentVersion === latestVersion) return target;

  sendProgress(job, "Скачиваю yt-dlp с официального GitHub…", "setup-ytdlp", 0);
  const temporary = `${target}.tmp`;
  try {
    await downloadFile(YTDLP_URL, temporary, {
      maxBytes: 100_000_000,
      onProgress: (percent) => sendProgress(job, `Скачиваю yt-dlp · ${percent}%`, "setup-ytdlp", percent),
      shouldCancel: () => job.cancelled,
    });
    await verifyChecksum(temporary, YTDLP_SUMS_URL, YTDLP_NAME);
    await fsPromises.rm(target, { force: true });
    await fsPromises.rename(temporary, target);
  } catch (error) {
    await fsPromises.rm(temporary, { force: true });
    throw error;
  }
  return target;
}

async function ensureFfmpeg(job) {
  const directory = TOOL_DIR();
  const ffmpegPath = path.join(directory, "ffmpeg.exe");
  const ffprobePath = path.join(directory, "ffprobe.exe");
  try {
    await Promise.all([fsPromises.access(ffmpegPath), fsPromises.access(ffprobePath)]);
    return { ffmpegPath, ffprobePath };
  } catch {
    // Install both tools from one checksum-verified upstream archive.
  }

  sendProgress(job, "Первый запуск: скачиваю FFmpeg (около 200 МБ)…", "setup-ffmpeg", 0);
  const temporaryDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), "vq2-ffmpeg-"));
  const archivePath = path.join(temporaryDir, FFMPEG_ARCHIVE);
  const unpackedPath = path.join(temporaryDir, "unpacked");
  try {
    await downloadFile(FFMPEG_URL, archivePath, {
      maxBytes: 300_000_000,
      onProgress: (percent) => sendProgress(job, `Скачиваю FFmpeg · ${percent}%`, "setup-ffmpeg", percent),
      shouldCancel: () => job.cancelled,
    });
    await verifyChecksum(archivePath, FFMPEG_SUMS_URL, FFMPEG_ARCHIVE);
    sendProgress(job, "Распаковываю FFmpeg и ffprobe…", "setup-ffmpeg", 100);
    await extractZip(archivePath, unpackedPath);
    const foundFfmpeg = await findFile(unpackedPath, "ffmpeg.exe");
    const foundFfprobe = await findFile(unpackedPath, "ffprobe.exe");
    if (!foundFfmpeg || !foundFfprobe) throw new Error("В архиве FFmpeg не найдены ffmpeg.exe и ffprobe.exe.");
    await fsPromises.mkdir(directory, { recursive: true });
    await Promise.all([
      fsPromises.copyFile(foundFfmpeg, ffmpegPath),
      fsPromises.copyFile(foundFfprobe, ffprobePath),
    ]);
  } finally {
    await fsPromises.rm(temporaryDir, { recursive: true, force: true });
  }
  return { ffmpegPath, ffprobePath };
}

async function ensureNode(job) {
  const directory = TOOL_DIR();
  const target = path.join(directory, "node.exe");
  try {
    const result = await execFileAsync(target, ["--version"], { windowsHide: true, timeout: 15_000 });
    if (result.stdout.trim() === `v${NODE_VERSION}`) return target;
  } catch {
    // Install a pinned Node.js runtime required by current yt-dlp YouTube support.
  }

  sendProgress(job, `Первый запуск: скачиваю Node.js ${NODE_VERSION} для YouTube…`, "setup-node", 0);
  const temporaryDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), "vq2-node-"));
  const archivePath = path.join(temporaryDir, NODE_ARCHIVE);
  const unpackedPath = path.join(temporaryDir, "unpacked");
  try {
    await downloadFile(NODE_URL, archivePath, {
      maxBytes: 120_000_000,
      onProgress: (percent) => sendProgress(job, `Скачиваю Node.js · ${percent}%`, "setup-node", percent),
      shouldCancel: () => job.cancelled,
    });
    await verifyChecksum(archivePath, NODE_SUMS_URL, NODE_ARCHIVE);
    await extractZip(archivePath, unpackedPath);
    const found = await findFile(unpackedPath, "node.exe");
    if (!found) throw new Error("В архиве Node.js не найден node.exe.");
    await fsPromises.mkdir(directory, { recursive: true });
    await fsPromises.copyFile(found, target);
  } finally {
    await fsPromises.rm(temporaryDir, { recursive: true, force: true });
  }
  return target;
}

async function ensureRuntime(job) {
  const ytDlpPath = await ensureYtDlp(job);
  if (job.cancelled) throw new Error("Загрузка отменена.");
  const { ffmpegPath, ffprobePath } = await ensureFfmpeg(job);
  if (job.cancelled) throw new Error("Загрузка отменена.");
  const nodePath = await ensureNode(job);
  if (job.cancelled) throw new Error("Загрузка отменена.");
  return { ytDlpPath, ffmpegPath, ffprobePath, nodePath };
}

function runYtDlp(job, runtime, url, outputDirectory, extractorFallback = false) {
  const outputTemplate = path.join(outputDirectory, "%(title).120B [%(id)s].%(ext)s");
  const args = [
    "--no-playlist",
    "--no-warnings",
    "--no-colors",
    "--windows-filenames",
    "--progress",
    "--newline",
    "--format", "bestaudio/best",
    "--extract-audio",
    "--audio-format", "mp3",
    "--audio-quality", "0",
    "--ffmpeg-location", path.dirname(runtime.ffmpegPath),
    "--js-runtimes", `node:${runtime.nodePath}`,
    "--output", outputTemplate,
  ];
  if (extractorFallback) args.push("--extractor-args", "youtube:player_client=default,-web,-web_safari");
  args.push(url);

  return new Promise((resolve, reject) => {
    const child = spawn(runtime.ytDlpPath, args, { windowsHide: true });
    job.process = child;
    child.stdout.resume();
    let stderrTail = "";
    let progressBuffer = "";

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderrTail = `${stderrTail}${text}`.slice(-12_000);
      progressBuffer += text;
      const lines = progressBuffer.split(/[\r\n]+/);
      progressBuffer = lines.pop() || "";
      for (const line of lines) {
        const percent = line.match(/(?:download\])\s*(\d{1,3}(?:\.\d+)?)%/i);
        if (percent) {
          const value = Math.min(100, Number(percent[1]));
          sendProgress(job, `Скачиваю MP3 · ${value.toFixed(1)}%`, "download", value);
        } else if (/\[ExtractAudio\]|Destination:.*\.mp3/i.test(line)) {
          sendProgress(job, "Конвертирую аудио в MP3…", "convert");
        }
      }
    });
    child.on("error", (error) => reject(new Error(`Не удалось запустить yt-dlp: ${error.message}`)));
    child.on("close", (code) => {
      job.process = null;
      if (job.cancelled) {
        reject(new Error("Загрузка отменена."));
        return;
      }
      if (code !== 0) {
        const detail = stderrTail.split(/[\r\n]+/).reverse().find((line) => /ERROR:/i.test(line));
        const failure = new Error(detail?.replace(/^.*?ERROR:\s*/i, "") || `yt-dlp завершился с кодом ${code ?? "?"}.`);
        failure.stderr = stderrTail;
        reject(failure);
        return;
      }
      resolve();
    });
  });
}

async function copyToDownloads(sourcePath) {
  const folder = path.join(app.getPath("downloads"), "Vocal Quest 2");
  await fsPromises.mkdir(folder, { recursive: true });
  const parsed = path.parse(path.basename(sourcePath));
  for (let index = 0; index < 1000; index += 1) {
    const suffix = index === 0 ? "" : ` (${index + 1})`;
    const target = path.join(folder, `${parsed.name}${suffix}${parsed.ext}`);
    try {
      await fsPromises.copyFile(sourcePath, target, fs.constants.COPYFILE_EXCL);
      return target;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
  throw new Error("Не удалось подобрать имя для MP3 в папке «Загрузки».");
}

async function downloadMp3(job, inputUrl) {
  const url = validateYoutubeUrl(inputUrl);
  sendProgress(job, "Подготавливаю загрузчик YouTube…");
  const runtime = await ensureRuntime(job);
  if (job.cancelled) throw new Error("Загрузка отменена.");

  const temporaryDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), "vq2-youtube-"));
  try {
    sendProgress(job, "Получаю аудио с YouTube…", "download", 0);
    try {
      await runYtDlp(job, runtime, url, temporaryDir);
    } catch (error) {
      const details = `${error.message || ""}\n${error.stderr || ""}`;
      const canUseFallback = !job.cancelled && /bot|po.?token|403|confirm.{0,40}not a bot/i.test(details);
      if (!canUseFallback) throw error;
      await fsPromises.rm(temporaryDir, { recursive: true, force: true });
      await fsPromises.mkdir(temporaryDir, { recursive: true });
      sendProgress(job, "YouTube ограничил первый способ. Пробую резервный режим…", "retry");
      await runYtDlp(job, runtime, url, temporaryDir, true);
    }
    if (job.cancelled) throw new Error("Загрузка отменена.");
    sendProgress(job, "Загрузка завершена. Сохраняю MP3…", "saving");
    const names = await fsPromises.readdir(temporaryDir);
    const mp3Name = names.find((name) => name.toLowerCase().endsWith(".mp3"));
    if (!mp3Name) throw new Error("yt-dlp завершился без MP3-файла.");
    const downloadedPath = path.join(temporaryDir, mp3Name);
    const savedPath = await copyToDownloads(downloadedPath);
    const audio = await fsPromises.readFile(savedPath);
    sendProgress(job, `MP3 сохранён в «Загрузки\\Vocal Quest 2» · ${path.basename(savedPath)}. Разделяю дорожки…`, "separate");
    return {
      fileName: path.basename(savedPath),
      savedPath,
      audio: new Uint8Array(audio),
    };
  } finally {
    await fsPromises.rm(temporaryDir, { recursive: true, force: true });
  }
}

function assertAppFrame(event, getTrustedWebContents) {
  const frame = event.senderFrame;
  const trustedWebContents = getTrustedWebContents?.();
  if (!trustedWebContents || event.sender !== trustedWebContents || frame?.isMainFrame === false) {
    throw new Error("Загрузку можно запускать только из окна Vocal Quest 2.");
  }
}

function registerYoutubeDownloader(getTrustedWebContents) {
  ipcMain.handle(DOWNLOAD_CHANNEL, async (event, url) => {
    assertAppFrame(event, getTrustedWebContents);
    if (activeJob) throw new Error("Загрузка уже выполняется.");
    const job = { sender: event.sender, process: null, cancelled: false };
    activeJob = job;
    try {
      return await downloadMp3(job, url);
    } finally {
      if (activeJob === job) activeJob = null;
    }
  });

  ipcMain.handle(CANCEL_CHANNEL, (event) => {
    assertAppFrame(event, getTrustedWebContents);
    if (!activeJob || activeJob.sender.id !== event.sender.id) return false;
    activeJob.cancelled = true;
    if (activeJob.process?.pid) {
      void execFileAsync("taskkill.exe", ["/PID", String(activeJob.process.pid), "/T", "/F"], { windowsHide: true }).catch(() => {});
    }
    return true;
  });
}

module.exports = { registerYoutubeDownloader };
