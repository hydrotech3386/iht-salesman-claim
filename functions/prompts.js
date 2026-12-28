'use strict';
/* What the AI is asked, and the shape of its answer. The server owns these so the
   function cannot be used as a general Claude proxy. index.html still holds the same
   text; test/prompts.test.js fails if the two ever differ. */

const RECEIPT_SCHEMA = {
  type:'object',
  properties:{
    receipts:{ type:'array', items:{ type:'object', properties:{
      date:{type:'string', description:'Receipt date as YYYY-MM-DD, or "" if not shown.'},
      amount:{type:'number', description:'Total actually paid, in ringgit.'},
      vendor:{type:'string', description:'Business name printed on the receipt, or "".'},
      description:{type:'string', description:'What the expense was, from the printed receipt.'},
      remarks:{type:'string', description:'Handwriting added by the salesman — customer and/or reason. Verbatim. "" if none.'},
      confident:{type:'boolean', description:'False if the date or amount is unclear.'}
    }, required:['date','amount','vendor','description','remarks','confident'],
       additionalProperties:false } },
    note:{ type:'string', description:'Short reason if a photo could not be read; "" otherwise.' }
  },
  required:['receipts','note'], additionalProperties:false
};
const CAT_HINT = {
  parking:'parking receipts / car park tickets',
  fne:'food & entertainment receipts from restaurants and cafes',
  others:'miscellaneous business expense receipts',
  toll:'toll receipts or a monthly toll / Touch ’n Go statement'
};
function receiptPrompt(cat){
  return `These are photos of ${CAT_HINT[cat]||'expense receipts'} that a Malaysian salesman is claiming.

Return one entry per receipt, in the order the photos are given. If one photo contains several separate receipts, return one entry for each.

For each receipt:
- "amount" is the TOTAL actually paid, as a number in ringgit. If the receipt shows a subtotal, service charge, SST and a total, take the final total. Never add the receipts together.
- "date" is the transaction date as YYYY-MM-DD. Malaysian receipts are usually DD/MM/YYYY — read 03/08/2026 as 2026-08-03, never as 3 August in American order. Use "" if no date is printed.
- "vendor" is the business name printed on the receipt.
- "description" is a short line saying WHAT the expense was, taken from the printed receipt — the vendor and the kind of purchase. For example "Lunch - Restoran Seri Mutiara", "Parking - MBI Ipoh", "Printing - Calibra Enterprise". Do not put the salesman's handwriting in here.
- "remarks" is WHO and WHY: any handwriting the salesman has added to the receipt, typically a customer or company name and/or the reason for the expense. Transcribe it exactly as written, expanding nothing and inventing nothing. Leave it "" if the receipt carries no handwriting. This is how the claim is justified, so getting it right matters.
- Set "confident" to false if the date or the amount is blurred, cropped or ambiguous.
- The photo may be rotated sideways or upside down — read it in whatever orientation it is in.

Read only what is actually printed or written. Do not invent a date or an amount, and do not guess a customer name that is not on the receipt. If a photo shows no readable receipt, leave it out of "receipts" and say why in "note".`;
}

const TNG_SCHEMA = {
  type:'object',
  properties:{
    transactions:{ type:'array', items:{ type:'object', properties:{
      date:{type:'string', description:'Date of the crossing as YYYY-MM-DD.'},
      entry:{type:'string', description:'Entry Location exactly as printed.'},
      exit:{type:'string', description:'Exit Location exactly as printed.'},
      amount:{type:'number', description:'Trans. Amount in ringgit.'},
      confident:{type:'boolean', description:'False if the date or amount is unclear.'}
    }, required:['date','entry','exit','amount','confident'], additionalProperties:false } },
    note:{ type:'string', description:'Short remark if rows were skipped or unreadable; "" otherwise.' }
  },
  required:['transactions','note'], additionalProperties:false
};
const TNG_PROMPT =
`This is a Touch 'n Go card TRANSACTION HISTORY statement belonging to a Malaysian salesman.
The photo may be rotated ninety degrees or upside down — read it in whatever orientation it is in.

Return one entry for each TOLL CROSSING only.

Include a row only when its "Trans. Type" is "Usage" AND its "Sector" is "TOLL".

EXCLUDE, and never return:
- Reload rows: "Trans. Type" of "Reload", "Sector" of "INTERNET RELOAD", or an Entry/Exit location like "OTA-TNGD" or "TD_TNG DIGITAL (M) SDN BHD". These are top-ups of the card, not travel, and claiming them would be claiming money that was never spent on tolls.
- Any summary line at the top of the statement such as "Usage Amount", "Reload Amount", "No. of Usage" or "No. of Reload". Those are totals for the whole period, not individual crossings.

For each toll crossing:
- "amount" is the "Trans. Amount (RM)" column — the charge for that crossing. Do NOT use the "Balance (RM)" column, which is the money left on the card and is a much larger number. If a value is highlighted or circled, it is still read from the Trans. Amount column.
- "date" is the date of the "Exit Date & Time" as YYYY-MM-DD. The statement prints dates like "Jul 16, 2026" — that is 2026-07-16. Ignore the "Posted Date" column, which is when the charge settled and is often a later date.
- "entry" and "exit" are the Entry Location and Exit Location exactly as printed, e.g. "PLUS - KUALA KANGSAR".
- Set "confident" to false if the amount or date is blurred, cut off, or ambiguous.

Read only what is printed. Never invent a crossing or an amount. If nothing readable is present, return an empty list and explain in "note".`;
const ODO_SCHEMA = {
  type:'object',
  properties:{
    readings:{ type:'array', items:{ type:'object', properties:{
      km:{type:'integer', description:'The odometer reading in whole kilometres.'},
      confident:{type:'boolean', description:'True only if every digit is clearly legible.'}
    }, required:['km','confident'], additionalProperties:false } },
    note:{ type:'string', description:'Short reason if nothing could be read; "" otherwise.' }
  },
  required:['readings','note'], additionalProperties:false
};
const ODO_PROMPT =
`These are photos of a vehicle odometer taken by a salesman recording a trip.

For EACH photo, in order, read the total-distance odometer reading and return it in whole kilometres.

Rules:
- Read the main ODO / total distance display, never a trip meter (TRIP A / TRIP B), speedometer, fuel gauge, temperature or clock.
- Malaysian vehicles read in kilometres. Ignore any tenths shown after a decimal point or in a differently-shaded final digit — return whole kilometres only.
- Return the digits exactly as shown. Do not round, guess a plausible mileage, or correct a number that looks unusual.
- Set "confident" to false if the photo is blurred, glared, cropped, or any digit is ambiguous.
- If a photo shows no readable odometer, omit it from "readings" and explain briefly in "note".`;

module.exports = {
  RECEIPT_SCHEMA, receiptPrompt, TNG_SCHEMA, TNG_PROMPT, ODO_SCHEMA, ODO_PROMPT,
};
