// Returns all log entries for review and self-improvement analysis

const fs = require('fs');
const path = require('path');

const LOG_FILE = path.join(__dirname, '..', 'logs', 'extraction-log.jsonl');

module.exports = function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'GET') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: 'GET only' }));
  }

  const passcode = process.env.APP_PASSCODE;
  if (passcode && req.headers['x-passcode'] !== passcode) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: 'Invalid passcode' }));
  }

  if (!fs.existsSync(LOG_FILE)) {
    return res.end(JSON.stringify({ entries: [], total: 0 }));
  }

  try {
    const lines = fs.readFileSync(LOG_FILE, 'utf8')
      .split('\n')
      .filter(l => l.trim());

    const entries = lines.map(line => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);

    // Summary stats
    const extractions = entries.filter(e => e.type !== 'submission');
    const submissions = entries.filter(e => e.type === 'submission');
    const counts = { verified: 0, conflict: 0, call_error: 0 };
    extractions.forEach(e => { if (counts[e.status] !== undefined) counts[e.status]++; });

    return res.end(JSON.stringify({
      entries,
      total: entries.length,
      summary: {
        extractions: extractions.length,
        submissions: submissions.length,
        verified: counts.verified,
        conflict: counts.conflict,
        call_error: counts.call_error,
        accuracy_pct: extractions.length
          ? Math.round((counts.verified / extractions.length) * 100)
          : null,
      },
    }));
  } catch (e) {
    res.statusCode = 500;
    return res.end(JSON.stringify({ error: e.message }));
  }
};
