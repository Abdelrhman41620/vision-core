'use strict';

// Minimal, allow-listed bridge. Step 1 shows the stock AnythingLLM UI, which
// does not need anything from us; this exists so the renderer has no Node
// access and later steps have a place to add their own calls.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('vision', {
  version: process.env.npm_package_version || '0.1.0',
  platform: process.platform
});
