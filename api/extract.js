// Dual-agent cheque/statement extraction

const Anthropic = require('@anthropic-ai/sdk');
const fs = require('fs');
const path = require('path');

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ---- Logging ----
const LOGS_DIR = path.join(__dirname, '..', 'logs');
const LOG_FILE = path.join(LOGS_DIR, 'extraction-log.jsonl');

function ensureLogsDir() {
  if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function writeLog(entry) {
  try {
    ensureLogsDir();
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
  } catch (e) {
    console.error('Log write failed:', e.message);
  }
}

// ---- JSON parsing — robust brace counter ----
function extractFirstJSONObject(text) {
  let depth = 0, start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start !== -1) return text.slice(start, i + 1);
    }
  }
  return null;
}

function parseJSON(text) {
  let cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  try { return JSON.parse(cleaned); } catch {}
  const block = extractFirstJSONObject(cleaned);
  if (block) {
    try { return JSON.parse(block); } catch {}
    // Strip control characters that break JSON string parsing (keep \t \n \r for structure)
    const sanitized = block.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
    try { return JSON.parse(sanitized); } catch {}
  }
  throw new Error('No valid JSON in model response: ' + text.slice(0, 200));
}

// ---- HTTP helpers ----
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 20 * 1024 * 1024) reject(new Error('Payload too large (20MB max)'));
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', reject);
  });
}

function buildDocContent(base64, mimeType) {
  if (mimeType === 'application/pdf') {
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
  }
  return { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } };
}

// ---- Prompts ----
const EXTRACTOR_SYSTEM = `You are a bank document parser. You output ONLY raw JSON. No greetings, no explanation, no markdown, no preamble. Your entire response must be a single JSON object and nothing else.`;

const VERIFIER_SYSTEM = `You are an adversarial QC agent. You output ONLY raw JSON. No greetings, no explanation, no markdown, no preamble. Your entire response must be a single JSON object and nothing else.`;

async function agent1Extract(base64, mimeType, docType) {
  const docContent = buildDocContent(base64, mimeType);
  const res = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 400,
    system: [{ type: 'text', text: EXTRACTOR_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        docContent,
        {
          type: 'text',
          text: `This is a ${docType === 'statement' ? 'bank account statement' : 'cancelled cheque'}. Extract three fields:
1. Account holder name (as printed on the document)
2. Bank account number (digits only, no spaces or dashes)
3. IFSC code (11 characters, alphanumeric)

CRITICAL rules for account number:
- Count every digit exactly as it appears. Do NOT add or remove digits.
- Leading zeros are significant — count them one by one.
- Do not assume an expected length. Extract exactly what is printed.
- Confusable character pairs to watch carefully: 0 vs O, 1 vs I vs l, 6 vs 8, 3 vs 8, 5 vs 6, 2 vs Z, B vs 8.

Return JSON exactly:
{"bene_name": "FULL NAME AS PRINTED", "account_number": "DIGITSONLY", "ifsc": "IFSCCODE"}

Use null for any field you cannot read clearly.`
        }
      ]
    }]
  });
  return parseJSON(res.content[0].text);
}

async function agent2Verify(base64, mimeType, docType, agent1Result) {
  const docContent = buildDocContent(base64, mimeType);
  const res = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 500,
    system: [{ type: 'text', text: VERIFIER_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        docContent,
        {
          type: 'text',
          text: `Agent 1 extracted from this ${docType === 'statement' ? 'bank statement' : 'cancelled cheque'}:
${JSON.stringify(agent1Result, null, 2)}

Your job: assume Agent 1 may have made an error. Re-examine the document independently before forming any opinion. Do NOT default to agreeing.

Verify the account number digit by digit:
- Count every digit yourself. If Agent 1 has X digits and you count Y digits, flag it.
- Leading zeros: count them precisely. One extra or missing zero is an error.
- Confusable pairs: 0 vs O, 1 vs I vs l, 6 vs 8, 3 vs 8, 5 vs 6, 2 vs Z, B vs 8.
- Only agree if every single digit matches what you independently read from the image.

Return JSON exactly:
{"agrees": true, "corrected": ${JSON.stringify(agent1Result)}, "reason": "Independently verified — all fields match"}
OR if you found any discrepancy:
{"agrees": false, "corrected": {"bene_name": "CORRECTED", "account_number": "CORRECTEDDIGITS", "ifsc": "CORRECTEDIFSC"}, "reason": "Specific description: what digit was wrong and what you read instead"}`
        }
      ]
    }]
  });
  return parseJSON(res.content[0].text);
}

// ---- Digit count validation ----
function checkDigitCount(accountNumber) {
  if (!accountNumber) return null;
  const len = String(accountNumber).replace(/\D/g, '').length;
  if (len < 9 || len > 18) {
    return `Account number has ${len} digits (expected 9-18 for Indian banks). Verify manually.`;
  }
  return null;
}

// ---- Handler ----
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

  // Passcode ping — just validate auth, no extraction
  if (body._ping) return res.end(JSON.stringify({ ok: true }));

  const { base64, mimeType, docType, proc_id, reg_number } = body;

  if (!base64 || !mimeType || !docType) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'Missing required fields: base64, mimeType, docType' }));
  }

  const validMimes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
  if (!validMimes.includes(mimeType)) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: `Unsupported file type: ${mimeType}` }));
  }

  const log_id = generateId();
  const logEntry = {
    id: log_id,
    timestamp: new Date().toISOString(),
    proc_id: proc_id || null,
    reg_number: reg_number || null,
    doc_type: docType,
    agent1: null,
    agent2: null,
    status: null,
    conflict_reason: null,
    digit_warning: null,
    error_detail: null,
  };

  try {
    const agent1 = await agent1Extract(base64, mimeType, docType);
    logEntry.agent1 = agent1;

    let agent2;
    try {
      agent2 = await agent2Verify(base64, mimeType, docType, agent1);
    } catch (e) {
      // Agent 2 parse failure — treat as call_error
      logEntry.status = 'call_error';
      logEntry.error_detail = `Agent 2 parse failure: ${e.message}`;
      writeLog(logEntry);
      return res.end(JSON.stringify({
        status: 'call_error',
        log_id,
        agent1,
        agent2: null,
        error_detail: logEntry.error_detail,
        final: null,
      }));
    }

    logEntry.agent2 = agent2;

    const finalAccount = agent2.agrees ? agent1.account_number : agent2.corrected?.account_number;
    const digitWarning = checkDigitCount(finalAccount);
    logEntry.digit_warning = digitWarning;

    if (agent2.agrees) {
      logEntry.status = 'verified';
      writeLog(logEntry);
      return res.end(JSON.stringify({
        status: 'verified',
        log_id,
        agent1,
        agent2,
        final: agent1,
        digit_warning: digitWarning,
      }));
    } else {
      logEntry.status = 'conflict';
      logEntry.conflict_reason = agent2.reason;
      writeLog(logEntry);
      return res.end(JSON.stringify({
        status: 'conflict',
        log_id,
        agent1,
        agent2,
        conflict_reason: agent2.reason,
        digit_warning: digitWarning,
        final: null,
      }));
    }

  } catch (e) {
    logEntry.status = 'call_error';
    logEntry.error_detail = e.message;
    writeLog(logEntry);
    console.error('Extraction error:', e.message);
    return res.end(JSON.stringify({
      status: 'call_error',
      log_id,
      agent1: logEntry.agent1,
      agent2: null,
      error_detail: e.message,
      final: null,
    }));
  }
};
