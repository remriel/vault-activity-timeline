// Obsidian API stub for headless tests.
const { El } = require('../../fake-dom');

class Plugin {
  constructor(app) { this.app = app; }
  registerView() { }
  addRibbonIcon() { }
  addCommand() { }
  registerObsidianProtocolHandler() { }
}

class ItemView {
  constructor(leaf) {
    this.leaf = leaf;
    this.app = leaf.app;
    this.contentEl = new El('div');
  }
  registerEvent() { }
}

module.exports = { Plugin, ItemView, PluginSettingTab: class {}, Setting: class {}, normalizePath: s => s.replace(/^\/+|\/+$/g, '') };
