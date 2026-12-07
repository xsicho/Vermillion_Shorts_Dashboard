#!/usr/bin/env node

/**
 * Vermillion Shorts — Agent Export Bridge
 * Allows the Scriptwriter Agent to export generated scripts directly into the dashboard.
 *
 * Usage:
 *   node scripts/agent-export.js --title "Title" --body "Script body" --source "https://..." --cat INDUSTRY
 *   node scripts/agent-export.js --file ./new_scripts.json
 *   node scripts/agent-export.js --json '[{"title":"...","body":"..."}]'
 */

import { createClient } from 'redis';
import fs from 'fs';
import path from 'path';

const CATEGORY_MAP = {
  'INDUSTRY': 'Game Industry',
  'STEAM': 'Steam',
  'DRAMA': 'Drama',
  'ANIME': 'Anime',
  'CULTURE': 'Gamer Culture'
};

function normalizeCategory(cat, catName) {
  const upperCat = String(cat || '').trim().toUpperCase();
  if (CATEGORY_MAP[upperCat]) {
    return { cat: upperCat, catName: CATEGORY_MAP[upperCat] };
  }
  const lowerRaw = String(cat || catName || '').trim().toLowerCase();
  for (const [code, label] of Object.entries(CATEGORY_MAP)) {
    if (lowerRaw === label.toLowerCase()) {
      return { cat: code, catName: label };
    }
  }
  return { cat: 'INDUSTRY', catName: 'Game Industry' };
}

function parseArgs(args) {
  const params = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
        params[key] = args[i + 1];
        i++;
      } else {
        params[key] = true;
      }
    }
  }
  return params;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));

  let incoming = [];

  if (args.file) {
    const filePath = path.resolve(process.cwd(), args.file);
    if (!fs.existsSync(filePath)) {
      console.error(`Error: File not found: ${filePath}`);
      process.exit(1);
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    incoming = Array.isArray(parsed) ? parsed : [parsed];
  } else if (args.json) {
    const parsed = JSON.parse(args.json);
    incoming = Array.isArray(parsed) ? parsed : [parsed];
  } else if (args.title || args.body) {
    let sourceVal = args.source || args.sourceUrl || '';
    if (Array.isArray(sourceVal)) sourceVal = sourceVal.join('\n');

    const normalizedCat = normalizeCategory(args.cat, args.catName);
    incoming = [{
      title: args.title || 'Untitled Topic',
      body: args.body || '',
      cat: normalizedCat.cat,
      catName: normalizedCat.catName,
      sourceUrl: sourceVal,
      ytUrl: args.yt || args.ytUrl || '',
      timeSensitive: Boolean(args.timeSensitive),
      isSeed: Boolean(args.seed || args.isSeed)
    }];
  } else {
    console.log(`
Vermillion Shorts Agent Export Bridge
------------------------------------
Usage:
  node scripts/agent-export.js --title "Topic Title" --body "Thai script" [--source "https://..."] [--cat INDUSTRY|STEAM|DRAMA|ANIME|CULTURE] [--timeSensitive]
  node scripts/agent-export.js --file ./scripts.json
  node scripts/agent-export.js --json '{"title":"Topic","body":"Text"}'
`);
    process.exit(0);
  }

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.error("Error: REDIS_URL environment variable is not set.");
    console.log("Alternatively, use the dashboard's '📥 Import from Agent' button to paste the script.");
    process.exit(1);
  }

  const client = createClient({ url: redisUrl });

  try {
    await client.connect();
    const existingData = await client.get('vermillion_scripts');
    const scripts = existingData ? JSON.parse(existingData) : [];

    let maxId = scripts.reduce((max, s) => {
      const parsed = parseInt(s.id, 10);
      return !isNaN(parsed) && parsed > max ? parsed : max;
    }, 0);

    const imported = [];

    for (const item of incoming) {
      if (!item.title && !item.body) continue;
      maxId++;
      const { cat: catCode, catName } = normalizeCategory(item.cat, item.catName);

      let sourceUrl = '';
      if (Array.isArray(item.sources)) {
        sourceUrl = item.sources.map(u => String(u).trim()).filter(Boolean).join('\n');
      } else if (Array.isArray(item.sourceUrl)) {
        sourceUrl = item.sourceUrl.map(u => String(u).trim()).filter(Boolean).join('\n');
      } else {
        sourceUrl = String(item.sourceUrl || item.source || '').trim();
      }

      const script = {
        id: maxId,
        cat: catCode,
        catName: catName,
        title: (item.title || 'Untitled Topic').trim(),
        body: (item.body || '').trim(),
        sourceUrl: sourceUrl,
        ytUrl: (item.ytUrl || '').trim(),
        views: parseInt(item.views, 10) || 0,
        timeSensitive: Boolean(item.timeSensitive),
        status: item.status || (item.ytUrl ? 'uploaded' : 'working_on'),
        completed: Boolean(item.completed || item.ytUrl),
        isSeed: Boolean(item.isSeed)
      };

      scripts.push(script);
      imported.push(script);
      console.log(`+ Exported [#${script.id}] "${script.title}" (Cat: ${script.catName})`);
    }

    await client.set('vermillion_scripts', JSON.stringify(scripts));
    await client.disconnect();

    console.log(`\nSuccessfully exported ${imported.length} script(s) to Vermillion Shorts Dashboard! Total: ${scripts.length}`);
  } catch (err) {
    if (client.isOpen) await client.disconnect();
    console.error("Failed to export scripts:", err);
    process.exit(1);
  }
}

run();
