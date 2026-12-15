const { spawnSync } = require('child_process');

const MISCONFIGURED_SANDBOX = 'SUID sandbox helper binary was found, but is not configured correctly';

module.exports = function sandboxHelperIsMisconfigured(
  electronPath,
  platform = process.platform,
  run = spawnSync,
) {
  if (platform !== 'linux') {
    return false;
  }

  const result = run(electronPath, ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  return !result.error && String(result.stderr).includes(MISCONFIGURED_SANDBOX);
};
