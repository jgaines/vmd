#!/usr/bin/env node

const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');
const promiseRetryer = require('promise-retryer')(Promise);

const token = process.env.GITHUB_ACCESS_TOKEN;
const { version } = require('../package.json');

const repo = 'yoshuawuyts/vmd';

function checkToken() {
  if (!token) {
    return Promise.reject(new Error('GITHUB_ACCESS_TOKEN environment variable not set\nSet it to a token with repo scope created from https://github.com/settings/tokens/new'));
  }
  return Promise.resolve(token);
}

function zipAsset(asset) {
  return new Promise((resolve, reject) => {
    const assetBase = path.basename(asset.path);
    const assetDirectory = path.dirname(asset.path);
    const outPath = path.join(__dirname, '..', 'build', asset.name);

    console.log(`zipping ${assetBase} to ${asset.name}`);

    if (!fs.existsSync(asset.path)) {
      reject(new Error(`${asset.path} does not exist`));
      return;
    }

    const command = `zip --recurse-paths --symlinks '${outPath}' '${assetBase}'`;
    const options = { cwd: assetDirectory, maxBuffer: Infinity };

    childProcess.exec(command, options, err => {
      if (err) {
        reject(err);
      } else {
        resolve(Object.assign({}, asset, { path: outPath }));
      }
    });
  });
}

function targzAsset(asset) {
  return new Promise((resolve, reject) => {
    const assetBase = path.basename(asset.path);
    const assetDirectory = path.dirname(asset.path);
    const outPath = path.join(__dirname, '..', 'build', asset.name);

    console.log(`gzipping ${assetBase} to ${asset.name}`);

    if (!fs.existsSync(asset.path)) {
      reject(new Error(`${asset.path} does not exist`));
      return;
    }

    const command = `tar -czf '${outPath}' '${assetBase}'`;
    const options = { cwd: assetDirectory, maxBuffer: Infinity };

    childProcess.exec(command, options, err => {
      if (err) {
        reject(err);
      } else {
        resolve(Object.assign({}, asset, { path: outPath }));
      }
    });
  });
}

function archiveAssets() {
  const outPath = path.join(__dirname, '..', 'build');
  const assets = [
    { name: `vmd-${version}-mac.zip`, path: path.join(outPath, 'vmd-darwin-x64', 'vmd.app') },
    { name: `vmd-${version}-mac.tar.gz`, path: path.join(outPath, 'vmd-darwin-x64', 'vmd.app') },
    { name: `vmd-${version}-linux-ia32.zip`, path: path.join(outPath, 'vmd-linux-ia32') },
    { name: `vmd-${version}-linux-ia32.tar.gz`, path: path.join(outPath, 'vmd-linux-ia32') },
    { name: `vmd-${version}-linux-x64.zip`, path: path.join(outPath, 'vmd-linux-x64') },
    { name: `vmd-${version}-linux-x64.tar.gz`, path: path.join(outPath, 'vmd-linux-x64') },
    { name: `vmd-${version}-win32-ia32.zip`, path: path.join(outPath, 'vmd-win32-ia32') },
    { name: `vmd-${version}-win32-ia32.tar.gz`, path: path.join(outPath, 'vmd-win32-ia32') },
    { name: `vmd-${version}-win32-x64.zip`, path: path.join(outPath, 'vmd-win32-x64') },
    { name: `vmd-${version}-win32-x64.tar.gz`, path: path.join(outPath, 'vmd-win32-x64') },
  ];

  function archiveAsset(asset) {
    if (/\.zip$/.test(asset.name)) {
      return zipAsset(asset);
    }

    if (/\.tar\.gz$/.test(asset.name)) {
      return targzAsset(asset);
    }

    throw new Error('Unknown file extension');
  }

  return Promise.all(assets.map(archiveAsset));
}

function createRelease(assets) {
  const uri = `https://api.github.com/repos/${repo}/releases`;
  const options = {
    method: 'POST',
    headers: {
      Authorization: `token ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `node/${process.versions.node}`,
    },
    body: JSON.stringify({
      tag_name: `${version}`,
      target_commitish: 'master',
      name: `vmd v${version}`,
      body: 'An awesome new release :tada:',
      draft: true,
      prerelease: false,
    }),
  };

  console.log(`creating new draft release v${version}`);
  return fetch(uri, options)
    .then(async response => ({ response, body: await response.json() }))
    .then(({ response, body }) => {
      if (response.status !== 201) {
        throw Error(`Non-201 response: ${response.status}\n${JSON.stringify(body)}`);
      }
      return { assets, draft: body };
    });
}

function publishRelease(releases) {
  const release = releases[0];
  const options = {
    method: 'POST',
    headers: {
      Authorization: `token ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `node/${process.versions.node}`,
    },
    body: JSON.stringify({ draft: false }),
  };

  console.log('publishing release');
  return fetch(release.draft.url, options)
    .then(async response => ({ response, body: await response.json() }))
    .then(({ response, body }) => {
      if (response.status !== 200) {
        throw Error(`Non-200 response: ${response.status}\n${JSON.stringify(body)}`);
      }
      return body;
    });
}

function uploadAsset(release, asset) {
  async function upload() {
    const contentType = {
      '.zip': 'application/zip',
      '.gz': 'application/tar+gzip',
    }[path.extname(asset.name)];
    const options = {
      body: fs.createReadStream(asset.path),
      duplex: 'half',
      method: 'POST',
      headers: {
        Authorization: `token ${token}`,
        'Content-Type': contentType,
        'Content-Length': fs.statSync(asset.path).size,
        'User-Agent': `node/${process.versions.node}`,
      },
    };
    const uri = release.upload_url.replace(/\{.*$/, `?name=${asset.name}`);
    const response = await fetch(uri, options);
    const body = await response.text();

    if (response.status >= 400) {
      throw Error(`400+ response: ${response.status}\n${body}`);
    }
    return asset;
  }

  return promiseRetryer.run({
    delay(attempt) {
      return attempt * 1000;
    },
    onAttempt(attempt) {
      console.log(`attempt ${attempt} to upload ${asset.name}`);
    },
    onError(err, attempt) {
      console.log(`failed to upload ${asset.name} at attempt ${attempt}: ${err.message || err}`);
    },
    maxRetries: 3,
    promise() {
      return upload();
    },
  });
}

function uploadAssets(release) {
  return Promise.all(release.assets.map(asset => uploadAsset(release.draft, asset)
    .then(() => release)));
}

checkToken()
  .then(archiveAssets)
  .then(createRelease)
  .then(uploadAssets)
  .then(publishRelease)
  .catch(err => {
    console.error(err.message || err);
    process.exit(1);
  });
