const path = require("node:path");
const { app, BrowserWindow, Menu, session } = require("electron");

app.setAppUserModelId("com.vocalquest.desktop");
Menu.setApplicationMenu(null);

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
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, targetUrl) => {
    if (!targetUrl.startsWith("file://")) event.preventDefault();
  });
  window.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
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
