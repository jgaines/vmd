const path = require('path');

module.exports = function parseArguments(argv) {
  const notPackagedIndex = argv.indexOf('--not-packaged=true');
  if (notPackagedIndex === -1) {
    return argv.slice(1);
  }

  const mainPath = path.resolve(__dirname, 'main.js');
  const scriptIndex = argv.findIndex(arg => path.resolve(arg) === mainPath);
  const start = scriptIndex === -1 ? 1 : scriptIndex + 1;

  return argv.slice(start).filter(arg => arg !== '--not-packaged=true');
};
