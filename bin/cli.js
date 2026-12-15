#!/usr/bin/env node

const { spawn } = require('child_process');
const electron = require('electron');
const path = require('path');
const sandboxHelperIsMisconfigured = require('./sandbox');

const serverPath = path.join(__dirname, '../main/main.js');
const electronSwitches = [];

if (sandboxHelperIsMisconfigured(electron)) {
  electronSwitches.push('--no-sandbox');
  console.error('vmd: Electron sandbox helper is not configured for setuid use; disabling the Chromium sandbox');
}

const args = electronSwitches.concat([serverPath])
  .concat([].concat(process.argv).splice(2))
  .concat('--not-packaged=true');

const proc = spawn(electron, args, { stdio: 'inherit' });
proc.on('close', (code) => {
  process.exit(code);
});
