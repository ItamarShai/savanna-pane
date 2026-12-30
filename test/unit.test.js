// Tests that need no browser. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePNG, encodePNG, resample, fillRect } from '../src/png.js';
import { encodeGIF } from '../src/gif.js';
import { replBody } from '../src/repl.js';
import { textEvents, comboEvents } from '../src/keys.js';
import { normalizeURL, TOOLS } from '../src/tools.js';
import { parseArgs } from '../src/cli.js';
import { handle } from '../src/mcp.js';
import { agentLoop } from '../src/agent.js';
import { explain } from '../src/osa.js';
import { RUNTIME_SOURCE } from '../src/runtime.js';
import { planReveal } from '../src/safari.js';
import { mapClaudeEvent, describeTool, startChat, profileDir, withClaudePath, withPage, newerVersion, friendlyError } from '../src/chat.js';
import { SAFARI_APP } from '../src/brand.js';

const AsyncFunction = (async () => {}).constructor;
const evalRepl = (code) => new AsyncFunction(replBody(code))();

function gradient(w, h) {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = (x * 7) & 255; data[i + 1] = (y * 5) & 255; data[i + 2] = (x + y) & 255; data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}

test('png round trip keeps every pixel', () => {
  const img = gradient(37, 23);
  const back = decodePNG(encodePNG(img));
  assert.equal(back.width, 37);
  assert.equal(back.height, 23);
  assert.ok(back.data.equals(img.data));
});

test('resample crops and averages', () => {
  const img = { width: 4, height: 2, data: Buffer.alloc(32, 255) };
  fillRect(img, 0, 0, 2, 2, [0, 0, 0]);
  const half = resample(img, 0, 0, 4, 2, 2, 1);
  assert.deepEqual([...half.data.subarray(0, 3)], [0, 0, 0]);
  assert.deepEqual([...half.data.subarray(4, 7)], [255, 255, 255]);
  const mixed = resample(img, 1, 0, 2, 2, 1, 1);
  assert.ok(mixed.data[0] > 100 && mixed.data[0] < 150);
});

// A small GIF reader, so the encoder is checked by decoding what it wrote.
function decodeGIF(buf) {
  assert.equal(buf.toString('latin1', 0, 6), 'GIF89a');
  const width = buf.readUInt16LE(6), height = buf.readUInt16LE(8);
  const palette = buf.subarray(13, 13 + 768);
  let p = 13 + 768;
  const frames = [];
  while (buf[p] !== 0x3b) {
    if (buf[p] === 0x21) {
      p += 2;
      while (buf[p]) p += buf[p] + 1;
      p++;
    } else if (buf[p] === 0x2c) {
      p += 10;
      const min = buf[p++];
      const bytes = [];
      while (buf[p]) { bytes.push(...buf.subarray(p + 1, p + 1 + buf[p])); p += buf[p] + 1; }
      p++;
      const clear = 1 << min, eoi = clear + 1;
      let size = min + 1, dict = [], prev = null, cur = 0, bits = 0;
      const out = [];
      const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict[i] = [i]; dict[clear] = []; dict[eoi] = null; size = min + 1; prev = null; };
      reset();
      for (const b of bytes) {
        cur |= b << bits; bits += 8;
        while (bits >= size) {
          const code = cur & ((1 << size) - 1);
          cur >>>= size; bits -= size;
          if (code === clear) { reset(); continue; }
          if (code === eoi) { bits = -1e9; break; }
          let entry;
          if (code < dict.length) entry = dict[code];
          else { assert.equal(code, dict.length, 'bad LZW code'); entry = prev.concat(prev[0]); }
          out.push(...entry);
          if (prev && dict.length < 4096) dict.push(prev.concat(entry[0]));
          if (dict.length === (1 << size) && size < 12) size++;
          prev = entry;
        }
      }
      frames.push(out);
    } else throw new Error('unexpected block ' + buf[p]);
  }
  return { width, height, palette, frames };
}

test('gif encoder output decodes back to the right colours', () => {
  const a = { width: 60, height: 40, data: Buffer.alloc(60 * 40 * 4, 255), delay: 100 };
  fillRect(a, 0, 0, 30, 40, [255, 0, 0]);
  const b = gradient(60, 40);
  b.delay = 200;
  const gif = decodeGIF(encodeGIF([a, b]));
  assert.equal(gif.width, 60);
  assert.equal(gif.frames.length, 2);
  assert.equal(gif.frames[0].length, 2400);
  assert.equal(gif.frames[1].length, 2400);
  const rgb = (frame, x, y) => { const i = frame[y * 60 + x] * 3; return [gif.palette[i], gif.palette[i + 1], gif.palette[i + 2]]; };
  const red = rgb(gif.frames[0], 5, 5), white = rgb(gif.frames[0], 50, 5);
  assert.ok(red[0] > 240 && red[1] < 16 && red[2] < 16, `red was ${red}`);
  assert.ok(white.every((v) => v > 240), `white was ${white}`);
  // Gradient pixels should land near their true colour.
  const got = rgb(gif.frames[1], 20, 10), want = [140, 50, 30];
  assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 40), `gradient pixel was ${got}`);
});

test('repl: last expression is returned', async () => {
  assert.equal(await evalRepl('1 + 1'), 2);
  assert.equal(await evalRepl('const a = 2; a * 21'), 42);
  assert.equal(await evalRepl('const a = 2\nconst b = 3\na + b'), 5);
  assert.equal(await evalRepl('let s = 0; for (const n of [1,2,3]) { s += n }\ns'), 6);
  assert.equal(await evalRepl('"a;b"'), 'a;b');
  assert.deepEqual(await evalRepl('({ a: 1 })'), { a: 1 });
  assert.deepEqual(await evalRepl('[1, 2].map(x => x * 2)'), [2, 4]);
  assert.equal(await evalRepl('`multi\nline;` + 1'), 'multi\nline;1');
});

test('repl: await, statements, and explicit return', async () => {
  assert.equal(await evalRepl('await Promise.resolve(7)'), 7);
  assert.equal(await evalRepl('const v = await Promise.resolve(3); v + 1;'), 4);
  assert.equal(await evalRepl('const x = 5'), undefined);
  assert.equal(await evalRepl('if (true) { 1 }'), undefined);
  assert.equal(await evalRepl('return 9'), 9);
  assert.equal(await evalRepl('function f() { return 4 }\nf()'), 4);
  assert.equal(await evalRepl('// comment\n8 // trailing'), 8);
  assert.equal(await evalRepl(''), undefined);
  assert.throws(() => replBody('const = ;'), SyntaxError);
  await assert.rejects(evalRepl('throw new Error("boom")'), /boom/);
});

