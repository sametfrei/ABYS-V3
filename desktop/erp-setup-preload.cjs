"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

/**
 * ERP12 bağlantı penceresinin köprüsü. Dar IPC çağrıları açılır; masaüstü anahtarı,
 * SQL parolaları veya bağlantı dizesi sayfaya hiçbir zaman verilmez.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("abysErpSetup", {
  load: () => ipcRenderer.invoke("abys-erp:load"),
  auto: () => ipcRenderer.invoke("abys-erp:auto"),
  manual: (form) => ipcRenderer.invoke("abys-erp:manual", form),
  status: () => ipcRenderer.invoke("abys-erp:status"),
  close: () => ipcRenderer.invoke("abys-erp:close"),
  onProgress: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on("abys-erp:progress", listener);
    return () => ipcRenderer.removeListener("abys-erp:progress", listener);
  },
});
