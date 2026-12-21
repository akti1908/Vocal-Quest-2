const path = require("node:path");
const { app, BrowserWindow, Menu, session } = require("electron");
const { registerYoutubeDownloader } = require("./youtube-downloader.cjs");
const { registerReferenceHistory } = require("./reference-history.cjs");
const { registerOwnRecordingHistory } = require("./own-recording-history.cjs");

app.setAppUserModelId("com.vocalquest.desktop");
Menu.setApplicationMenu(null);
let mainWindow = null;

function createMainWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 980,
    minHeight: 700,
    title: "Vocal Quest 2",
    backgroundColor: "#f4f5f8",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "assets", "vocal-quest-icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow = window;

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (!targetUrl.startsWith("file://")) event.preventDefault();
  });
  window.loadFile(path.join(__dirname, "index.html"));
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });
  return window;
}

app.whenReady().then(() => {
  registerYoutubeDownloader(() => mainWindow?.webContents);
  registerReferenceHistory(() => mainWindow?.webContents);
  registerOwnRecordingHistory(() => mainWindow?.webContents);
  session.defaultSession.setPermissionCheckHandler((webContents, permission, origin, details) =>
    permission === "media" && origin.startsWith("file://") && details.mediaType === "audio"
  );
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const isLocalAudio = permission === "media" && webContents.getURL().startsWith("file://") && details.mediaTypes?.includes("audio");
    callback(Boolean(isLocalAudio));
  });
  createMainWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