test('normalizeURL', () => {
  assert.equal(normalizeURL('example.com'), 'https://example.com');
  assert.equal(normalizeURL('http://a.test/x'), 'http://a.test/x');
  assert.equal(normalizeURL('localhost:3000/app'), 'http://localhost:3000/app');
  assert.equal(normalizeURL('127.0.0.1:8080'), 'http://127.0.0.1:8080');
  assert.equal(normalizeURL('about:blank'), 'about:blank');
  assert.equal(normalizeURL(' Back '), 'back');
  assert.throws(() => normalizeURL('javascript:alert(1)'), /not allowed/);
  assert.throws(() => normalizeURL('file:///etc/passwd'), /off by default/);
  assert.throws(() => normalizeURL(''), /required/);
});

test('cli argument parsing follows the tool schema', () => {
  const computer = TOOLS.find((t) => t.name === 'computer');
  const a = parseArgs(['--tabId', '3', '--action', 'left_click', '--coordinate', '100,200', '--session', 'x'], computer);
  assert.deepEqual(a.input, { tabId: 3, action: 'left_click', coordinate: [100, 200] });
  assert.equal(a.opts.session, 'x');
  const b = parseArgs(['--tab-id=4', '--action', 'screenshot', '--save_to_disk', '--out', 'a.jpg'], computer);
  assert.deepEqual(b.input, { tabId: 4, action: 'screenshot', save_to_disk: true });
  assert.equal(b.opts.out, 'a.jpg');
  const c = parseArgs(['--tabId', '1', '--action', 'type', '--text', '12345'], computer);
  assert.equal(c.input.text, '12345');
  const form = TOOLS.find((t) => t.name === 'form_input');
  assert.equal(parseArgs(['--ref', 'ref_1', '--value', 'true', '--tabId', '1'], form).input.value, true);
  assert.equal(parseArgs(['--ref', 'ref_1', '--value', 'hello', '--tabId', '1'], form).input.value, 'hello');
  const ctx = TOOLS.find((t) => t.name === 'tabs_context_mcp');
  assert.deepEqual(parseArgs(['--createIfEmpty'], ctx).input, { createIfEmpty: true });
  assert.deepEqual(parseArgs(['--createIfEmpty', 'true'], ctx).input, { createIfEmpty: true });
  assert.deepEqual(parseArgs(['--createIfEmpty', 'FALSE'], ctx).input, { createIfEmpty: false });
  assert.deepEqual(parseArgs(['--createIfEmpty', '--session', 'x'], ctx).input, { createIfEmpty: true });
  assert.deepEqual(parseArgs(['--json', '{"createIfEmpty":true}'], ctx).input, { createIfEmpty: true });
  assert.throws(() => parseArgs(['--nope', '1'], ctx), /Unknown option/);
});

test('Session uses the transport it is given', async () => {
  const { createTransport, AppleScriptTransport } = await import('../src/transport.js');
  const { Session } = await import('../src/session.js');
  assert.ok(createTransport({ SAFARI_APP_TRANSPORT: "applescript" }) instanceof AppleScriptTransport);
  assert.throws(() => createTransport({ SAFARI_APP_TRANSPORT: 'nope' }), /Unknown SAFARI_APP_TRANSPORT/);
  const calls = [];
  const fake = new Proxy({ name: 'fake' }, {
    get: (o, k) => (k in o ? o[k] : async (...args) => { calls.push([k, ...args]); return k === 'listTabs' ? null : 'x'; })
  });
  const s = new Session({ transport: fake });
  assert.equal(s.transport, fake);
  s.state.windowId = 7;
  await s.sync();
  assert.deepEqual(calls[0], ['listTabs', 7]);
});

test('tool list matches the Claude in Chrome tool names', () => {
  const names = TOOLS.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'browser_batch', 'computer', 'file_upload', 'find', 'form_input', 'get_page_text', 'gif_creator', 'javascript_tool',
    'list_connected_browsers', 'navigate', 'read_console_messages', 'read_network_requests', 'read_page', 'resize_window',
    'select_browser', 'switch_browser', 'tabs_close_mcp', 'tabs_context_mcp', 'tabs_create_mcp', 'upload_image'
  ]);
  for (const t of TOOLS) {
    assert.equal(t.inputSchema.type, 'object');
    for (const r of t.inputSchema.required || []) assert.ok(t.inputSchema.properties[r], `${t.name}.${r}`);
  }
});

test('mcp protocol basics', async () => {
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, null);
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, SAFARI_APP.id);
  const unknownVersion = await handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, null);
  assert.equal(unknownVersion.result.protocolVersion, '2025-06-18');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, null), null);
  const list = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, null);
  assert.equal(list.result.tools.length, 20);
  assert.ok(list.result.tools.every((t) => t.inputSchema && t.description));
  const missing = await handle({ jsonrpc: '2.0', id: 4, method: 'nope/nope' }, null);
  assert.equal(missing.error.code, -32601);
  const bad = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'not_a_tool' } }, null);
  assert.equal(bad.result.isError, true);
});

test('osascript errors become setup instructions', () => {
  assert.equal(explain("execution error: Safari got an error: You must enable 'Allow JavaScript from Apple Events' in the Developer section (8)").code, 'JS_DISABLED');
  assert.equal(explain('execution error: Not authorized to send Apple events to Safari. (-1743)').code, 'NOT_AUTHORIZED');
  assert.equal(explain('execution error: Safari got an error: AppleEvent timed out. (-1712)').code, 'TIMEOUT');
  assert.match(explain('12:20: execution error: Something odd (-99)').message, /Something odd/);
});

