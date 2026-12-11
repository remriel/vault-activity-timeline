# Vault Activity Timeline

**See what’s moving in your vault, not just what changed last.**

Vault Activity Timeline turns your notes into a color-coded calendar. Pick a day, see what you wrote or edited, and open the note straight from the chart. No dashboards to configure and no changes to your notes.

![Thirty-day timeline showing notes grouped by tag, with note links for the selected day](screenshots/timeline.png)

## Three ways to look back

| View | What it shows |
| --- | --- |
| **Note date** | When a note belongs on the timeline. Uses common frontmatter date fields first, then dates in filenames or year/month folders, then file creation time. |
| **Modified** | When each Markdown note was last modified. Each note appears once. |
| **Edit activity** | How many changes Obsidian observed. Six separate changes to the same file can show as six edits. Filter to a focus folder, such as your journal, or everything outside it. |

Choose **1, 3, 7, 14, or 30 days**. The view includes empty days, uses your local calendar, and switches to labeled rows when space is tight. Notes are colored by their first frontmatter or inline tag.

![Fourteen-day edit activity view filtered to a single folder, showing six edits to one file](screenshots/edits.png)

*Both screenshots show the plugin interface rendered with a fictional vault. Colors may vary with your theme.*

## Get started

1. Download [the latest release](https://github.com/remriel/vault-activity-timeline/releases/latest).
2. Copy `main.js`, `manifest.json`, and `styles.css` into `<vault>/.obsidian/plugins/vault-activity-timeline/`.
3. Enable **Vault Activity Timeline** under **Settings → Community plugins**, then run **Vault Activity Timeline: Open Vault Timeline** from the command palette or use the ribbon icon.
4. Optional: set a **Focus folder** in the plugin settings to track its edits separately. The starting folder is `Daily Log`.

Requires **Obsidian Desktop 1.12.0 or newer**. Mobile isn't supported in this release.

## Privacy and limits

The plugin uses Obsidian’s vault metadata and modify events. It does not read note bodies, modify notes, send network requests, require an account, or collect telemetry. It stores up to 90 days of edit counts, timestamps, tags, and file paths in its vault-specific plugin data. That data may sync if you sync community plugin data. Edit activity starts after enabling the plugin. Edits made while Obsidian is closed, or changes grouped into one event by a sync service, may not be counted individually. Filesystem creation dates can change when notes are copied; use frontmatter dates when precision matters.

## Development

`npm test` runs the headless suite. `npm run build` syntax-checks the dependency-free CommonJS entry point; the released `main.js` is the same readable source. Released under the [MIT License](LICENSE).
