const fsPromises = require("node:fs/promises");
const path = require("node:path");
const { app, ipcMain } = require("electron");

const LIST_CHANNEL = "vq2:own-recording-list";
const LOAD_CHANNEL = "vq2:own-recording-load";
const SAVE_CHANNEL = "vq2:own-recording-save";
const DELETE_CHANNEL = "vq2:own-recording-delete";
const DELETE_MANY_CHANNEL = "vq2:own-recording-delete-many";
const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const MAX_RECORDING_BYTES = 500 * 1024 * 1024;

function historyDirectory() {
  return path.join(app.getPath("userData"), "own-recording-history");
}

function assertTrustedFrame(event, getTrustedWebContents) {
  const trustedWebContents = getTrustedWebContents?.();
  if (!trustedWebContents || event.sender !== trustedWebContents || event.senderFrame?.isMainFrame === false) {
    throw new Error("Историю записей можно открыть только из окна Vocal Quest 2.");
  }
}

function validateId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) throw new Error("Некорректный идентификатор записи.");
  return value;
}

function toAudioBuffer(value) {
  let buffer;
  if (value instanceof Uint8Array) buffer = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  else if (value instanceof ArrayBuffer) buffer = Buffer.from(value);
  else throw new Error("В истории нет аудио записи.");
  if (!buffer.length || buffer.length > MAX_RECORDING_BYTES) throw new Error("Размер записи превышает лимит 500 МБ.");
  return buffer;
}

async function readMetadata(directory, id) {
  try {
    const metadata = JSON.parse(await fsPromises.readFile(path.join(directory, id, "recording.json"), "utf8"));
    if (metadata.id !== id || !Array.isArray(metadata.samples) || !Array.isArray(metadata.notes)) return null;
    return metadata;
  } catch {
    return null;
  }
}

function registerOwnRecordingHistory(getTrustedWebContents) {
  ipcMain.handle(LIST_CHANNEL, async (event) => {
    assertTrustedFrame(event, getTrustedWebContents);
    const directory = historyDirectory();
    let entries;
    try {
      entries = await fsPromises.readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }

    const records = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !UUID_PATTERN.test(entry.name)) continue;
      const metadata = await readMetadata(directory, entry.name);
      if (metadata) {
        records.push({
          id: metadata.id,
          name: metadata.name,
          createdAt: metadata.createdAt,
          elapsed: metadata.elapsed,
          noteCount: metadata.notes.length,
        });
      }
    }
    return records.sort((first, second) => second.createdAt - first.createdAt);
  });

  ipcMain.handle(LOAD_CHANNEL, async (event, value) => {
    assertTrustedFrame(event, getTrustedWebContents);
    const id = validateId(value);
    const directory = historyDirectory();
    const metadata = await readMetadata(directory, id);
    if (!metadata) throw new Error("Запись не найдена в истории.");
    const audio = await fsPromises.readFile(path.join(directory, id, "recording.audio"));
    if (!audio.length || audio.length > MAX_RECORDING_BYTES) throw new Error("Аудиофайл записи повреждён или превышает лимит.");
    return { ...metadata, audio: new Uint8Array(audio) };
  });

  ipcMain.handle(SAVE_CHANNEL, async (event, entry) => {
    assertTrustedFrame(event, getTrustedWebContents);
    const id = validateId(entry?.id);
    const name = String(entry?.name || "").trim().slice(0, 240);
    const elapsed = Number(entry?.elapsed);
    const createdAt = Number(entry?.createdAt);
    const mimeType = String(entry?.mimeType || "audio/webm").slice(0, 80);
    if (!name || !Number.isFinite(elapsed) || elapsed <= 0 || !Number.isFinite(createdAt)) {
      throw new Error("Не удалось сохранить запись: неверные данные.");
    }
    if (!Array.isArray(entry.samples) || entry.samples.length > 1_000_000 || !Array.isArray(entry.notes) || entry.notes.length > 100_000) {
      throw new Error("Разбор нот этой записи превышает допустимый размер.");
    }
    const audio = toAudioBuffer(entry.audio);
    const directory = historyDirectory();
    const target = path.join(directory, id);
    const temporary = path.join(directory, `${id}.tmp`);
    await fsPromises.mkdir(directory, { recursive: true });
    await fsPromises.rm(temporary, { recursive: true, force: true });
    await fsPromises.mkdir(temporary, { recursive: true });
    try {
      const metadata = { id, name, createdAt, elapsed, mimeType, samples: entry.samples, notes: entry.notes };
      await Promise.all([
        fsPromises.writeFile(path.join(temporary, "recording.json"), JSON.stringify(metadata), "utf8"),
        fsPromises.writeFile(path.join(temporary, "recording.audio"), audio),
      ]);
      await fsPromises.rm(target, { recursive: true, force: true });
      await fsPromises.rename(temporary, target);
      return { id, name, createdAt, elapsed, noteCount: entry.notes.length };
    } catch (error) {
      await fsPromises.rm(temporary, { recursive: true, force: true });
      throw error;
    }
  });

  ipcMain.handle(DELETE_CHANNEL, async (event, value) => {
    assertTrustedFrame(event, getTrustedWebContents);
    const id = validateId(value);
    await fsPromises.rm(path.join(historyDirectory(), id), { recursive: true, force: true });
    return id;
  });

  ipcMain.handle(DELETE_MANY_CHANNEL, async (event, values) => {
    assertTrustedFrame(event, getTrustedWebContents);
    if (!Array.isArray(values) || values.length > 1000) throw new Error("Слишком много записей для удаления за раз.");
    const ids = [...new Set(values.map(validateId))];
    const directory = historyDirectory();
    await Promise.all(ids.map((id) => fsPromises.rm(path.join(directory, id), { recursive: true, force: true })));
    return ids;
  });
}

module.exports = { registerOwnRecordingHistory };
