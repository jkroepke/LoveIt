import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getHugo, root, toolEnv } from '../scripts/tools.mjs';

function build(binary, site, type) {
  mkdirSync(path.join(site, 'content/posts'), { recursive: true });
  writeFileSync(path.join(site, 'content/posts/post.md'), '---\ntitle: Post\ndate: 2025-01-01\n---\n\nText.\n');
  writeFileSync(path.join(site, 'hugo.toml'), [
    'baseURL = "https://example.org/"',
    `theme = ${JSON.stringify(path.basename(root))}`,
    `themesDir = ${JSON.stringify(path.dirname(root))}`,
    '[params.analytics.google]',
    'id = "G-TEST123"',
    '[params.analytics.yandexMetrica]',
    'id = "12345"',
    '[params.cookieconsent]',
    'enable = true',
    ...(type ? [`type = ${JSON.stringify(type)}`] : []),
  ].join('\n'));
  return spawnSync(binary, ['--source', site, '--environment', 'production', '--noBuildLock'], { cwd: site, env: toolEnv, encoding: 'utf8' });
}

const scripts = html => [...html.matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag);
const config = html => JSON.parse(html.match(/window\.config=(\{.*?\});if\(document\.readyState/)[1]);

for (const [type, expected] of [[undefined, 'info'], ['info', 'info'], ['opt-in', 'opt-in'], ['opt-out', 'opt-out'], ['opt-maybe', 'info']]) {
  test(`Cookie Consent type ${type ?? '(unset)'}`, async t => {
    const { binary } = await getHugo();
    const site = mkdtempSync(path.join(os.tmpdir(), 'loveit-consent-'));
    t.after(() => rmSync(site, { recursive: true, force: true }));
    const result = build(binary, site, type);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(/Unknown params\.cookieconsent\.type "opt-maybe"/.test(result.stderr), type === 'opt-maybe', result.stderr);
    const html = readFileSync(path.join(site, 'public/posts/post/index.html'), 'utf8');
    const options = config(html).cookieconsent;
    assert.equal(options.type, expected);
    assert.equal(options.content.allow, 'Allow');
    assert.equal(options.content.deny, 'Decline');
    assert.equal(options.content.policy, 'Cookie settings');
    const gtag = scripts(html).find(tag => tag.includes('googletagmanager.com/gtag/js?id=G-TEST123'));
    assert.ok(gtag, 'gtag.js');
    if (expected === 'info') {
      // A notice: the analytics run at once, as before.
      assert.doesNotMatch(html, /data-cookieconsent/);
      assert.doesNotMatch(gtag, /text\/plain/);
      assert.match(html, /<noscript><div><img src="https:\/\/mc\.yandex\.ru\/watch\/12345"/);
      assert.doesNotMatch(html, /gtag\('consent'/);
      assert.equal(options.dismissOnScroll, undefined);
    } else {
      // Every analytics script is inert until the visitor allows it; the pixel is gone.
      assert.match(gtag, /^<script type="text\/plain" data-cookieconsent="analytics" src=/);
      const inert = scripts(html).filter(tag => tag.includes('data-cookieconsent="analytics"'));
      assert.equal(inert.length, 3);
      assert.doesNotMatch(html, /mc\.yandex\.ru\/watch/);
      assert.match(html, /gtag\('consent', 'default', \{analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'\}\);\s*gtag\('js'/);
      // Only a click decides, and Decline is a button like Allow.
      assert.equal(options.dismissOnScroll, false);
      assert.equal(options.dismissOnTimeout, false);
      assert.equal(options.dismissOnWindowClick, false);
      assert.equal(options.compliance[expected], '<div class="cc-compliance">{{deny}}{{allow}}</div>');
    }
  });
}
