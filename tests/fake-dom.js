// Minimal fake DOM for headless plugin tests. Implements only the
// surface main.js uses: createDiv/createEl/createSpan, addClass,
// empty, addEventListener, setAttribute, style, children, text.
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.classes = new Set();
    this.text = '';
    this.listeners = {};
    this.style = {};
    this.attrs = {};
  }
  _opts(o) {
    if (!o) return this;
    if (o.cls) o.cls.split(/\s+/).forEach((c) => { if (c) this.classes.add(c); });
    if (o.text != null) this.text = String(o.text);
    return this;
  }
  createDiv(o) { const el = new El('div')._opts(o); this.children.push(el); return el; }
  createEl(tag, o) { const el = new El(tag)._opts(o); this.children.push(el); return el; }
  createSpan(o) { return this.createEl('span', o); }
  addClass(c) { this.classes.add(c); }
  empty() { this.children = []; this.text = ''; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = v; }
  focus() { this.focused = true; }
  click() { const ev = { stopPropagation() { } }; (this.listeners.click || []).slice().forEach((fn) => fn(ev)); }
}

function walk(el, out) {
  out = out || [];
  out.push(el);
  for (const c of el.children) walk(c, out);
  return out;
}
function byCls(root, cls) { return walk(root).filter((e) => e.classes.has(cls)); }
function buttonsByText(root, text) {
  return walk(root).filter((e) => e.tagName === 'BUTTON' && e.text === text);
}

module.exports = { El, walk, byCls, buttonsByText };
