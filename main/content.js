const sanitizeHtml = require('sanitize-html');

const allowedTags = sanitizeHtml.defaults.allowedTags.concat([
  'img',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'input',
  'details',
  'summary',
]);

module.exports = function sanitizeContent(content) {
  return sanitizeHtml(String(content), {
    allowedTags,
    allowedAttributes: {
      '*': ['align', 'class', 'id', 'title'],
      a: ['href', 'name'],
      blockquote: ['cite'],
      code: ['class'],
      details: ['open'],
      img: ['alt', 'height', 'loading', 'src', 'width'],
      input: ['checked', 'disabled', 'type'],
      ol: ['start', 'type'],
      table: ['class'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel', 'emoji'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
  });
};