test('page runtime is self-contained and never uses eval', () => {
  assert.ok(RUNTIME_SOURCE.startsWith('function pageRuntime'));
  assert.ok(!/\beval\s*\(|new Function\s*\(/.test(RUNTIME_SOURCE));
  new Function(`return (${RUNTIME_SOURCE})`);
});

test('api agent loop runs tools and stops at end_turn', async () => {
  const seen = [];
  const replies = [
    { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Listing browsers.' }, { type: 'tool_use', id: 't1', name: 'select_browser', input: { deviceId: 'safari-local' } }, { type: 'tool_use', id: 't2', name: 'select_browser', input: { deviceId: 'other' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'All done.' }] }
  ];
  const client = { beta: { messages: { create: async (req) => { seen.push(JSON.parse(JSON.stringify(req))); return replies.shift(); } } } };
  const out = await agentLoop({ client, session: null, task: 'do it' });
  assert.equal(out.ok, true);
  assert.equal(out.text, 'All done.');
  assert.equal(seen[0].model, 'claude-opus-5-5');
  assert.equal(seen[0].tools.length, 20);
  const results = seen[1].messages[2].content;
  assert.equal(results.length, 2);
  assert.equal(results[0].tool_use_id, 't1');
  assert.equal(results[0].is_error, undefined);
  assert.equal(results[1].is_error, true);
  const refused = { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } };
  assert.equal((await agentLoop({ client: refused, session: null, task: 'x' })).ok, false);
});

test('planReveal slides the window only as far as needed to show a corner', () => {
  const screen = [{ x: 0, y: 39, w: 1800, h: 1130 }];
  const mine = { x: 300, y: 100, w: 1280, h: 900 };
  // A maximized window in front: nothing is free.
  assert.deepEqual(planReveal(mine, [{ x: 0, y: 39, w: 1800, h: 1130 }], screen), { state: 'covered' });
  // Nothing in front: already visible, so no move.
  assert.deepEqual(planReveal(mine, [], screen), { state: 'visible' });
  // A window in front that leaves part of ours showing.
  assert.deepEqual(planReveal(mine, [{ x: 0, y: 39, w: 900, h: 1130 }], screen), { state: 'visible' });
  // A front window covering the left 1600pt: slide right until 32pt of ours is in the free strip.
  const plan = planReveal(mine, [{ x: 0, y: 39, w: 1600, h: 1130 }], screen);
  assert.equal(plan.state, 'moved');
  assert.equal(plan.dy, 0);
  const right = mine.x + plan.dx + mine.w;
  assert.ok(right >= 1632 && right <= 1664, `right edge ended at ${right}`);
  // Free space only on a second display to the right.
  const two = [{ x: 0, y: 39, w: 1800, h: 1130 }, { x: 1800, y: 0, w: 1920, h: 1080 }];
  const far = planReveal(mine, [{ x: 0, y: 39, w: 1800, h: 1130 }], two);
  assert.equal(far.state, 'moved');
  assert.ok(mine.x + far.dx + mine.w > 1800);
});

test('chat: tool calls are described in plain words', () => {
  assert.equal(describeTool('mcp__safari__navigate', { url: 'https://en.wikipedia.org/wiki/Cat' }), 'Opened en.wikipedia.org');
  assert.equal(describeTool('mcp__safari__navigate', { url: 'example.com' }), 'Opened example.com');
  assert.equal(describeTool('mcp__safari__computer', { action: 'type', text: 'hello' }), 'Typed "hello"');
  assert.equal(describeTool('mcp__safari__computer', { action: 'left_click', ref: 'ref_1' }), 'Clicked');
  assert.equal(describeTool('mcp__safari__find', { query: 'search box' }), 'Looked for "search box"');
  assert.equal(describeTool('mcp__safari__browser_batch', { actions: [{ name: 'navigate', input: { url: 'a.com' } }, { name: 'find', input: {} }, { name: 'computer', input: {} }] }), 'Opened a.com, then 2 more steps');
});

test('chat: Claude Code stream events become page events', () => {
  const state = { sessionId: null, tools: {}, streamed: false };
  const feed = (m) => mapClaudeEvent(m, state);
  assert.deepEqual(feed({ type: 'system', subtype: 'hook_started', session_id: 's1' }), []);
  assert.deepEqual(feed({ type: 'system', subtype: 'init', model: 'claude-opus-5-5', session_id: 's1' }), [{ type: 'init', model: 'claude-opus-5-5' }]);
  assert.equal(state.sessionId, 's1');
  assert.deepEqual(feed({ type: 'stream_event', event: { type: 'message_start' } }), [{ type: 'break' }]);
  assert.deepEqual(feed({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } } }), [{ type: 'text', text: 'Hi' }]);
  // The full assistant message repeats streamed text, so only its tool calls are forwarded.
  const tool = feed({ type: 'assistant', message: { content: [{ type: 'text', text: 'Hi' }, { type: 'tool_use', id: 't1', name: 'mcp__safari__navigate', input: { url: 'example.com' } }] } });
  assert.deepEqual(tool, [{ type: 'tool', id: 't1', label: 'Opened example.com' }]);
  assert.deepEqual(feed({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: [{ type: 'text', text: 'Tab 9 does not exist.' }] }] } }),
    [{ type: 'tool_done', id: 't1', ok: false, note: 'Tab 9 does not exist.' }]);
  // Without partial deltas, whole text blocks are forwarded.
  assert.deepEqual(feed({ type: 'assistant', message: { content: [{ type: 'text', text: 'Whole' }] } }), [{ type: 'break' }, { type: 'text', text: 'Whole' }]);
  assert.deepEqual(feed({ type: 'result', is_error: false, result: 'x' }), [{ type: 'done', ok: true, error: '' }]);
  assert.deepEqual(feed({ type: 'result', is_error: true, result: 'Something else failed' }), [{ type: 'done', ok: false, error: 'Something else failed' }]);
  assert.match(feed({ type: 'result', is_error: true, result: 'Not logged in' })[0].error, /claude auth login/);
});

test('chat server only answers this machine with the right token', { skip: process.platform !== 'darwin' ? 'macOS only' : false }, async () => {
  const chat = await startChat({ open: false });
  try {
    const base = `http://127.0.0.1:${chat.port}`;
    assert.equal((await fetch(`${base}/api/status`)).status, 403);
    assert.equal((await fetch(`${base}/api/status`, { headers: { 'x-chat-token': 'wrong' } })).status, 403);
    assert.equal((await fetch(`${base}/?t=nope`)).status, 403);
    const ok = await fetch(`${base}/api/status`, { headers: { 'x-chat-token': chat.token } });
    assert.equal(ok.status, 200);
    const status = await ok.json();
    assert.equal(typeof status.signedIn, 'boolean');
    assert.equal(status.busy, false);
    const page = await fetch(chat.url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Claude in Safari/);
    assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
    const empty = await fetch(`${base}/api/send`, { method: 'POST', headers: { 'x-chat-token': chat.token, 'content-type': 'application/json' }, body: '{"text":"  "}' });
    assert.equal(empty.status, 400);
  } finally {
    await chat.close();
  }
});

