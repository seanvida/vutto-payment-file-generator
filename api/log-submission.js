// Logs the final values the user submitted on download

const fs = require('fs');
const path = require('path');

const LOGS_DIR = path.join(__dirname, '..', 'logs');
const LOG_FILE = path.join(LOGS_DIR, 'extraction-log.jsonl');

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: 'POST only' }));
  }

  const passcode = process.env.APP_PASSCODE;
  if (passcode && req.headers['x-passcode'] !== passcode) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: 'Invalid passcode' }));
  }

  let body;
  try {
    const raw = await readBody(req);
    body = JSON.parse(raw);
  } catch (e) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'Invalid JSON body' }));
  }

  const { log_id, proc_id, reg_number, submitted_values, original_status } = body;

  const entry = {
    type: 'submission',
    timestamp: new Date().toISOString(),
    log_id: log_id || null,
    proc_id: proc_id || null,
    reg_number: reg_number || null,
    original_status: original_status || null,
    submitted_values: submitted_values || null,
  };

  try {
    if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
    return res.end(JSON.stringify({ ok: true }));
  } catch (e) {
    console.error('Submission log failed:', e.message);
    return res.end(JSON.stringify({ ok: false, error: e.message }));
  }
};
