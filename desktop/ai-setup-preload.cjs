"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

/**
 * AI sağlayıcı kurulum penceresinin köprüsü. Yalnızca dört dar IPC çağrısı
 * açılır; sayfaya Node veya Electron nesnesi verilmez. API anahtarı ana
 * sürece yalnızca "dene" ve "kaydet" çağrılarında gider, geri hiç dönmez.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("abysAiSetup", {
  load: () => ipcRenderer.invoke("abys-ai-setup:load"),
  test: (form) => ipcRenderer.invoke("abys-ai-setup:test", form),
  save: (form) => ipcRenderer.invoke("abys-ai-setup:save", form),
  cancel: () => ipcRenderer.invoke("abys-ai-setup:cancel"),
});
