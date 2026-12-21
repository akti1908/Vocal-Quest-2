const fsPromises = require("node:fs/promises");
const path = require("node:path");
const { app, ipcMain } = require("electron");

const LIST_CHANNEL = "vq2:reference-history-list";
const LOAD_CHANNEL = "vq2:reference-history-load";
const SAVE_CHANNEL = "vq2:reference-history-save";
const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const MAX_STEM_BYTES = 300 * 1024 * 1024;

function historyDirectory() {
  return path.join(app.getPath("userData"), "reference-history");
}

function assertTrustedFrame(event, getTrustedWebContents) {
  const trustedWebContents = getTrustedWebContents?.();
  if (!trustedWebContents || event.sender !== trustedWebContents || event.senderFrame?.isMainFrame === false) {
    throw new Error("Историю можно открыть только из окна Vocal Quest 2.");
  }
}

function validateId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) throw new Error("Некорректный идентификатор песни.");
  return value;
}

function asAudioBuffer(value, field) {
  let buffer;
  if (value instanceof Uint8Array) buffer = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  else if (value instanceof ArrayBuffer) buffer = Buffer.from(value);
  else throw new Error(`В истории нет аудиоданных ${field}.`);
  if (!buffer.length || buffer.length > MAX_STEM_BYTES) throw new Error(`Размер аудиодорожки ${field} превышает лимит.`);
  return buffer;
}

async function readMetadata(directory, id) {
  try {
    const metadata = JSON.parse(await fsPromises.readFile(path.join(directory, id, "song.json"), "utf8"));
    if (metadata.id !== id || !Array.isArray(metadata.samples) || !Array.isArray(metadata.notes)) return null;
    return metadata;
  } catch {
    return null;
  }
}

function registerReferenceHistory(getTrustedWebContents) {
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
      if (metadata) records.push({ id: metadata.id, name: metadata.name, createdAt: metadata.createdAt, elapsed: metadata.elapsed });
    }
    return records.sort((first, second) => second.createdAt - first.createdAt);
  });

  ipcMain.handle(LOAD_CHANNEL, async (event, value) => {
    assertTrustedFrame(event, getTrustedWebContents);
    const id = validateId(value);
    const directory = historyDirectory();
    const metadata = await readMetadata(directory, id);
    if (!metadata) throw new Error("Запись не найдена в истории.");
    const [vocals, instrumental] = await Promise.all([
      fsPromises.readFile(path.join(directory, id, "vocals.wav")),
      fsPromises.readFile(path.join(directory, id, "instrumental.wav")),
    ]);
    return { ...metadata, vocals: new Uint8Array(vocals), instrumental: new Uint8Array(instrumental) };
  });

  ipcMain.handle(SAVE_CHANNEL, async (event, entry) => {
    assertTrustedFrame(event, getTrustedWebContents);
    const id = validateId(entry?.id);
    const name = String(entry?.name || "").trim().slice(0, 240);
    const elapsed = Number(entry?.elapsed);
    const createdAt = Number(entry?.createdAt);
    if (!name || !Number.isFinite(elapsed) || elapsed <= 0 || !Number.isFinite(createdAt)) {
      throw new Error("Не удалось сохранить песню в историю: неверные данные.");
    }
    if (!Array.isArray(entry.samples) || entry.samples.length > 1_000_000 || !Array.isArray(entry.notes) || entry.notes.length > 100_000) {
      throw new Error("Слишком большой разбор нот для сохранения истории.");
    }
    const vocals = asAudioBuffer(entry.vocals, "вокала");
    const instrumental = asAudioBuffer(entry.instrumental, "инструментала");
    const directory = historyDirectory();
    const target = path.join(directory, id);
    const temporary = path.join(directory, `${id}.tmp`);
    await fsPromises.mkdir(directory, { recursive: true });
    await fsPromises.rm(temporary, { recursive: true, force: true });
    await fsPromises.mkdir(temporary, { recursive: true });
    try {
      const metadata = { id, name, createdAt, elapsed, samples: entry.samples, notes: entry.notes };
      await Promise.all([
        fsPromises.writeFile(path.join(temporary, "song.json"), JSON.stringify(metadata), "utf8"),
        fsPromises.writeFile(path.join(temporary, "vocals.wav"), vocals),
        fsPromises.writeFile(path.join(temporary, "instrumental.wav"), instrumental),
      ]);
      await fsPromises.rm(target, { recursive: true, force: true });
      await fsPromises.rename(temporary, target);
      return { id, name, createdAt, elapsed };
    } catch (error) {
      await fsPromises.rm(temporary, { recursive: true, force: true });
      throw error;
    }
  });
}

module.exports = { registerReferenceHistory };
