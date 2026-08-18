// Payment File Generator — Frontend Logic

let uploadedFile = null;
let extractionResult = null;
let rowCount = 0;
let sessionPasscode = sessionStorage.getItem('vutto_passcode') || '';

// ---- Passcode gate ----
const passcodeOverlay = document.getElementById('passcode-overlay');
const passcodeInput = document.getElementById('passcode-input');
const passcodeSubmit = document.getElementById('passcode-submit');
const passcodeError = document.getElementById('passcode-error');

if (sessionPasscode) passcodeOverlay.classList.add('hidden');

async function submitPasscode() {
  const code = passcodeInput.value.trim();
  if (!code) return;
  const res = await fetch('/api/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-passcode': code },
    body: JSON.stringify({ _ping: true, base64: '', mimeType: 'image/jpeg', docType: 'cheque' }),
  });
  if (res.status === 401) {
    passcodeError.classList.remove('hidden');
    passcodeInput.value = '';
    passcodeInput.focus();
  } else {
    sessionPasscode = code;
    sessionStorage.setItem('vutto_passcode', code);
    passcodeOverlay.classList.add('hidden');
  }
}
passcodeSubmit.addEventListener('click', submitPasscode);
passcodeInput.addEventListener('keydown', e => { if (e.key === 'Enter') submitPasscode(); });

// ---- DOM refs ----
const dropzone = document.getElementById('dropzone');
const dropzoneInner = document.getElementById('dropzone-inner');
const fileInput = document.getElementById('file-input');
const previewImg = document.getElementById('preview-img');
const previewPdf = document.getElementById('preview-pdf');
const previewFilename = document.getElementById('preview-filename');
const btnClearFile = document.getElementById('btn-clear-file');
const btnExtract = document.getElementById('btn-extract');
const extractHint = document.getElementById('extract-hint');
const overlay = document.getElementById('overlay');
const overlayText = document.getElementById('overlay-text');
const sectionResults = document.getElementById('section-results');
const downloadBar = document.getElementById('download-bar');
const btnDownload = document.getElementById('btn-download');
const manualNotice = document.getElementById('manual-notice');
const procIdInput = document.getElementById('proc-id');
const regNumberInput = document.getElementById('reg-number');
const paymentRowsContainer = document.getElementById('payment-rows');

// Final field inputs — used to enable download on manual entry
const finalBeneName = document.getElementById('final-bene-name');
const finalAccountNumber = document.getElementById('final-account-number');
const finalIfsc = document.getElementById('final-ifsc');

// ---- Doc type toggle ----
document.querySelectorAll('input[name="docType"]').forEach(radio => {
  radio.addEventListener('change', () => {
    document.getElementById('btn-cheque').classList.toggle('active', radio.value === 'cheque' && radio.checked);
    document.getElementById('btn-statement').classList.toggle('active', radio.value === 'statement' && radio.checked);
  });
});
document.getElementById('btn-cheque').addEventListener('click', () => {
  document.querySelector('input[value="cheque"]').checked = true;
  document.getElementById('btn-cheque').classList.add('active');
  document.getElementById('btn-statement').classList.remove('active');
});
document.getElementById('btn-statement').addEventListener('click', () => {
  document.querySelector('input[value="statement"]').checked = true;
  document.getElementById('btn-statement').classList.add('active');
  document.getElementById('btn-cheque').classList.remove('active');
});

// ---- File upload ----
dropzone.addEventListener('click', e => {
  if (e.target === btnClearFile) return;
  fileInput.click();
});
dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
dropzone.addEventListener('drop', e => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  const f = e.dataTransfer.files[0];
  if (f) handleFile(f);
});
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) handleFile(fileInput.files[0]);
});

function handleFile(file) {
  const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
  if (!allowed.includes(file.type)) {
    alert('Unsupported file type. Upload JPG, PNG, or PDF.');
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    alert('File too large. Max 20 MB.');
    return;
  }
  uploadedFile = file;
  showPreview(file);
  updateExtractBtn();
}

