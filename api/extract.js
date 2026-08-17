// Dual-agent cheque/statement extraction
// Agent 1: extracts fields. Agent 2: adversarially verifies.

const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

function parseJSON(text) {
  // Strip markdown code fences
  let cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  // Try direct parse first
  try { return JSON.parse(cleaned); } catch {}
  // Extract first {...} block from response (handles conversational preamble)
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) return JSON.parse(match[0]);
  throw new Error('No valid JSON found in model response: ' + text.slice(0, 100));
}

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

Return JSON exactly:
{"bene_name": "FULL NAME AS PRINTED", "account_number": "DIGITSONLY", "ifsc": "IFSCCODE"}

Use null for any field you cannot read clearly or confidently.`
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

Re-examine the document independently. Check every digit of the account number and every character of the IFSC. Look for:
- Transposed digits (e.g. 34 read as 43)
- Similar-looking characters (0 vs O, 1 vs I vs l, 8 vs B)
- Missing or extra digits
- Name truncation or spelling errors

Return JSON exactly:
{"agrees": true, "corrected": ${JSON.stringify(agent1Result)}, "reason": "All fields verified and match"}
OR if you found an error:
{"agrees": false, "corrected": {"bene_name": "CORRECTED NAME", "account_number": "CORRECTEDDIGITS", "ifsc": "CORRECTEDIFSC"}, "reason": "Brief description of what was wrong"}`
        }
      ]
    }]
  });
  return parseJSON(res.content[0].text);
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

  const { base64, mimeType, docType } = body;

  if (!base64 || !mimeType || !docType) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'Missing required fields: base64, mimeType, docType' }));
  }

  const validMimes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
  if (!validMimes.includes(mimeType)) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: `Unsupported file type: ${mimeType}` }));
  }

  try {
    const agent1 = await agent1Extract(base64, mimeType, docType);
    const agent2 = await agent2Verify(base64, mimeType, docType, agent1);

    res.statusCode = 200;
    res.end(JSON.stringify({
      agent1,
      agent2,
      final: agent2.agrees ? agent1 : agent2.corrected,
      status: agent2.agrees ? 'verified' : 'discrepancy',
    }));
  } catch (e) {
    console.error('Extraction error:', e.message);
    res.statusCode = 500;
    res.end(JSON.stringify({ error: e.message }));
  }
};
