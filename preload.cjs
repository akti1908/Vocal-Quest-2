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

contextBridge.exposeInMainWorld("VQ2History", {
  list() {
    return ipcRenderer.invoke("vq2:reference-history-list");
  },
  load(id) {
    return ipcRenderer.invoke("vq2:reference-history-load", id);
  },
  save(entry) {
    return ipcRenderer.invoke("vq2:reference-history-save", entry);
  },
});

contextBridge.exposeInMainWorld("VQ2OwnRecordings", {
  list() {
    return ipcRenderer.invoke("vq2:own-recording-list");
  },
  load(id) {
    return ipcRenderer.invoke("vq2:own-recording-load", id);
  },
  save(entry) {
    return ipcRenderer.invoke("vq2:own-recording-save", entry);
  },
  delete(id) {
    return ipcRenderer.invoke("vq2:own-recording-delete", id);
  },
  deleteMany(ids) {
    return ipcRenderer.invoke("vq2:own-recording-delete-many", ids);
  },
});