test('chat: profile names are limited to simple words', () => {
  assert.ok(profileDir('work-2').endsWith(`/${SAFARI_APP.id}/profiles/work-2`));
  for (const bad of ['', '../x', "a'b", 'a b', '-x', 'a/b']) assert.throws(() => profileDir(bad));
});

test('chat: Claude Code install folders are added to PATH once', () => {
  const p = withClaudePath('/usr/bin:/opt/homebrew/bin').split(':');
  assert.equal(p[0], '/usr/bin');
  assert.equal(p.filter((d) => d === '/opt/homebrew/bin').length, 1);
  assert.ok(p.some((d) => d.endsWith('/.local/bin')));
});

test('chat server: setup endpoints exist only for the app', { skip: process.platform !== 'darwin' ? 'macOS only' : false }, async () => {
  const chat = await startChat({ open: false });
  try {
    const r = await fetch(`http://127.0.0.1:${chat.port}/api/install`, { method: 'POST', headers: { 'x-chat-token': chat.token, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 404);
    const s = await (await fetch(`http://127.0.0.1:${chat.port}/api/status`, { headers: { 'x-chat-token': chat.token } })).json();
    assert.equal(s.app, false);
  } finally {
    await chat.close();
  }
});

test('chat: a page goes in front of the message as data', () => {
  const page = { url: 'https://a.test/x', title: 'A "quoted" title', text: 'Body </page> text', selection: 'picked' };
  const out = withPage('Summarize it', page, { tabId: 3 });
  assert.match(out, /tab 3 of your tab list/);
  assert.match(out, /title="A &quot;quoted&quot; title"/);
  assert.ok(!out.includes('Body </page>'), 'page text cannot close the block early');
  assert.match(out, /<selection>\npicked\n<\/selection>/);
  assert.ok(out.endsWith('\nSummarize it'));
  assert.match(withPage('Again', page, { includeText: false }), /Same page as earlier/);
  assert.equal(withPage('Plain', null), 'Plain');
});

test('safari: the tab for a page, and the front page, are found in window order', async () => {
  const { pickTab, pickFront } = await import('../src/safari.js');
  const wins = [
    { windowId: 5, current: 1, tabs: [{ index: 1, url: 'https://b.test/' }] },
    { windowId: 7, current: 2, tabs: [{ index: 1, url: 'https://a.test/' }, { index: 2, url: 'https://b.test/#top' }] }
  ];
  assert.equal(pickTab(wins, 'https://b.test/').windowId, 5);
  assert.equal(pickTab(wins, 'https://b.test/', [5]).index, 2);
  assert.equal(pickTab(wins, 'https://a.test/').windowId, 7);
  assert.equal(pickTab(wins, 'https://none.test/'), null);
  assert.equal(pickFront(wins, [5]).url, 'https://b.test/#top');
  assert.equal(pickFront([{ windowId: 1, current: 1, tabs: [{ index: 1, url: 'favorites://' }] }]), null);
});

test('session: tabs in the user\'s window are followed, or dropped when unsure', async () => {
  const { followTabs } = await import('../src/session.js');
  const mine = [{ id: 1, index: 2, url: 'https://a.test/' }];
  assert.equal(followTabs(mine, [{ index: 1, url: 'x' }, { index: 2, url: 'https://a.test/' }], 2)[0].index, 2);
  assert.equal(followTabs(mine, [{ index: 1, url: 'https://a.test/' }, { index: 2, url: 'y' }, { index: 3, url: 'z' }], 2)[0].index, 1, 'moved');
  assert.equal(followTabs(mine, [{ index: 1, url: 'x' }, { index: 2, url: 'https://b.test/' }], 2)[0].url, 'https://b.test/', 'navigated');
  assert.equal(followTabs(mine, [{ index: 1, url: 'x' }, { index: 2, url: 'z' }], 3).length, 0, 'closed');
});

test('chat server: the sidebar can poll for events and load the script without the token', { skip: process.platform !== 'darwin' ? 'macOS only' : false }, async () => {
  const chat = await startChat({ open: false });
  try {
    const base = `http://127.0.0.1:${chat.port}`;
    const h = { 'x-chat-token': chat.token };
    const ui = await fetch(`${base}/ui.js`);
    assert.equal(ui.status, 200);
    assert.match(await ui.text(), /SafariAppTransport/);
    let p = await (await fetch(`${base}/api/poll?since=0&epoch=0`, { headers: h })).json();
    assert.equal(p.replay, true);
    await fetch(`${base}/api/new`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: '{}' });
    const p2 = await (await fetch(`${base}/api/poll?since=${p.last}&epoch=${p.epoch}`, { headers: h })).json();
    assert.equal(p2.replay, true, 'a new chat starts a new epoch');
    assert.ok(p2.events.some((e) => e.type === 'reset'));
    const p3 = await (await fetch(`${base}/api/poll?since=${p2.last}&epoch=${p2.epoch}`, { headers: h })).json();
    assert.ok(!p3.replay);
    assert.equal(p3.events.length, 0);
    assert.equal((await fetch(`${base}/api/poll`)).status, 403);
  } finally {
    await chat.close();
  }
});

test('chat: release versions compare as numbers', () => {
  assert.equal(newerVersion('v0.10.0', '0.9.3'), true);
  assert.equal(newerVersion('v0.7.0', '0.7.0'), false);
  assert.equal(newerVersion('v0.6.9', '0.7.0'), false);
  assert.equal(newerVersion('1.0.0-beta', '0.9.0'), true);
  assert.equal(newerVersion('', '0.1.0'), false);
});

test('chat: Claude Code errors become plain instructions, shown once', () => {
  assert.match(friendlyError('Invalid API key · Fix external API key', { app: true }), /Remove API Key/);
  assert.match(friendlyError('Invalid API key', { app: false }), /ANTHROPIC_API_KEY/);
  assert.match(friendlyError('Not logged in · Please run /login', { app: true }), /Sign in/);
  assert.equal(friendlyError('Claude usage limit reached. Resets 5pm'), 'Claude usage limit reached. Resets 5pm');
  const state = { tools: {}, app: true };
  const synthetic = { type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'Invalid API key' }] } };
  assert.deepEqual(mapClaudeEvent(synthetic, state), []);
  const done = mapClaudeEvent({ type: 'result', is_error: true, result: 'Invalid API key · Fix external API key' }, state);
  assert.match(done[0].error, /Remove API Key/);
});

