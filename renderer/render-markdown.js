const path = require('path');
const fs = require('fs');
const yaml = require('js-yaml');
const toml = require('toml');

const emojiPath = path.resolve(path.dirname(require.resolve('emojify.js')), '..', 'images', 'basic');
let modulePromise;

function loadModules() {
  if (!modulePromise) {
    modulePromise = Promise.all([
      import('remark'),
      import('remark-frontmatter'),
      import('remark-gfm'),
      import('remark-rehype'),
      import('rehype-highlight'),
      import('rehype-slug'),
      import('rehype-stringify'),
      import('unist-util-visit'),
    ]).then(([
      { remark },
      { default: frontmatter },
      { default: gfm },
      { default: remarkRehype },
      { default: rehypeHighlight },
      { default: rehypeSlug },
      { default: rehypeStringify },
      { visit },
    ]) => ({
      frontmatter,
      gfm,
      rehypeHighlight,
      rehypeSlug,
      rehypeStringify,
      remark,
      remarkRehype,
      visit,
    }));
  }

  return modulePromise;
}

function gemojiExists(emoji) {
  try {
    return fs.statSync(path.join(emojiPath, `${emoji}.png`)).isFile();
  } catch {
    return false;
  }
}

function gemojiToImages(visit) {
  function extractTextNode(string, start, end) {
    const startLine = string.slice(0, start).split('\n');
    const endLine = string.slice(0, end).split('\n');

    return {
      type: 'text',
      value: string.slice(start, end),
      position: {
        start: {
          line: startLine.length,
          column: startLine[startLine.length - 1].length + 1,
        },
        end: {
          line: endLine.length,
          column: endLine[endLine.length - 1].length + 1,
        },
      },
    };
  }

  return function transformer(tree) {
    visit(tree, 'text', (node, nodeIndex, parent) => {
      const nodes = [];
      const reg = /:([^:]+):/g;
      let lastIndex = 0;
      let match;

      match = reg.exec(node.value);
      while (match !== null) {
        const gemojiName = match[1];
        if (gemojiExists(gemojiName)) {
          if (match.index !== lastIndex) {
            const textNode = extractTextNode(node.value, lastIndex, match.index);
            nodes.push(textNode);
          }

          nodes.push({
            type: 'image',
            data: {
              hProperties: {
                align: 'absmiddle',
                alt: `:${gemojiName}:`,
                className: 'emoji',
              },
            },
            url: `emoji://${gemojiName}`,
            title: `:${gemojiName}:`,
          });
          lastIndex = match.index + match[0].length;
        }

        match = reg.exec(node.value);
      }

      if (!nodes.length) {
        return;
      }

      if (lastIndex !== node.value.length) {
        nodes.push(extractTextNode(node.value, lastIndex, node.value.length));
      }

      parent.children.splice(nodeIndex, 1, ...nodes);
    });
  };
}

function patchNode(context, key, value) {
  if (!context[key]) {
    // eslint-disable-next-line no-param-reassign
    context[key] = value;
  }

  return context[key];
}

function fixCheckListStyles(visit) {
  return function transformer(tree) {
    visit(tree, 'listItem', node => {
      if (node.checked !== null) {
        const data = patchNode(node, 'data', {});
        patchNode(data, 'hProperties', {
          className: 'task-list-item',
        });
      }
    });
  };
}

function objectToMdastTable(obj, seen = new Set(), depth = 0) {
  const isObject = Object.prototype.toString.call(obj) === '[object Object]';
  const isArray = Array.isArray(obj);

  if (!isObject && !isArray) {
    return { type: 'text', value: String(obj) };
  }

  if (depth > 8 || seen.has(obj)) {
    return { type: 'text', value: '[nested content omitted]' };
  }
  seen.add(obj);

  const createTable = (columnCount, children) => ({
    type: 'table',
    data: { hProperties: { className: 'frontmatter' } },
    align: new Array(columnCount).fill('center'),
    children,
  });
  const createRow = children => ({ type: 'tableRow', children });
  const createCell = (nodeType, value) => ({
    type: 'tableCell',
    data: { hName: nodeType },
    children: [value],
  });

  if (isObject) {
    const keys = Object.keys(obj).slice(0, 100);
    const head = keys.map(key => createCell('th', {
      type: 'text',
      value: key,
    }));
    const body = keys.map(key => createCell(
      'td',
      objectToMdastTable(obj[key], seen, depth + 1),
    ));

    return createTable(head.length, [
      createRow(head),
      createRow(body),
    ]);
  }

  const body = obj.slice(0, 100)
    .map(value => createCell('td', objectToMdastTable(value, seen, depth + 1)));
  return createTable(body.length, [createRow(body)]);
}

function renderFrontMatter(visit, renderMode) {
  return function transformer(tree) {
    const parse = (format, parser) => {
      visit(tree, format, (node, nodeIndex, parent) => {
        if (parent.type !== 'root' || nodeIndex !== 0) {
          return;
        }

        let nodes;
        try {
          if (node.value.length > 65536) {
            throw new Error('Front matter exceeds 64 KiB');
          }

          if (renderMode === 'none') {
            nodes = [];
          } else if (renderMode === 'code') {
            nodes = [{ type: 'code', lang: format, value: node.value }];
          } else if (renderMode === 'table') {
            nodes = [objectToMdastTable(parser(node.value))];
          } else {
            throw new Error(`Unknown Front Matter render mode: ${renderMode}`);
          }
        } catch (err) {
          nodes = [{
            type: 'code',
            lang: format,
            value: node.value,
            data: { hProperties: { title: err.message || err } },
          }];
        }

        parent.children.splice(nodeIndex, 1, ...nodes);
      });
    };

    parse('yaml', value => yaml.load(value, { maxAliasCount: 20 }));
    parse('toml', toml.parse);
    parse('json', value => JSON.parse(`{${value}}`));
  };
}

async function processMarkdown(text, config) {
  const {
    frontmatter,
    gfm,
    rehypeHighlight,
    rehypeSlug,
    rehypeStringify,
    remark,
    remarkRehype,
    visit,
  } = await loadModules();
  const renderMode = config.get('frontmatter.renderer');
  const enabledFrontMatters = config.get('frontmatter.formats')
    .split(',')
    .map(format => format.toLowerCase());
  const frontMatters = [
    { type: 'yaml', marker: '-' },
    { type: 'toml', marker: '+' },
    { type: 'json', fence: { open: '{', close: '}' } },
  ].filter(matter => enabledFrontMatters.includes(matter.type));

  return remark()
    .use(frontmatter, frontMatters)
    .use(gfm)
    .use(() => gemojiToImages(visit))
    .use(() => fixCheckListStyles(visit))
    .use(() => renderFrontMatter(visit, renderMode))
    .use(remarkRehype, { allowDangerousHtml: false })
    .use(rehypeHighlight, { detect: true, ignoreMissing: true })
    .use(rehypeSlug)
    .use(rehypeStringify)
    .process(text);
}

module.exports = function renderMarkdown(text, config, callback) {
  processMarkdown(text, config)
    .then(file => callback(null, file))
    .catch(callback);
};
