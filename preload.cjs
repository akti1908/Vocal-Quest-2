const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("VQ2Youtube", {
  downloadMp3(url) {
    return ipcRenderer.invoke("vq2:youtube-download-mp3", url);
  },
  cancelDownload() {
    return ipcRenderer.invoke("vq2:youtube-cancel");
  },
  onProgress(callback) {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("vq2:youtube-progress", listener);
    return () => ipcRenderer.removeListener("vq2:youtube-progress", listener);
  },
});
