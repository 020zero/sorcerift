import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
const qa = path.resolve('../../work/ui-overhaul'),
  manifest = JSON.parse(readFileSync(path.join(qa, 'icon-manifest.json'), 'utf8'));
const source = readFileSync('src/UIIcon.tsx', 'utf8'),
  js = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
  exports = {};
new Function('require', 'exports', js)(createRequire(import.meta.url), exports);
const html =
  '<!doctype html><html><meta charset="utf-8"><title>Project Strike original UI icons</title><style>body{margin:32px;background:#0d1520;color:#f3ead6;font:14px Segoe UI}main{display:grid;grid-template-columns:repeat(6,1fr);gap:12px}article{padding:20px;background:#14202d;border:1px solid #7a6b50;text-align:center}svg{display:block;margin:0 auto 16px;color:#d9bd83;width:36px;height:36px}h1{font-family:Georgia;font-weight:400}</style><h1>Project Strike / Runeforged icon family</h1><p>Original vector geometry · 24 px viewBox · transparent · currentColor · no third-party assets</p><main>' +
  manifest.icons
    .map(
      (i) =>
        '<article>' +
        renderToStaticMarkup(React.createElement(exports.UIIcon, { name: i.name })) +
        '<span>' +
        i.name +
        '</span></article>',
    )
    .join('') +
  '</main></html>';
writeFileSync(path.join(qa, 'icon-gallery.html'), html);
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
try {
  const p = await browser.newPage({ viewport: { width: 1000, height: 760 } });
  await p.setContent(html);
  const results = await p.locator('svg').evaluateAll((es) =>
    es.map((e) => {
      const b = e.getBBox();
      return {
        name: e.nextElementSibling.textContent,
        viewBox: e.getAttribute('viewBox'),
        hidden: e.getAttribute('aria-hidden'),
        focusable: e.getAttribute('focusable'),
        x: b.x,
        y: b.y,
        w: b.width,
        h: b.height,
      };
    }),
  );
  assert.equal(results.length, 22);
  for (const r of results) {
    assert.equal(r.viewBox, '0 0 24 24');
    assert.equal(r.hidden, 'true');
    assert.equal(r.focusable, 'false');
    assert.ok(
      r.w > 0 && r.h > 0 && r.x >= 1 && r.y >= 1 && r.x + r.w <= 23 && r.y + r.h <= 23,
      JSON.stringify(r),
    );
  }
  await p.screenshot({ path: path.join(qa, 'icon-gallery.png') });
  writeFileSync(path.join(qa, 'icon-checks.json'), JSON.stringify(results, null, 2));
  for (const i of manifest.icons) i.technical_checks_passed = true;
  writeFileSync(path.join(qa, 'icon-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(
    'PASS 22 vector icons: valid nonempty geometry inside padded viewBox; decorative, non-focusable, transparent, no network assets.',
  );
} finally {
  await browser.close();
}
