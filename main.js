const { Plugin, ItemView, PluginSettingTab, Setting, normalizePath } = require('obsidian');

const VIEW_TYPE = 'vault-activity-timeline-view';

// Assign stable colors to the first available tag of each note.
const PRIMARY_TAGS = ['session', 'memory', 'system', 'vault'];
const TAG_COLORS = {
  session: '#4363d8',
  memory: '#3cb44b',
  system: '#f58231',
  vault: '#911eb4',
  untagged: '#8a8a8a'
};
const GROUP_PALETTE = ['#7475ed','#00a589','#d07821','#bd58a1','#468ddb','#b68c19','#d95a58','#4e9f79'];
function colorFor(tag) {
  if (Object.hasOwn(TAG_COLORS, tag)) return TAG_COLORS[tag];
  let hash = 0;
  for (const ch of tag) hash = (Math.imul(hash, 31) + ch.codePointAt(0)) >>> 0;
  return GROUP_PALETTE[hash % GROUP_PALETTE.length];
}

const RANGES = [1, 3, 7, 14, 30];
const localCalendar = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: '2-digit', day: '2-digit'
});
const label = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric'
});

function dayKey(ts) {
  if (!Number.isFinite(new Date(ts).getTime())) return null;
  const parts = Object.fromEntries(localCalendar.formatToParts(ts).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// UTC dates here are calendar coordinates. Only instants go through dayKey.
function civilDate(key) {
  const date = new Date(key + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key;
}

function parseDateValue(value) {
  if (value instanceof Date || typeof value === 'string') {
    const raw = typeof value === 'string' ? value.trim() : '';
    const civil = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/.exec(raw);
    if (civil) {
      if (!civilDate(civil[1])) return null;
      const order = Date.parse(civil[1] + 'T' + (civil[2] || '00:00') + 'Z');
      if (Number.isFinite(order)) return { key: civil[1], order };
      return null;
    }
    const instant = new Date(value).getTime();
    if (Number.isFinite(instant)) return { key: dayKey(instant), order: instant };
  }
  return null;
}

// The first frontmatter tag, followed by the first inline tag.
function primaryTag(app, file) {
  const cache = app.metadataCache.getFileCache(file);
  const raw = [];
  if (cache) {
    if (cache.frontmatter) {
      const fmTags = cache.frontmatter.tags !== undefined ? cache.frontmatter.tags : cache.frontmatter.tag;
      if (Array.isArray(fmTags)) { for (const t of fmTags) raw.push(t); }
      else if (fmTags !== undefined && fmTags !== null) raw.push(fmTags);
    }
    if (Array.isArray(cache.tags)) {
      for (const t of cache.tags) raw.push(t.tag);
    }
  }
  for (const value of raw) {
    const name = String(value).replace(/^#/, '').toLowerCase();
    if (typeof value === 'string' && name && !/\s/.test(name)) return name;
  }
  return 'untagged';
}

// Best known date for a note: frontmatter first, then a date in the
// file name, then a year/month folder in the path, then file dates.
function bestDate(app, file) {
  const cache = app.metadataCache.getFileCache(file);
  if (cache && cache.frontmatter) {
    const fm = cache.frontmatter;
    const keys = ['created', 'date', 'created_at', 'timestamp', 'day'];
    for (const k of keys) {
      const date = parseDateValue(fm[k]);
      if (date) return date;
    }
  }
  const name = file.basename.match(/\d{4}-\d{2}-\d{2}/);
  if (name && civilDate(name[0])) return parseDateValue(name[0]);
  const folder = file.path.match(/(?:^|\/)(\d{4})\/(\d{2})\//);
  if (folder) {
    const date = parseDateValue(folder[1] + '-' + folder[2] + '-01');
    if (date) return date;
  }
  return parseDateValue(new Date(file.stat.ctime));
}


const editTotal = day => day.items.reduce((sum,item)=>sum+(item.count||1),0);
const isDailyLog = (path, folder = 'Daily Log') =>
  typeof folder === 'string' && Boolean(folder) && path.toLowerCase().startsWith(folder.toLowerCase() + '/');
const EDIT_FILTERS = [['all','All edits'], ['daily','Focus folder'], ['other','Other files']];
class EditJournal {
  constructor(storage,key,now=Date.now()) {
    this.storage=storage;
    this.key=key;
    this.available=!!storage;
    this.last=new Map();
    this.lastMaintenance=dayKey(now);
    this.data={startedAt:now,days:{}};
    if (!storage) return;
    try {
      const saved=JSON.parse(storage.getItem(key)||'null');
      if(saved && Number.isFinite(saved.startedAt) && saved.days && typeof saved.days==='object') this.data=saved;
    } catch {this.available=false; return;}
    this.prune(now);
    this.save();
  }
  prune(now) {
    const date = new Date(dayKey(now)+'T00:00:00Z');
    date.setUTCDate(date.getUTCDate()-89);
    const cutoff=date.toISOString().slice(0,10);
    for(const key of Object.keys(this.data.days)) if(key<cutoff) delete this.data.days[key];
  }
  save() {
    if(!this.storage)return;
    try {this.storage.setItem(this.key,JSON.stringify(this.data)); this.available=true;}
    catch {this.available=false;}
  }
  record(file,tag,now=Date.now()) {
    if(!file?.stat || typeof file.path!=='string' || !file.path || file.path.startsWith('.'))return false;
    const {mtime,size}=file.stat;
    if(!Number.isFinite(mtime)||!Number.isFinite(size))return false;
    const signature=mtime+':'+size;
    if(this.last.get(file.path)===signature)return false;
    this.last.set(file.path,signature);
    const key=dayKey(now);
    if(key!==this.lastMaintenance){this.lastMaintenance=key;this.prune(now);this.last.clear();this.last.set(file.path,signature);}
    const day=this.data.days[key]||(this.data.days[key]=[]);
    const found=day.find(x=>x.path===file.path);
    if(found?.signature===signature)return false;
    if(found){found.count++;found.order=now;found.tag=tag;found.signature=signature;}
    else day.push({path:file.path,count:1,order:now,tag,signature});
    this.save();
    return true;
  }
  entries(key,filter,folder) {
    return (this.data.days[key]||[]).filter(x=>filter==='all'||isDailyLog(x.path,folder)===(filter==='daily'));
  }
}

class TimelineView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.mode = 'date';
    this.editFilter = 'all';
    this.range = 7;
    this.selected = null;
    this.renderedOnce = false;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Vault Timeline'; }
  getIcon() { return 'calendar-clock'; }

  async onOpen() {
    this.render();
    this.scheduleMidnight();
    this.registerEvent(this.app.metadataCache.on('resolved', () => {
      if (!this.renderedOnce) { this.renderedOnce = true; this.render(); }
    }));
  }
  scheduleMidnight() {
    const now = Date.now();
    const next = new Date(now);
    next.setHours(24, 0, 0, 0);
    this.midnightTimer = setTimeout(() => {
      this.render();
      this.scheduleMidnight();
    }, next.getTime() - now);
  }

  async onClose() { clearTimeout(this.midnightTimer); }

  collect(now = Date.now()) {
    const today = new Date(dayKey(now) + 'T00:00:00Z');
    const days = new Map();
    for (let offset = this.range - 1; offset >= 0; offset--) {
      const day = new Date(today);
      day.setUTCDate(day.getUTCDate() - offset);
      const key = day.toISOString().slice(0, 10);
      days.set(key, { key, items: [] });
    }
    if (this.mode === 'edits') {
      for (const day of days.values()) {
        const journal=this.plugin.journal;
        day.tracked=!!journal && day.key>=dayKey(journal.data.startedAt);
        for (const x of journal?.entries(day.key,this.editFilter,this.plugin.focusFolder)||[]) {
          const file=this.app.vault.getAbstractFileByPath(x.path);
          day.items.push({...x, file:file?.stat?file:null, name:file?.basename||x.path.split('/').pop()});
        }
      }
      return [...days.values()];
    }
    for (const file of this.app.vault.getMarkdownFiles()) {
      const date = this.mode === 'modified'
        ? parseDateValue(new Date(file.stat.mtime)) : bestDate(this.app, file);
      const day = date && days.get(date.key);
      if (day) day.items.push({ file, order: date.order, tag: primaryTag(this.app, file) });
    }
    return [...days.values()];
  }

  render(focusKey) {
    const root = this.contentEl;
    root.empty();
    root.addClass('avt-root');
    const days = this.collect();
    const last = days[days.length - 1];
    const edits = this.mode === 'edits';
    const chosen = days.find(day => day.key === this.selected)
      || days.slice().reverse().find(day => day.items.length) || last;
    const controls = root.createDiv({ cls: 'avt-controls' });
    let focusTarget;
    const toggle = (parent, title, active, action, id) => {
      const button = parent.createEl('button', { text: title });
      button.setAttribute('aria-pressed', String(active));
      button.addEventListener('click', () => { action(); this.render(id); });
      if (focusKey === id) focusTarget = button;
      return button;
    };
    const group = title => {
      const el = controls.createDiv({ cls: 'avt-group' });
      el.setAttribute('role', 'group');
      el.setAttribute('aria-label', title);
      return el;
    };
    const ranges = group('Date range');
    for (const n of RANGES) {
      toggle(ranges, n + (n === 1 ? ' day' : ' days'), n === this.range, () => {
        this.range = n;
        this.selected = null;
      }, n);
    }
    const modes = group('Date source');
    for (const [mode, title] of [['date', 'Note date'], ['modified', 'Modified'], ['edits', 'Edit activity']]) {
      toggle(modes, title, mode === this.mode, () => {
        this.mode = mode;
        this.selected = null;
      }, mode);
    }
    if (edits) {
      const filters=group('Edit filter');
      for(const [value,title] of EDIT_FILTERS) {
        toggle(filters,title,value===this.editFilter,()=>{this.editFilter=value;this.selected=null;},'edits-'+value);
      }
    }
    const refresh = controls.createEl('button', { text: 'Refresh' });
    refresh.addEventListener('click', () => this.render('refresh'));
    if (focusKey === 'refresh') focusTarget = refresh;

    const total = days.reduce((sum, day) => sum + editTotal(day), 0);
    root.createDiv({ cls: 'avt-sub', text: days[0].key + ' to ' + last.key
      + ' \u00b7 Local time \u00b7 ' + total + (edits ? (total === 1 ? ' observed edit' : ' observed edits') : (total === 1 ? ' note' : ' notes')) });
    if(edits) {
      const journal=this.plugin.journal;
      root.createDiv({cls:'avt-edit-note',text: journal ? ('Recording since '+dayKey(journal.data.startedAt)+'. Only changes Obsidian observes are counted. Refresh for the latest counts.'+(journal.available?'':' Edit counts could not be saved.')) : 'Edit recording is unavailable.'});
    }
    const chart = root.createDiv({ cls: 'avt-chart' });
    const max = Math.max(1, ...days.map(editTotal));
    const tags = new Set();
    for (const [index, day] of days.entries()) {
      const row = chart.createDiv({ cls: 'avt-day' });
      const button = toggle(row, '', chosen === day,
        () => { this.selected = day.key; }, day.key);
      const count = editTotal(day);
      const measure=edits?(count===1?' edit':' edits'):(count===1?' note':' notes');
      const description=edits&&!day.tracked?day.key+', not recorded':day.key+', '+count+measure;
      if(edits&&!day.tracked)row.addClass('avt-untracked');
      row.setAttribute('data-count',String(count));
      button.setAttribute('aria-label', description);
      button.setAttribute('title', description);
      const plot = button.createSpan({ cls: 'avt-plot' });
      const counts = new Map();
      for (const item of day.items) {
        counts.set(item.tag, (counts.get(item.tag) || 0) + (item.count||1));
        tags.add(item.tag);
      }
      for (const tag of [...counts.keys()].sort()) {
        const segment = plot.createSpan({ cls: 'avt-seg' });
        segment.style.flexBasis = (100 * counts.get(tag) / max) + '%';
        segment.style.background = colorFor(tag);
        segment.setAttribute('title', '#' + tag + ' \u00b7 ' + counts.get(tag));
      }
      const dateLabel = label.format(new Date(day.key));
      const tick = days.length <= 7 || index === 0 || day === last
        || (days.length === 14 ? index % 3 === 0 && index < 12 : index % 7 === 0 && index < 28);
      if (tick) button.createSpan({ cls: 'avt-tick', text: dateLabel });
      button.createSpan({ cls: 'avt-narrow-label', text: dateLabel });
      button.createSpan({ cls: 'avt-narrow-count', text: edits&&!day.tracked?'—':String(count) });
    }
    const legend = root.createDiv({ cls: 'avt-legend' });
    for (const tag of [...tags].sort()) {
      const entry = legend.createSpan({ text: '#' + tag });
      entry.style.borderBottom = '3px solid ' + colorFor(tag);
    }
    const size = chosen.items.length;
    const count=editTotal(chosen);
    const detail=edits ? (!chosen.tracked?'Not recorded':count+' '+(count===1?'edit':'edits')+' across '+size+' '+(size===1?'file':'files')) : size+(size===1?' note':' notes');
    root.createEl('h3', { cls: 'avt-detail-title', text: chosen.key+' \u00b7 '+detail });
    if (!edits && size && size <= 14) {
      const dots = root.createDiv({ cls: 'avt-shortcuts' });
      for (const item of chosen.items) {
        const dot = dots.createEl('button', { cls: 'avt-dot' });
        dot.style.color = colorFor(item.tag);
        dot.setAttribute('aria-label', 'Open ' + item.file.path + ' (#' + item.tag + ')');
        dot.setAttribute('title', item.file.path);
        dot.addEventListener('click', () => this.app.workspace.getLeaf(false).openFile(item.file));
      }
    }
    for (const item of chosen.items.sort((a, b) => b.order - a.order)) {
      const row = root.createEl('button', { cls: 'avt-row' });
      row.createSpan({ text: item.file?.basename||item.name });
      const times=edits?' \u00b7 '+item.count+(item.count===1?' edit':' edits'):'';
      row.createSpan({ cls: 'avt-sub', text: '#' + item.tag + ' \u00b7 ' + (item.path||item.file.path) + times });
      row.style.borderInlineStart = '4px solid ' + colorFor(item.tag);
      if(item.file)row.addEventListener('click', () => this.app.workspace.getLeaf(false).openFile(item.file));
      else row.setAttribute('disabled','');
    }
    if (focusTarget) focusTarget.focus();
  }

}

class TimelineSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl).setName('Focus folder')
      .setDesc('Use a vault-relative folder path to separate its edits from other files.')
      .addText(text => text.setPlaceholder('Daily Log').setValue(this.plugin.focusFolder)
        .onChange(value => { this.plugin.focusFolder = value.trim() ? normalizePath(value.trim()) : ''; this.plugin.queueSave(); }));
  }
}

class VaultActivityTimeline extends Plugin {
  async onload() {
    const previous = await this.loadData() || {};
    this.focusFolder = typeof previous.focusFolder === 'string' ? previous.focusFolder : 'Daily Log';
    const vault = this.app.vault;
    const storage = {
      getItem: () => previous.journal ? JSON.stringify(previous.journal) : null,
      setItem: () => this.queueSave()
    };
    this.journal = new EditJournal(storage,'activity');
    this.addSettingTab(new TimelineSettings(this.app, this));
    this.registerEvent(vault.on('modify',file=>{
      const tag=file?.extension?.toLowerCase()==='md'?primaryTag(this.app,file):'untagged';
      this.journal.record(file,tag);
    }));
    this.registerView(VIEW_TYPE, (leaf) => new TimelineView(leaf, this));
    this.addRibbonIcon('calendar-clock', 'Vault Timeline', () => this.activateView());
    this.addCommand({
      id: 'open-vault-timeline',
      name: 'Open Vault Timeline',
      callback: () => this.activateView()
    });
    this.registerObsidianProtocolHandler('vault-activity-timeline', () => this.activateView());
  }

  async activateView() {
    const workspace = this.app.workspace;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf(true);
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    workspace.revealLeaf(leaf);
  }

  queueSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 500);
  }
  flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const data = { focusFolder: this.focusFolder, journal: this.journal?.data };
    this.pendingSave = (this.pendingSave || Promise.resolve()).then(() =>
      this.saveData(data)).then(() => { if(this.journal) this.journal.available = true; },
        () => { if(this.journal) this.journal.available = false; });
    return this.pendingSave;
  }
  onunload() { if (this.saveTimer) void this.flush(); }
}

VaultActivityTimeline.__test = { TimelineView, bestDate, primaryTag, dayKey, TAG_COLORS, PRIMARY_TAGS, EditJournal, isDailyLog, editTotal };
module.exports = VaultActivityTimeline;
