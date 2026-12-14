#!/usr/bin/env node
// Builds design/mockups.html from design/mockups.src.html: inlines tokens.css and the two "before" screenshots, so the page is one file.
// Usage: node design/build-mockups.js
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const img = f => `data:image/jpeg;base64,${fs.readFileSync(path.join(dir, 'screenshots', 'before', f)).toString('base64')}`;
let html = fs.readFileSync(path.join(dir, 'mockups.src.html'), 'utf8');
const swaps = {
  '/*@@TOKENS@@*/': fs.readFileSync(path.join(dir, 'tokens.css'), 'utf8'),
  '@@BEFORE_PICK@@': img('pick-card-390.jpg'),
  '@@BEFORE_BOARD@@': img('board-390-props-rows.jpg'),
};
for (const [k, v] of Object.entries(swaps)) {
  if (!html.includes(k)) throw new Error(`placeholder missing: ${k}`);
  html = html.split(k).join(v);
}
fs.writeFileSync(path.join(dir, 'mockups.html'), html);
console.log(`design/mockups.html written (${Math.round(html.length / 1024)} KB)`);
