const assert = require('node:assert/strict');
const test = require('node:test');
const { escapeHtml } = require('../electron/report-html.cjs');

test('escapes markup and script-breaking characters in report values', () => {
  assert.equal(
    escapeHtml('<script>alert("x")</script> & \''),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;'
  );
});