test('the app name lives only in brand.json', async () => {
  const { fillBrand } = await import('../src/brand.js');
  const { findStrays, syncPackage } = await import('../scripts/brand.js');
  const b = { name: 'Testapp', id: 'testapp', bundleId: 'com.example.testapp', repository: 'https://github.com/me/testapp', homepage: '' };
  assert.equal(fillBrand('{{SAFARI_APP}} ({{SAFARI_APP_ID}}, {{SAFARI_APP_BUNDLE_ID}}) {{SAFARI_APP_REPOSITORY}}', b),
    'Testapp (testapp, com.example.testapp) https://github.com/me/testapp');
  const files = { 'src/a.js': 'const t = "Testapp";', 'src/b.js': 'SAFARI_APP.name', 'README.md': 'Testapp', 'src/c.js': '// ' + 'safari' + '-mcp' };
  const strays = findStrays(Object.keys(files), (f) => files[f], b);
  assert.deepEqual(strays, ['src/a.js:1: "Testapp"', 'src/a.js:1: "testapp"', 'src/c.js:1: "' + 'safari' + '-mcp"']);
  const pkg = syncPackage({ name: 'old', bin: { old: 'x' }, files: ['src'] }, b);
  assert.equal(pkg.name, 'testapp');
  assert.deepEqual(pkg.bin, { testapp: 'bin/safari-app.js' });
  assert.equal(pkg.repository.url, 'git+https://github.com/me/testapp.git');
  assert.ok(pkg.files.includes('brand.json'));
});

test('bridge hub hands jobs to the extension and returns its results', async () => {
  const { BridgeHub } = await import('../src/bridge.js');
  const hub = new BridgeHub({ jobTimeout: 500 });
  assert.equal(hub.connected, false);
  // A job submitted before the extension polls waits in the queue.
  const first = hub.submit('newTab', { url: 'https://example.com' });
  const job = await hub.next({ wait: 50, info: { version: '1' } });
  assert.deepEqual({ op: job.op, args: job.args }, { op: 'newTab', args: { url: 'https://example.com' } });
  assert.equal(hub.connected, true);
  assert.equal(hub.complete(job.id, { ok: true, value: { tabId: 7 } }), true);
  assert.deepEqual(await first, { tabId: 7 });
  // A poll already waiting gets the next job at once.
  const waiting = hub.next({ wait: 1000 });
  const second = hub.submit('ping');
  const j2 = await waiting;
  hub.complete(j2.id, { ok: false, error: 'no such op' });
  await assert.rejects(second, /no such op/);
  // Nothing to do: the poll ends empty. Nobody answers: the job times out.
  assert.equal(await hub.next({ wait: 10 }), null);
  await assert.rejects(hub.submit('ping', {}, { timeout: 20 }), (e) => e.code === 'TIMEOUT');
  assert.equal(hub.complete(999, { ok: true }), false);
  hub.close();
});

test('extension transport opens a tab through the app', async () => {
  const { ExtensionTransport, findServerFile } = await import('../src/transport.js');
  const { BridgeHub } = await import('../src/bridge.js');
  const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'bridge-'));
  // The app's server details, where the app group container would be.
  const group = join(dir, 'Library', 'Group Containers', `group.${SAFARI_APP.bundleId}`);
  mkdirSync(group, { recursive: true });
  writeFileSync(join(group, 'server.json'), JSON.stringify({ port: 1234, token: 'tok' }));
  assert.equal(findServerFile({}, dir), join(group, 'server.json'));
  assert.equal(findServerFile({}, join(dir, 'nowhere')), null);
  // A stand-in for the app's HTTP routes, backed by a real hub.
  const hub = new BridgeHub({ jobTimeout: 1000 });
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push([init.method, new URL(url).pathname, init.headers['x-chat-token']]);
    const body = init.body ? JSON.parse(init.body) : {};
    let out;
    if (url.endsWith('/api/bridge/status')) out = hub.status();
    else {
      try { out = { ok: true, value: await hub.submit(body.op, body.args, { timeout: body.timeout }) }; }
      catch (e) { out = { ok: false, error: e.message, code: e.code }; }
    }
    return { ok: true, status: 200, json: async () => out };
  };
  // A stand-in for the extension: answers one newTab job.
  const ext = (async () => {
    const job = await hub.next({ wait: 1000, info: { version: '9' } });
    hub.complete(job.id, { ok: true, value: { tabId: 42, windowId: 3, index: 1, url: job.args.url } });
  })();
  const t = new ExtensionTransport({ env: { SAFARI_APP_SERVER_FILE: join(group, 'server.json') }, fetchImpl });
  assert.equal(t.name, 'extension');
  const tab = await t.openTab({ url: 'https://example.com' });
  await ext;
  assert.deepEqual(tab, { tabId: 42, windowId: 3, index: 1, url: 'https://example.com' });
  assert.deepEqual(seen[0], ['POST', '/api/bridge/submit', 'tok']);
  assert.equal((await t.status()).connected, true);
  // No extension polling: the job fails with a clear message instead of hanging.
  await assert.rejects(new ExtensionTransport({ env: { SAFARI_APP_SERVER_FILE: join(group, 'server.json') }, fetchImpl }).job('ping', {}, 50), /did not finish|not connected/);
  // No app: a plain "not running".
  await assert.rejects(new ExtensionTransport({ env: { SAFARI_APP_SERVER_FILE: join(dir, 'missing.json') } }).openTab(), (e) => e.code === 'NOT_RUNNING');
  hub.close();
});

test('extension transport: page scripts and their errors match AppleScript\'s', async () => {
  const { ExtensionTransport } = await import('../src/transport.js');
  const t = new ExtensionTransport({ env: {} });
  const calls = [];
  let answer;
  t.job = async (op, args) => { calls.push([op, args]); return answer; };
  answer = { value: 'hello' };
  assert.equal(await t.run(7, 2, '1+1', 3), 'hello');
  assert.deepEqual(calls[0], ['run', { windowId: 7, index: 2, source: '1+1', expectCount: 3 }]);
  for (const code of ['NOWINDOW', 'COUNT', 'NOVALUE', 'NOACCESS']) {
    answer = { code, host: 'example.com' };
    await assert.rejects(t.run(7, 1, 'x'), (e) => e.code === code);
  }
  answer = { code: 'NOACCESS', host: 'example.com' };
  await assert.rejects(t.run(7, 1, 'x'), /not allowed on example\.com/);
  answer = { windowId: 99 };
  assert.equal(await t.newWindow(800, 600), 99);
  assert.deepEqual(calls.at(-1), ['newWindow', { width: 800, height: 600, x: -1, y: -1 }]);
  answer = { tabId: 5, windowId: 99, index: 2, url: 'about:blank' };
  assert.equal(await t.newTab(99), 3);
  assert.deepEqual(await t.reveal(99), { moved: false });
});

