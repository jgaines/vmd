const assert = require('assert');
const sanitizeContent = require('../main/content');
const renderMarkdown = require('../renderer/render-markdown');
const parseArguments = require('../main/argv');
const sandboxHelperIsMisconfigured = require('../bin/sandbox');

const dangerousScheme = ['java', 'script:'].join('');
const sandboxFailure = 'FATAL: SUID sandbox helper binary was found, but is not configured correctly.';

assert.strictEqual(sandboxHelperIsMisconfigured('/electron', 'linux', () => ({ stderr: '' })), false);
assert.strictEqual(sandboxHelperIsMisconfigured('/electron', 'linux', () => ({
  stderr: sandboxFailure,
})), true);
assert.strictEqual(sandboxHelperIsMisconfigured('/electron', 'darwin', () => {
  assert.fail('non-Linux platforms should not probe Electron');
}), false);
assert.strictEqual(sandboxHelperIsMisconfigured('/electron', 'linux', () => ({
  error: new Error('missing'),
})), false);

assert.deepStrictEqual(
  parseArguments([
    '/path/to/electron',
    '--no-sandbox',
    'main/main.js',
    '--not-packaged=true',
    'README.md',
  ]),
  ['README.md'],
);

const activeHtml = [
  '<script>require("child_process").exec("bad")</script>',
  '<img src="x" onerror="require(\'fs\')">',
  `<a href="${dangerousScheme}alert(1)">link</a>`,
  '<iframe src="file:///etc/passwd"></iframe>',
  '<img src="file://server/share/payload">',
  '<img src="//server/share/payload">',
].join('');
const sanitized = sanitizeContent(activeHtml);

assert(!sanitized.includes('<script'));
assert(!sanitized.includes('onerror'));
assert(!sanitized.includes(dangerousScheme));
assert(!sanitized.includes('<iframe'));
assert(!sanitized.includes('file://'));
assert(!sanitized.includes('//server'));
assert(sanitized.includes('<a>link</a>'));
assert(sanitized.includes('<img src="x" />'));

const safeMarkdown = sanitizeContent([
  '<h1 id="heading">Heading</h1>',
  '<a href="https://example.com/doc.md">Documentation</a>',
  '<pre><code class="hljs">const value = 1;</code></pre>',
].join(''));

assert(safeMarkdown.includes('id="heading"'));
assert(safeMarkdown.includes('href="https://example.com/doc.md"'));
assert(safeMarkdown.includes('class="hljs"'));

const config = {
  get(key) {
    return {
      'frontmatter.formats': 'yaml',
      'frontmatter.renderer': 'table',
    }[key];
  },
};

renderMarkdown('<script>alert("bad")</script>\n\n[link](https://example.com)', config, (err, file) => {
  assert.ifError(err);
  const rendered = sanitizeContent(String(file));
  assert(!rendered.includes('<script'));
  assert(rendered.includes('href="https://example.com"'));

  const aliases = Array(200).fill('*root').join(', ');
  const aliasFrontmatter = `---\nroot: &root {}\nitems: [${aliases}]\n---\n`;
  renderMarkdown(aliasFrontmatter, config, (frontmatterErr, frontmatterFile) => {
    assert.ifError(frontmatterErr);
    const frontmatterHtml = sanitizeContent(String(frontmatterFile));
    assert(frontmatterHtml.includes('[nested content omitted]'));
    assert((frontmatterHtml.match(/<td/g) || []).length <= 102);
    console.log('Security sanitizer checks passed');
  });
});
