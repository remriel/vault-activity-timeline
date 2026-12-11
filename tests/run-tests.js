// Headless functional tests for the Vault Activity Timeline plugin.
// Run: TZ=America/Los_Angeles NODE_PATH=tests/stubs node tests/run-tests.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { byCls, buttonsByText } = require('./fake-dom');

// Resolve the mocked host API without shell-specific NODE_PATH syntax.
const Module = require('node:module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...args) {
  return id === 'obsidian' ? path.join(__dirname, 'stubs/obsidian/index.js') : resolve.call(this, id, ...args);
};
process.env.TZ = 'America/Los_Angeles';
const PluginClass = require('../main.js');
Module._resolveFilename = resolve;
const T = PluginClass.__test;

process.env.TZ = 'America/Los_Angeles';
let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); process.exitCode = 1; }
}

function mkFile(p, opts) {
  opts = opts || {};
  const base = p.split('/').pop().replace(/\.md$/, '');
  return {
    path: p,
    basename: base,
    stat: { ctime: opts.ctime || Date.now(), mtime: opts.mtime || Date.now() },
    _fm: opts.fm || null,
    _inline: opts.inline || null
  };
}

function mkApp(files, opened) {
  return {
    vault: { getMarkdownFiles: () => files },
    metadataCache: {
      getFileCache: (f) => {
        if (!f._fm && !f._inline) return null;
        const cache = {};
        if (f._fm) cache.frontmatter = f._fm;
        if (f._inline) cache.tags = f._inline.map((t) => ({ tag: t }));
        return cache;
      },
      on: () => ({})
    },
    workspace: {
      getLeaf: () => ({ openFile: (f) => opened.push(f.path) }),
      getLeavesOfType: () => [],
      revealLeaf: () => { }
    }
  };
}

function mkView(files) {
  const opened = [];
  const app = mkApp(files, opened);
  const view = new T.TimelineView({ app: app }, {});
  return { view, app, opened };
}

// ---------- bestDate ----------
ok('bestDate prefers frontmatter over filename', () => {
  const f = mkFile('ChatGPT/2025-03-12 - Chat.md', { fm: { created: '2023-05-04' }, ctime: Date.now() });
  const { app } = mkView([f]);
  assert.strictEqual(T.bestDate(app, f).key, '2023-05-04');
});
ok('invalid dates fall through to filename, folder and creation time', () => {
  const cases = [
    ['2025-03-12 - Chat.md', '2025-03-12'],
    ['Archive/2026/11/2026-02-30.md', '2026-11-01'],
    ['Archive/2026/13/Plain.md', '2024-07-09']
  ];
  for (const [path, expected] of cases) {
    const file = mkFile(path, { fm: { created: '2026-02-30' }, ctime: Date.parse('2024-07-10T06:59:00Z') });
    assert.strictEqual(T.bestDate(mkView([file]).app, file).key, expected);
  }
});

// ---------- primaryTag ----------
ok('primaryTag reads frontmatter tags', () => {
  const f = mkFile('A.md', { fm: { tags: ['session'] } });
  const { app } = mkView([f]);
  assert.strictEqual(T.primaryTag(app, f), 'session');
});
ok('primaryTag uses the first listed tag', () => {
  const f = mkFile('A.md', { fm: { tags: ['random', 'vault'] } });
  const { app } = mkView([f]);
  assert.strictEqual(T.primaryTag(app, f), 'random');
});
ok('primaryTag reads inline tags', () => {
  const f = mkFile('A.md', { inline: ['#memory'] });
  const { app } = mkView([f]);
  assert.strictEqual(T.primaryTag(app, f), 'memory');
});
ok('primaryTag accepts arbitrary nested tags', () => {
  const f = mkFile('A.md', { fm: { tags: ['topic/health'] } });
  const { app } = mkView([f]);
  assert.strictEqual(T.primaryTag(app, f), 'topic/health');
});