test('session tells the runtime to use page-world hooks only on the extension transport', async () => {
  const { ExtensionTransport, AppleScriptTransport } = await import('../src/transport.js');
  const { Session } = await import('../src/session.js');
  assert.equal(new Session({ name: 'iso-a', transport: new ExtensionTransport({ env: {} }) }).cfg.isolated, true);
  assert.equal(new Session({ name: 'iso-b', transport: new AppleScriptTransport() }).cfg.isolated, false);
});

test('page hooks are a self-contained script without eval', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/page-hooks.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(src));
  assert.doesNotMatch(src, /\beval\(|new Function/);
  assert.match(src, /__safariAppHook/);
});

test('javascript_tool runs in the page world on the extension, and falls back where blocked', async () => {
  const tool = TOOLS.find((t) => t.name === 'javascript_tool');
  const sent = [];
  let answer;
  const s = {
    state: { windowId: 4 },
    transport: { runInPage: async (w, i, src) => { sent.push([w, i, src]); return answer; } },
    tab: async () => ({ index: 2 }),
    settle: async () => false,
    friendly: (e) => e,
    page: async (id, fn) => (fn === 'function(){return 1}' ? 1 : 'from isolated')
  };
  const run = (code) => tool.run(s, { action: 'javascript_exec', text: code, tabId: 1 });
  answer = { value: 'page says hi' };
  assert.equal((await run('window.mw'))[0].text, 'page says hi');
  assert.equal(sent[0][0], 4);
  assert.equal(sent[0][1], 2);
  assert.match(sent[0][2], /^\(async function\(\)\{[\s\S]*window\.mw[\s\S]*\}\)\.call\(window\)$/);
  answer = { error: 'TypeError: x is undefined' };
  await assert.rejects(run('x.y'), /TypeError: x is undefined/);
  answer = { blocked: 'Refused to evaluate a string' };
  const out = (await run('document.title'))[0].text;
  assert.match(out, /^from isolated/);
  assert.match(out, /isolated world/);
});

