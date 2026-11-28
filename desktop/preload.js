// Tells the web app it is running inside the desktop app (it then leaves room for the
// Windows window buttons in its title bar). Nothing else from Node is exposed to the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  platform: process.platform,
  config: ipcRenderer.sendSync('desktop:public-config'),
});