ok('primaryTag accepts a scalar tags value', () => {
  const f = mkFile('A.md', { fm: { tags: 'system' } });
  const { app } = mkView([f]);
  assert.strictEqual(T.primaryTag(app, f), 'system');
});
ok('primaryTag accepts the singular tag key', () => {
  const f = mkFile('A.md', { fm: { tag: 'vault' } });
  const { app } = mkView([f]);
  assert.strictEqual(T.primaryTag(app, f), 'vault');
});
const fixed = Date.parse('2026-03-10T06:59:59Z'); // March 9 in Los Angeles
Date.now = () => fixed;
for (const n of [1, 3, 7, 14, 30]) {
  ok(n + '-day preset preserves every empty day including today', () => {
    const { view } = mkView([]);
    view.render();
    const controls = byCls(view.contentEl, 'avt-group')[0].children;
    assert.deepStrictEqual(controls.map(b => b.text), ['1 day', '3 days', '7 days', '14 days', '30 days']);
    assert.strictEqual(controls[2].attrs['aria-pressed'], 'true');
    const title = n === 1 ? '1 day' : n + ' days';
    buttonsByText(view.contentEl, title)[0].click();
    assert.ok(buttonsByText(view.contentEl, title)[0].focused);
    const expected = Array.from({length: n}, (_, i) =>
      new Date(Date.UTC(2026, 2, 10 - n + i)).toISOString().slice(0, 10));
    assert.deepStrictEqual(view.collect().map(d => d.key), expected);
    assert.strictEqual(byCls(view.contentEl, 'avt-day').length, n);
  });
}
function dated(name, date, tag) {
  return mkFile(name + '.md', { fm: { created: date, tags: tag } });
}
ok('spring change includes first midnight and excludes both neighboring days', () => {
  const files = [
    '2026-03-07T07:59:59Z', '2026-03-07T08:00:00Z', '2026-03-08',
    '2026-03-08T09:59:59Z', '2026-03-08T10:00:00Z', '2026-03-10T06:59:59Z', '2026-03-10T07:00:00Z'
  ].map((date, i) => dated(String(i), date));
  const { view } = mkView(files);
  view.range = 3;
  assert.deepStrictEqual(view.collect().map(d => d.items.length), [1, 3, 1]);
});
ok('fall change groups both occurrences of 1:30 on November 1', () => {
  const { view } = mkView(['08', '09'].map(h => dated(h, '2026-11-01T' + h + ':30:00Z')));
  view.range = 3;
  assert.deepStrictEqual(view.collect(Date.parse('2026-11-02T12:00:00Z')).map(d => d.items.length), [0, 2, 0]);
});
ok('sparse chart selects and opens notes, empty days and modified dates', () => {
  const { view, opened } = mkView([dated('Example', '2026-03-07', 'session')]);
  view.render();
  const days = byCls(view.contentEl, 'avt-day');
  assert.strictEqual(days[4].children[0].attrs['aria-pressed'], 'true');
  assert.strictEqual(byCls(view.contentEl, 'avt-seg')[0].style.background, T.TAG_COLORS.session);
  byCls(view.contentEl, 'avt-dot')[0].click();
  byCls(view.contentEl, 'avt-row')[0].click();
  assert.deepStrictEqual(opened, ['Example.md', 'Example.md']);
  days[5].children[0].click();
  assert.strictEqual(byCls(view.contentEl, 'avt-detail-title')[0].text, '2026-03-08 · 0 notes');
  buttonsByText(view.contentEl, 'Modified')[0].click();
  assert.strictEqual(byCls(view.contentEl, 'avt-detail-title')[0].text, '2026-03-09 · 1 note');
  buttonsByText(view.contentEl, 'Refresh')[0].click();
  assert.strictEqual(view.collect()[6].items.length, 1);
  buttonsByText(view.contentEl, 'Note date')[0].click();
  assert.strictEqual(view.collect()[4].items.length, 1);
});
ok('dense day shows proportional tag colors and every note remains accessible', () => {
  const files = Array.from({length: 20}, (_, i) => dated(String(i), '2026-03-09', i < 15 ? 'session' : 'vault'));
  const { view, opened } = mkView(files);
  view.render();
  assert.deepStrictEqual(byCls(view.contentEl, 'avt-seg').map(s => s.style.flexBasis), ['75%', '25%']);
  assert.strictEqual(byCls(view.contentEl, 'avt-dot').length, 0);
  const rows = byCls(view.contentEl, 'avt-row');
  assert.strictEqual(rows.length, 20);
  rows[19].click();
  assert.strictEqual(opened[0], '19.md');
});
ok('layout permits wrapped controls and bars that shrink with the pane', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  assert.match(css, /flex-wrap:\s*wrap/);
  assert.match(css, /minmax\(0, 1fr\)/);
  assert.doesNotMatch(css, /overflow-x:\s*(auto|scroll)/);
});
ok('axis keeps chronological, selectable columns and labels both ends', () => {
  for (const n of [1, 3, 7, 14, 30]) {
    const { view } = mkView([]);
    view.range = n;
    view.render();
    const buttons = byCls(view.contentEl, 'avt-day').map(day => day.children[0]);
    const dates = view.collect().map(day => day.key);
    assert.deepStrictEqual(buttons.map(b => b.attrs['aria-label']), dates.map(d => d + ', 0 notes'));
    const ticks = byCls(view.contentEl, 'avt-tick');
    assert.strictEqual(ticks.length, n <= 7 ? n : 5);
    for (const index of [0, n - 1]) {
      assert.strictEqual(byCls(buttons[index], 'avt-tick').length, 1);
      buttons[index].click();
      assert.strictEqual(byCls(view.contentEl, 'avt-detail-title')[0].text, dates[index] + ' \u00b7 0 notes');
    }
  }
});
ok('open view schedules the next local midnight on 23- and 25-hour days', () => {
  const previousNow = Date.now;
  const previousTimer = global.setTimeout;
  try {
    for (const [start, hours] of [['2026-03-08T08:00:00Z', 23], ['2026-11-01T07:00:00Z', 25]]) {
      Date.now = () => Date.parse(start);
      let delay;
      global.setTimeout = (_, ms) => { delay = ms; };
      mkView([]).view.scheduleMidnight();
      assert.strictEqual(delay, hours * 3600000);
    }
  } finally {
    Date.now = previousNow;
    global.setTimeout = previousTimer;
  }
});