test('past chats are saved compactly, listed newest first, and removed', async () => {
  const { ChatStore, compactEvents, titleOf } = await import('../src/chats.js');
  const { mkdtempSync, readdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const events = [
    { seq: 1, type: 'init', model: 'x' },
    { seq: 2, type: 'user', text: '  Summarize\n this page please ', page: { title: 'T', url: 'https://a.b' } },
    { seq: 3, type: 'break' },
    { seq: 4, type: 'text', text: 'Hel' }, { seq: 5, type: 'text', text: 'lo' },
    { seq: 6, type: 'tool', id: 't1', label: 'Read the page' },
    { seq: 7, type: 'text', text: 'Done.' },
    { seq: 8, type: 'done', ok: true, error: '' }
  ];
  const c = compactEvents(events);
  assert.deepEqual(c.map((e) => e.type), ['user', 'break', 'text', 'tool', 'text', 'done']);
  assert.equal(c[2].text, 'Hello');
  assert.ok(c.every((e) => e.seq === undefined));
  assert.equal(titleOf(c), 'Summarize this page please');
  assert.equal(titleOf([]), 'Untitled chat');
  assert.equal(titleOf([{ type: 'user', text: 'x'.repeat(200) }]).length, 80);

  const dir = join(mkdtempSync(join(tmpdir(), 'chats-')), 'chats');
  const store = new ChatStore(dir);
  assert.deepEqual(store.list(), []);
  const a = store.newId(), b = store.newId();
  store.save({ id: a, sessionId: 's-a', events }, 1000);
  store.save({ id: b, events: [{ type: 'user', text: 'second' }] }, 2000);
  assert.deepEqual(store.list().map((x) => x.id), [b, a]);
  const loaded = store.load(a);
  assert.equal(loaded.sessionId, 's-a');
  assert.equal(loaded.title, 'Summarize this page please');
  assert.equal(loaded.events.length, 6);
  assert.ok(!readdirSync(dir).some((n) => n.endsWith('.tmp')));
  assert.throws(() => store.load('../etc/passwd'), /Unknown chat/);
  assert.equal(store.remove(a), true);
  assert.equal(store.remove(a), false);
  assert.deepEqual(store.list().map((x) => x.id), [b]);
});

test('bridge hub resends a job that was never acknowledged, and skips closed polls', async () => {
  const { BridgeHub } = await import('../src/bridge.js');
  const hub = new BridgeHub({ jobTimeout: 2000, ackTimeout: 50 });
  // A poll whose connection closed is not handed the job.
  const gone = new AbortController();
  const dead = hub.next({ wait: 1000, signal: gone.signal });
  gone.abort();
  assert.equal(await dead, null);
  const result = hub.submit('ping');
  // First delivery is "lost": taken, never acknowledged.
  const first = await hub.next({ wait: 500 });
  assert.equal(first.op, 'ping');
  // After the ack timeout it is handed out again; this time it is acknowledged and finished.
  const second = await hub.next({ wait: 500 });
  assert.equal(second.id, first.id);
  assert.equal(hub.ack(second.id), true);
  hub.complete(second.id, { ok: true, value: 'pong' });
  assert.equal(await result, 'pong');
  // An acknowledged job is not resent.
  const r2 = hub.submit('ping');
  const j = await hub.next({ wait: 500 });
  hub.ack(j.id);
  assert.equal(await hub.next({ wait: 150 }), null);
  hub.complete(j.id, { ok: true, value: 1 });
  assert.equal(await r2, 1);
  hub.close();
});

test('navigating to a site the extension is not allowed on says so at once', async () => {
  const { Session } = await import('../src/session.js');
  const { ExtensionTransport } = await import('../src/transport.js');
  const { callTool } = await import('../src/tools.js');
  const ext = new ExtensionTransport({ env: {} });
  let url = 'https://ok.test/';
  const fake = {
    name: 'extension',
    listTabs: async () => ({ current: 1, tabs: [{ index: 1, url, title: 'T' }] }),
    setURL: async (w, i, u) => { url = u; },
    run: async () => { if (url.includes('locked.test')) ext.fail({ code: 'NOACCESS', host: 'locked.test' }); return 'complete|1|' + url; }
  };
  const s = new Session({ transport: fake });
  s.state.windowId = 3;
  s.state.tabs = [{ id: 1, index: 1, url, title: 'T' }];
  const t0 = Date.now();
  const r = await callTool(s, 'navigate', { url: 'https://locked.test/', tabId: 1 });
  const text = r.content.map((c) => c.text || '').join(' ');
  assert.ok(Date.now() - t0 < 2000, `answered quickly (${Date.now() - t0} ms)`);
  assert.match(text, /not allowed on locked\.test/);
  assert.match(text, /Safari Settings > Websites/);
  assert.doesNotMatch(text, /error page, a PDF/);
});

test('bridge hub sends each job to the extension copy (Safari profile) that can do it', async () => {
  const { BridgeHub } = await import('../src/bridge.js');
  const hub = new BridgeHub({ jobTimeout: 2000, ackTimeout: 5000 });
  const personal = { instance: 'p', windows: [10, 11], focusedAt: 2000 };
  const work = { instance: 'w', windows: [20], focusedAt: 1000 };
  // Both copies are waiting.
  hub.hello(personal); hub.hello(work);
  const finish = async (info, expectOp) => {
    const j = await hub.next({ wait: 300, info });
    if (expectOp === null) { assert.equal(j, null); return null; }
    assert.equal(j && j.op, expectOp, `${info.instance} got ${j && j.op}`);
    hub.ack(j.id); hub.complete(j.id, { ok: true, value: info.instance });
    return j;
  };
  // A job about window 20 goes to Work, even though Personal is asking too.
  const r1 = hub.submit('listTabs', { windowId: 20 });
  await finish(personal, null);
  await finish(work, 'listTabs');
  assert.equal(await r1, 'w');
  // A job about no window goes to the profile focused last (Personal).
  const r2 = hub.submit('allTabs', {});
  await finish(work, null);
  await finish(personal, 'allTabs');
  assert.equal(await r2, 'p');
  // Work gains focus: now Work gets those jobs.
  hub.hello({ ...work, focusedAt: 3000 });
  const r3 = hub.submit('newWindow', {});
  const j3 = await hub.next({ wait: 300, info: { ...work, focusedAt: 3000 } });
  assert.equal(j3.op, 'newWindow');
  hub.ack(j3.id); hub.complete(j3.id, { ok: true, value: { windowId: 21 } });
  await r3;
  // The new window belongs to Work right away.
  const r4 = hub.submit('run', { windowId: 21 });
  await finish(personal, null);
  await finish({ ...work, focusedAt: 3000 }, 'run');
  await r4;
  // A waiting poll gets a job routed to it as soon as it is submitted.
  const waiting = hub.next({ wait: 1000, info: personal });
  const r5 = hub.submit('setURL', { windowId: 11 });
  const j5 = await waiting;
  assert.equal(j5.op, 'setURL');
  hub.ack(j5.id); hub.complete(j5.id, { ok: true, value: 1 });
  await r5;
  assert.equal(hub.status().instances.length, 2);
  hub.close();
});

test('a site whose address Safari hides is reported as not allowed, by name', async () => {
  const { Session } = await import('../src/session.js');
  const { ExtensionTransport } = await import('../src/transport.js');
  const { callTool } = await import('../src/tools.js');
  const ext = new ExtensionTransport({ env: {} });
  let url = 'https://ok.test/';
  const fake = {
    name: 'extension',
    listTabs: async () => ({ current: 1, tabs: [{ index: 1, url: url.includes('hidden.test') ? '' : url, title: '' }] }),
    setURL: async (w, i, u) => { url = u; },
    run: async () => { if (url.includes('hidden.test')) ext.fail({ code: 'HIDDEN' }); return 'complete|1|' + url; }
  };
  const s = new Session({ transport: fake });
  s.state.windowId = 3;
  s.state.tabs = [{ id: 1, index: 1, url, title: 'T' }];
  const t0 = Date.now();
  const nav = (await callTool(s, 'navigate', { url: 'https://hidden.test/', tabId: 1 })).content.map((c) => c.text || '').join(' ');
  assert.ok(Date.now() - t0 < 5000, `answered within the grace period (${Date.now() - t0} ms)`);
  assert.match(nav, /not allowed on hidden\.test/);
  const other = await callTool(s, 'get_page_text', { tabId: 1 });
  assert.ok(other.isError);
  assert.match(other.content[0].text, /empty start page, or a website .* not allowed on yet/);
});

test('transport: auto picks the extension when the app is running, AppleScript otherwise', async () => {
  const { createTransport } = await import('../src/transport.js');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = mkdtempSync(join(tmpdir(), 'auto-'));
  assert.equal(createTransport({}, home).name, 'applescript');
  const file = join(home, 'server.json');
  writeFileSync(file, JSON.stringify({ port: 1, token: 't' }));
  assert.equal(createTransport({ SAFARI_APP_SERVER_FILE: file }, home).name, 'extension');
  assert.equal(createTransport({ SAFARI_APP_SERVER_FILE: file, SAFARI_APP_TRANSPORT: 'applescript' }, home).name, 'applescript');
  writeFileSync(file, '{}');
  assert.equal(createTransport({ SAFARI_APP_SERVER_FILE: file }, home).name, 'applescript');
});

test('site gate: asks once per site, remembers "Always allow", forgets the rest with a new chat', async () => {
  const { SiteGate, siteOf } = await import('../src/sites.js');
  const { mkdtempSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  assert.equal(siteOf('https://www.Example.com/a?b'), 'example.com');
  assert.equal(siteOf('about:blank'), '');
  const file = join(mkdtempSync(join(tmpdir(), 'sites-')), 'sites.json');
  const events = [];
  const g = new SiteGate({ file, emit: (e) => events.push(e) });
  const first = g.ask('a.test', { wait: 50 });
  const again = g.ask('a.test', { wait: 50 });
  assert.equal(events.filter((e) => e.type === 'site_ask').length, 1, 'one question for two asks');
  assert.deepEqual(await first, { pending: events[0].id });
  assert.deepEqual(await again, { pending: events[0].id });
  const waiting = g.ask('a.test', { id: events[0].id, wait: 5000 });
  assert.ok(g.answer(events[0].id, 'once'));
  assert.deepEqual(await waiting, { answer: 'allow' });
  assert.deepEqual(await g.ask('a.test'), { answer: 'allow' });
  // Don't allow sticks for the chat.
  g.ask('b.test', { wait: 10 });
  g.answer(events.find((e) => e.site === 'b.test').id, 'deny');
  assert.deepEqual(await g.ask('b.test'), { answer: 'deny' });
  // Always allow is saved; a new chat keeps it and forgets the others.
  g.ask('c.test', { wait: 10 });
  g.answer(events.find((e) => e.site === 'c.test' && e.type === 'site_ask').id, 'always');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).always, ['c.test']);
  g.newChat();
  assert.equal(g.allowed('a.test'), false);
  assert.equal(g.allowed('c.test'), true);
  assert.equal(new SiteGate({ file, emit: () => {} }).allowed('c.test'), true, 'read back from the file');
  // Stop counts as Don't allow.
  const p = g.ask('d.test', { wait: 5000 });
  g.stopAll();
  assert.deepEqual(await p, { answer: 'deny' });
});

