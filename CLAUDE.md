# Payment File Generator

## Purpose
Internal Vutto tool. Uploads a cancelled cheque or bank statement image/PDF, extracts account number + IFSC + beneficiary name via dual Claude Vision agents, and generates a payment file CSV in the exact format used by the Vutto accounts team.

## Run
```bash
cd work/11-payment-file-generator
cp .env.example .env        # add your ANTHROPIC_API_KEY
npm install
npm start
# Open http://localhost:3000
```

## CSV Output Format
```
Proc ID, Reg number, Narration, Payment type, Bene Name, Amount, Account number, IFSC
```

## Agent Architecture
- **Agent 1 (Extractor):** Claude claude-sonnet-4-6 Vision. Reads cheque/statement, returns JSON {bene_name, account_number, ifsc}.
- **Agent 2 (Verifier):** Same model, adversarial prompt. Checks Agent 1's output against the same image. Returns {agrees, corrected, reason}.
- **Status green:** Both agree, download enabled immediately.
- **Status yellow:** Discrepancy found, user reviews diff and checks override box.

## Document Types Supported
- Cancelled cheque: JPG, PNG, PDF
- Bank statement: JPG, PNG, PDF
- Max size: 20 MB

## Testing
Vivek is sending 20 sample cheque+payment file pairs for accuracy testing. Run each through the tool, compare extracted values to known CSV. Target: 95%+ accuracy on account number and IFSC.

## Feeds Into
- Vutto payment processing (accounts team uploads the CSV to bank portal)

## Phase 2 (not built yet)
- DMS/Superleap integration to auto-pull Proc ID + deal details
- Auto-trigger on Proc ID creation
- Notion logging per transaction