function showPreview(file) {
  dropzoneInner.classList.add('hidden');
  btnClearFile.style.display = 'inline-block';

  if (file.type === 'application/pdf') {
    previewImg.classList.add('hidden');
    previewFilename.textContent = file.name;
    previewPdf.classList.remove('hidden');
  } else {
    previewPdf.classList.add('hidden');
    const reader = new FileReader();
    reader.onload = e => { previewImg.src = e.target.result; previewImg.classList.remove('hidden'); };
    reader.readAsDataURL(file);
  }
}

btnClearFile.addEventListener('click', e => {
  e.stopPropagation();
  uploadedFile = null;
  fileInput.value = '';
  previewImg.classList.add('hidden');
  previewPdf.classList.add('hidden');
  dropzoneInner.classList.remove('hidden');
  btnClearFile.style.display = 'none';
  sectionResults.classList.add('hidden');
  downloadBar.classList.add('hidden');
  extractionResult = null;
  updateExtractBtn();
});

// ---- Payment rows ----
function addPaymentRow(narration = '', payType = 'Individual', amount = '') {
  rowCount++;
  const id = rowCount;

  if (id === 1) {
    const labels = document.createElement('div');
    labels.className = 'row-col-labels';
    labels.id = 'row-col-labels';
    labels.innerHTML = '<span>Narration</span><span>Payment Type</span><span>Amount (INR)</span><span></span>';
    paymentRowsContainer.prepend(labels);
  }

  const row = document.createElement('div');
  row.className = 'payment-row';
  row.id = `prow-${id}`;
  row.innerHTML = `
    <input type="text" placeholder="e.g. Payment 1" value="${narration}" class="pr-narration" />
    <select class="pr-type">
      <option value="Individual" ${payType === 'Individual' ? 'selected' : ''}>Individual</option>
      <option value="NBD" ${payType === 'NBD' ? 'selected' : ''}>NBD</option>
      <option value="Auction" ${payType === 'Auction' ? 'selected' : ''}>Auction</option>
      <option value="Broker" ${payType === 'Broker' ? 'selected' : ''}>Broker</option>
      <option value="Commission" ${payType === 'Commission' ? 'selected' : ''}>Commission</option>
    </select>
    <input type="number" placeholder="e.g. 32000" value="${amount}" class="pr-amount" />
    <button class="btn-remove-row" title="Remove row">×</button>
  `;
  row.querySelector('.btn-remove-row').addEventListener('click', () => {
    row.remove();
    if (paymentRowsContainer.querySelectorAll('.payment-row').length === 0) {
      document.getElementById('row-col-labels')?.remove();
      rowCount = 0;
    }
    updateExtractBtn();
  });
  paymentRowsContainer.appendChild(row);
  updateExtractBtn();
}

document.getElementById('btn-add-row').addEventListener('click', () => addPaymentRow());
addPaymentRow('Payment 1', 'Individual', '');

procIdInput.addEventListener('input', updateExtractBtn);
regNumberInput.addEventListener('input', updateExtractBtn);

function updateExtractBtn() {
  const hasFile = !!uploadedFile;
  const hasProcId = procIdInput.value.trim() !== '';
  const hasRegNum = regNumberInput.value.trim() !== '';
  const hasRows = paymentRowsContainer.querySelectorAll('.payment-row').length > 0;

  if (!hasFile) extractHint.textContent = 'Upload a cheque or statement to continue';
  else if (!hasProcId || !hasRegNum) extractHint.textContent = 'Fill in Proc ID and Reg Number to continue';
  else if (!hasRows) extractHint.textContent = 'Add at least one payment row';
  else extractHint.textContent = '';

  btnExtract.disabled = !(hasFile && hasProcId && hasRegNum && hasRows);
}

// ---- Manual entry — enable download when all fields filled ----
function checkManualFieldsComplete() {
  if (!extractionResult) return;
  const { status } = extractionResult;
  if (status === 'conflict' || status === 'call_error') {
    const allFilled = finalBeneName.value.trim() &&
      finalAccountNumber.value.trim() &&
      finalIfsc.value.trim();
    btnDownload.disabled = !allFilled;
    btnDownload.classList.toggle('ready', !!allFilled);
  }
}