test('tools ask about the site they would work on, and stop when the user says no', async () => {
  const { callTool } = await import('../src/tools.js');
  const asked = [];
  const s = {
    askSites: async (site) => { asked.push(site); if (site === 'no.test') throw new Error('The user did not allow Claude to work on no.test.'); },
    currentUrl: async () => 'https://www.no.test/page',
    navigate: async () => { throw new Error('should not navigate'); }
  };
  const r = await callTool(s, 'navigate', { url: 'no.test/x', tabId: 1 });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /did not allow Claude to work on no\.test/);
  const r2 = await callTool(s, 'get_page_text', { tabId: 1 });
  assert.equal(r2.isError, true);
  assert.deepEqual(asked, ['no.test', 'no.test']);
  await callTool(s, 'tabs_context_mcp', {}).catch(() => {});
  assert.equal(asked.length, 2, 'listing tabs needs no permission');
});

test('real key presses: text and combos become key events', () => {
  const t = textEvents('hé\n');
  assert.deepEqual(t.map((e) => [e.code, e.down, e.chars]), [[4, true, 'h'], [4, false, 'h'], [0, true, 'é'], [0, false, 'é'], [36, true, '\r'], [36, false, '\r']]);
  const c = comboEvents('cmd+shift+k Enter', 2);
  assert.equal(c.length, 8);
  assert.deepEqual(c[0], { code: 40, down: true, flags: ['cmd', 'shift'], chars: 'k' });
  assert.deepEqual(c[2], { code: 36, down: true, flags: [], chars: '\r' });
  assert.deepEqual(comboEvents('ArrowLeft')[0], { code: 123, down: true, flags: [] });
  // Safari's own menu shortcuts and unknown keys stay with the runtime.
  assert.equal(comboEvents('cmd+a'), null);
  assert.equal(comboEvents('ctrl+v'), null);
  assert.equal(comboEvents('hyper+k'), null);
  assert.equal(comboEvents('NoSuchKey'), null);
});

// The chat page's Markdown renderer lives inside a browser script, so it is pulled out by its markers.
test('chat Markdown: tables render as tables, with alignment and escaped pipes', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync(new URL('../src/chat-ui.js', import.meta.url), 'utf8');
  const render = new Function(s.slice(s.indexOf('  function esc('), s.indexOf('  // ----- smooth reveal')) + '; return render;')();
  const html = render('Deadlines\n\n| Task | Due |\n|---|--:|\n| 07 **part** | 3.1 |\n| a \\| b | <x> |\nafter\n\n| not | a table |');
  assert.equal(html, '<p>Deadlines</p><div class="table"><table><thead><tr><th>Task</th><th style="text-align:right">Due</th></tr></thead>' +
    '<tbody><tr><td>07 <strong>part</strong></td><td style="text-align:right">3.1</td></tr><tr><td>a | b</td><td style="text-align:right">&lt;x&gt;</td></tr></tbody></table></div>' +
    '<p>after</p><p>| not | a table |</p>');
});

test('site gate: "Allow all websites" answers waiting questions, stops asking, is saved and can be turned off', async () => {
  const { SiteGate } = await import('../src/sites.js');
  const { mkdtempSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const file = join(mkdtempSync(join(tmpdir(), 'sites-')), 'sites.json');
  const events = [];
  const g = new SiteGate({ file, emit: (e) => events.push(e) });
  const a = g.ask('a.test', { wait: 1000 });
  const b = g.ask('b.test', { wait: 1000 });
  const askA = events.find((e) => e.type === 'site_ask' && e.site === 'a.test');
  assert.equal(g.answer(askA.id, 'all'), true);
  assert.deepEqual(await a, { answer: 'allow' });
  assert.deepEqual(await b, { answer: 'allow' }, 'the other waiting question is answered too');
  assert.deepEqual(await g.ask('c.test'), { answer: 'allow' }, 'no question for a new site');
  g.newChat();
  const again = new SiteGate({ file, emit: () => {} });
  assert.equal(again.allowed('d.test'), true, 'kept across chats and restarts');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).all, true);
  assert.equal(again.setAll(false), false);
  assert.equal(new SiteGate({ file, emit: () => {} }).allowed('d.test'), false, 'off again');
});

test('chat: a chat cut off by a restart opens again with a note and the message to send again', async () => {
  const { interruptedText, ChatStore } = await import('../src/chats.js');
  assert.equal(interruptedText([{ type: 'user', text: 'a' }, { type: 'done', ok: true }]), null);
  assert.equal(interruptedText([{ type: 'user', text: 'a' }, { type: 'done', ok: true }, { type: 'user', text: 'b' }, { type: 'text', text: '…' }]), 'b');
  assert.equal(interruptedText([]), null);

  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = mkdtempSync(join(tmpdir(), 'home-'));
  const oldHome = process.env.HOME;
  process.env.HOME = home;
  try {
    const store = new ChatStore(join(home, 'Library', 'Application Support', SAFARI_APP.id, 'chats'));
    store.save({ id: 'abc123def', created: Date.now(), sessionId: null, events: [{ type: 'user', text: 'Find the companies', page: null }] });
    const chat = await startChat({ open: false, restore: true });
    try {
      const p = await (await fetch(`http://127.0.0.1:${chat.port}/api/poll?since=0&epoch=0`, { headers: { 'x-chat-token': chat.token } })).json();
      assert.equal(p.busy, false);
      const last = p.events[p.events.length - 1];
      assert.equal(last.type, 'done');
      assert.equal(last.interrupted, true);
      assert.equal(last.resend, 'Find the companies');
      assert.equal(interruptedText(store.load('abc123def').events), null, 'saved as settled, so it is not offered twice');
    } finally { await chat.close(); }
  } finally { process.env.HOME = oldHome; }
});