ok('edit activity counts repeat edits separately and suppresses duplicate notifications', () => {
  const values=new Map();
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const now=new Date('2026-12-11T00:20:00Z').getTime();
  const journal=new T.EditJournal(storage,'test',now);
  const file={path:'Daily Log/2026-12-10.md',stat:{mtime:1,size:50}};
  assert.strictEqual(journal.record(file,'vault',now),true);
  assert.strictEqual(journal.record(file,'vault',now+1),false);
  file.stat.mtime=2;
  assert.strictEqual(journal.record(file,'vault',now+2),true);
  assert.strictEqual(journal.record({path:'Daily/2026-12-10.md',stat:{mtime:3,size:25}},'vault',now+3),true);
  assert.strictEqual(journal.record({path:'Assets/chart.png',stat:{mtime:4,size:128}},'untagged',now+4),true);
  assert.strictEqual(journal.entries('2026-12-10','daily')[0].count,2);
  assert.strictEqual(journal.entries('2026-12-10','other').length,2);
  let reopened=new T.EditJournal(storage,'test',now+500);
  assert.strictEqual(reopened.data.startedAt,now);
  assert.strictEqual(reopened.record(file,'vault',now+501),false);
  assert.strictEqual(reopened.entries('2026-12-10','all').reduce((a,b)=>a+b.count,0),4);
});
ok('Daily Log filter changes edit mode counts without changing the five presets',()=>{
  const {view}=mkView([]);
  const now=Date.now();
  const journal=new T.EditJournal({getItem:()=>null,setItem:()=>{}},'ui-test',now);
  const file={path:'Daily Log/Today.md',stat:{mtime:10,size:120}};
  journal.record(file,'vault',now);file.stat.mtime++;journal.record(file,'vault',now+1);
  journal.record({path:'Daily/Today.md',stat:{mtime:1,size:5}},'system',now+1);
  view.plugin.journal=journal;
  view.app.vault.getAbstractFileByPath=()=>null;
  view.render();
  buttonsByText(view.contentEl,'Edit activity')[0].click();
  assert.ok(byCls(view.contentEl,'avt-sub')[0].text.includes('3 observed edits'));
  buttonsByText(view.contentEl,'Focus folder')[0].click();
  assert.ok(byCls(view.contentEl,'avt-sub')[0].text.includes('2 observed edits'));
  assert.ok(byCls(view.contentEl,'avt-detail-title')[0].text.includes('2 edits across 1 file'));
  buttonsByText(view.contentEl,'Other files')[0].click();
  assert.ok(byCls(view.contentEl,'avt-sub')[0].text.includes('1 observed edit'));
  assert.strictEqual(byCls(view.contentEl,'avt-day').length,7);
  assert.ok(byCls(view.contentEl,'avt-untracked').length>=6);
});
console.log(passed + ' passed');