[finalBeneName, finalAccountNumber, finalIfsc].forEach(input => {
  input.addEventListener('input', checkManualFieldsComplete);
});

// ---- Extract ----
btnExtract.addEventListener('click', runExtraction);

async function runExtraction() {
  overlay.classList.remove('hidden');
  overlayText.textContent = 'Reading document...';
  sectionResults.classList.add('hidden');
  downloadBar.classList.add('hidden');
  extractionResult = null;

  try {
    const { base64, mimeType } = await fileToBase64(uploadedFile);
    const docType = document.querySelector('input[name="docType"]:checked').value;

    overlayText.textContent = 'Agent 1 extracting account details...';
    resetAgentCards();

    const res = await fetch('/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-passcode': sessionPasscode },
      body: JSON.stringify({
        base64,
        mimeType,
        docType,
        proc_id: procIdInput.value.trim(),
        reg_number: regNumberInput.value.trim(),
      }),
    });

    const data = await res.json();
    if (res.ok === false && !data.status) throw new Error(data.error || 'Server error');

    extractionResult = data;
    overlayText.textContent = 'Done. Showing results...';
    setTimeout(() => {
      overlay.classList.add('hidden');
      showResults(data);
    }, 300);

  } catch (e) {
    overlay.classList.add('hidden');
    alert('Extraction failed: ' + e.message);
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      const dataUrl = e.target.result;
      const [header, base64] = dataUrl.split(',');
      const mimeType = header.match(/:(.*?);/)[1];
      resolve({ base64, mimeType });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function resetAgentCards() {
  document.getElementById('agent1-status').textContent = 'Extracting...';
  document.getElementById('agent1-status').className = 'agent-status';
  document.getElementById('agent1-fields').innerHTML = '';
  document.getElementById('agent2-status').textContent = 'Waiting...';
  document.getElementById('agent2-status').className = 'agent-status';
  document.getElementById('agent2-fields').innerHTML = '';
  document.getElementById('qc-banner').innerHTML = '';
  document.getElementById('qc-banner').className = 'qc-banner';
  document.getElementById('digit-warning-banner').classList.add('hidden');
  document.getElementById('digit-warning-banner').textContent = '';
}

function renderAgentFields(el, data) {
  if (!data) { el.innerHTML = '<span style="color:var(--text-3);font-size:12px;">No data</span>'; return; }
  el.innerHTML = `
    <div><span class="field-name">Name </span><span class="field-val">${data.bene_name ?? '—'}</span></div>
    <div><span class="field-name">Account </span><span class="field-val">${data.account_number ?? '—'}</span></div>
    <div><span class="field-name">IFSC </span><span class="field-val">${data.ifsc ?? '—'}</span></div>
  `;
}

function showResults(data) {
  sectionResults.classList.remove('hidden');
  downloadBar.classList.remove('hidden');
  manualNotice.classList.add('hidden');

  const a1Status = document.getElementById('agent1-status');
  const a1Fields = document.getElementById('agent1-fields');
  const a2Status = document.getElementById('agent2-status');
  const a2Fields = document.getElementById('agent2-fields');
  const qcBanner = document.getElementById('qc-banner');
  const digitBanner = document.getElementById('digit-warning-banner');

  // Reset download state
  btnDownload.disabled = true;
  btnDownload.classList.remove('ready');

  if (data.status === 'verified') {
    a1Status.textContent = 'Extraction complete';
    a1Status.classList.add('ok');
    renderAgentFields(a1Fields, data.agent1);

    a2Status.textContent = 'Verified — all fields match';
    a2Status.classList.add('ok');
    renderAgentFields(a2Fields, data.agent2?.corrected);

    qcBanner.textContent = 'Both agents agree. Data verified. Download is ready.';
    qcBanner.classList.add('verified');

    finalBeneName.value = data.final.bene_name ?? '';
    finalAccountNumber.value = data.final.account_number ?? '';
    finalIfsc.value = data.final.ifsc ?? '';

    btnDownload.disabled = false;
    btnDownload.classList.add('ready');

    if (data.digit_warning) {
      digitBanner.textContent = 'Warning: ' + data.digit_warning;
      digitBanner.classList.remove('hidden');
    }

  } else if (data.status === 'conflict') {
    a1Status.textContent = 'Extraction complete';
    a1Status.classList.add('ok');
    renderAgentFields(a1Fields, data.agent1);

    a2Status.textContent = 'Conflict detected';
    a2Status.classList.add('conflict-err');
    renderAgentFields(a2Fields, data.agent2?.corrected);

    qcBanner.innerHTML = `<strong>CONFLICT DETECTED</strong> — The two AI agents gave different results and do not agree.<br><span class="conflict-reason">Reason: ${data.conflict_reason || 'Discrepancy in extracted values'}</span>`;
    qcBanner.classList.add('conflict');

    // Clear final fields — user must enter manually
    finalBeneName.value = '';
    finalAccountNumber.value = '';
    finalIfsc.value = '';

    manualNotice.textContent = 'Both agents disagreed. Look at the document and enter the correct values manually above. Download enables when all three fields are filled.';
    manualNotice.classList.remove('hidden');

    if (data.digit_warning) {
      digitBanner.textContent = 'Warning: ' + data.digit_warning;
      digitBanner.classList.remove('hidden');
    }

  } else if (data.status === 'call_error') {
    a1Status.textContent = data.agent1 ? 'Partial extraction' : 'Failed';
    a1Status.classList.add('conflict-err');
    renderAgentFields(a1Fields, data.agent1);

    a2Status.textContent = 'Could not run';
    a2Status.classList.add('conflict-err');
    a2Fields.innerHTML = '<span style="color:var(--text-3);font-size:12px;">—</span>';

    qcBanner.innerHTML = `<strong>CALL ERROR</strong> — The AI could not process this document.<br><span class="conflict-reason">Detail: ${data.error_detail || 'Unknown error'}</span>`;
    qcBanner.classList.add('call-error');

    // Clear final fields — user must enter manually
    finalBeneName.value = '';
    finalAccountNumber.value = '';
    finalIfsc.value = '';

    manualNotice.textContent = 'The AI failed to extract data from this document. Enter the values manually by looking at the document. Download enables when all three fields are filled.';
    manualNotice.classList.remove('hidden');
  }

  document.getElementById('section-results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---- Download CSV ----
btnDownload.addEventListener('click', downloadCSV);

async function downloadCSV() {
  const procId = procIdInput.value.trim();
  const regNum = regNumberInput.value.trim();
  const beneName = finalBeneName.value.trim();
  const accountNum = finalAccountNumber.value.trim();
  const ifsc = finalIfsc.value.trim();

  const rows = paymentRowsContainer.querySelectorAll('.payment-row');
  if (!rows.length) { alert('No payment rows found.'); return; }

  // Log the submission
  if (extractionResult?.log_id) {
    fetch('/api/log-submission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-passcode': sessionPasscode },
      body: JSON.stringify({
        log_id: extractionResult.log_id,
        proc_id: procId,
        reg_number: regNum,
        original_status: extractionResult.status,
        submitted_values: { bene_name: beneName, account_number: accountNum, ifsc },
      }),
    }).catch(() => {}); // fire and forget — don't block CSV download
  }

  const headers = ['Proc ID', 'Reg number', 'Narration', 'Payment type', 'Bene Name', 'Amount', 'Account number', 'IFSC'];
  const csvRows = [headers.join(',')];

  rows.forEach(row => {
    const narration = row.querySelector('.pr-narration').value.trim();
    const payType = row.querySelector('.pr-type').value;
    const amount = row.querySelector('.pr-amount').value.trim();
    const cells = [procId, regNum, narration, payType, beneName, amount, accountNum, ifsc];
    csvRows.push(cells.map(c => `"${c.replace(/"/g, '""')}"`).join(','));
  });

  const csv = csvRows.join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `${procId}_${regNum}_${today}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
