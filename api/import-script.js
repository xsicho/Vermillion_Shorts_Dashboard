import { createClient } from 'redis';

const CATEGORY_MAP = {
  'SFN': 'Short Form News',
  'SFK': 'Short Form Knowledge',
  'LFS': 'Long Form Series',
  'LFK': 'Long Form Knowledge'
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = req.body;
  if (!body) return res.status(400).json({ error: 'Missing request body' });

  const incomingItems = Array.isArray(body) ? body : [body];
  if (incomingItems.length === 0) return res.status(400).json({ error: 'No scripts provided' });

  const client = createClient({ url: process.env.REDIS_URL });

  try {
    await client.connect();
    const existingData = await client.get('vermillion_scripts');
    const scripts = existingData ? JSON.parse(existingData) : [];

    let maxId = scripts.reduce((max, s) => {
      const parsed = parseInt(s.id, 10);
      return !isNaN(parsed) && parsed > max ? parsed : max;
    }, 0);

    const imported = [];

    for (const item of incomingItems) {
      if (!item.title && !item.body) continue;

      maxId += 1;
      const catCode = item.cat || 'SFN';
      const catName = item.catName || CATEGORY_MAP[catCode] || 'Short Form News';

      let sourceUrl = '';
      if (Array.isArray(item.sources)) {
        sourceUrl = item.sources.map(u => String(u).trim()).filter(Boolean).join('\n');
      } else if (Array.isArray(item.sourceUrl)) {
        sourceUrl = item.sourceUrl.map(u => String(u).trim()).filter(Boolean).join('\n');
      } else {
        sourceUrl = String(item.sourceUrl || item.source || '').trim();
      }

      const newScript = {
        id: item.id ? (parseInt(item.id, 10) || maxId) : maxId,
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

      scripts.push(newScript);
      imported.push(newScript);
    }

    await client.set('vermillion_scripts', JSON.stringify(scripts));
    await client.disconnect();

    return res.status(200).json({
      success: true,
      message: `Successfully imported ${imported.length} script(s) to the dashboard.`,
      importedCount: imported.length,
      imported: imported,
      totalScripts: scripts.length
    });
  } catch (error) {
    if (client.isOpen) await client.disconnect();
    console.error('Import scripts error:', error);
    return res.status(500).json({ error: error.message });
  }
}
