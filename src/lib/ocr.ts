import { normalizeMerchant } from './matching.ts';
import type { ExpenseCategory, LineItem } from './types.ts';

export interface ParsedReceiptData {
  merchant: string;
  normalizedMerchant: string;
  date: string;
  subtotalCents: number;
  taxCents: number;
  tipCents: number;
  totalCents: number;
  currency: string;
  cardLast4?: string;
  category: ExpenseCategory;
  ocrConfidence: number;
  lineItems: LineItem[];
  rawText: string;
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function toTitleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .replace(/\bInc\.?\b/gi, 'Inc.')
    .replace(/\bLlc\b/gi, 'LLC')
    .trim();
}

function parseCentsFromString(val: string): number {
  const num = Number.parseFloat(val.replace(/,/g, ''));
  if (Number.isNaN(num)) return 0;
  return Math.round(num * 100);
}

export function classifyExpenseCategory(merchantAndText: string): ExpenseCategory {
  const text = merchantAndText.toLowerCase();
  if (/vercel|aws|cloudflare|railway|heroku|digitalocean|hosting|cloud/.test(text)) {
    return 'Cloud & Hosting';
  }
  if (/figma|notion|linear|slack|adobe|openai|github|stripe|saas|seat|subscription|software/.test(text)) {
    return 'Software & SaaS';
  }
  if (/coffee|latte|cafe|restaurant|sweetgreen|chipotle|lunch|dinner|bakery|bistro|blue bottle|croissant/.test(text)) {
    return 'Meals & Coffee';
  }
  if (/uber|lyft|delta|united|airline|hotel|airbnb|parking|flight|rideshare|trip/.test(text)) {
    return 'Travel & Rideshare';
  }
  if (/apple|staples|home depot|best buy|desk|monitor|keyboard|supply|hardware|amazon/.test(text)) {
    return 'Office & Hardware';
  }
  if (/verizon|at&t|comcast|fiber|internet|electric|utility/.test(text)) {
    return 'Utilities & Internet';
  }
  return 'Other';
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function extractDateFromText(text: string, fallbackDate = '2026-11-11'): string {
  const isoMatch = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number.parseInt(isoMatch[1], 10);
    const m = Number.parseInt(isoMatch[2], 10);
    const d = Number.parseInt(isoMatch[3], 10);
    if (isValidCalendarDate(y, m, d)) {
      return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    }
  }

  const usMatch = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (usMatch) {
    const y = Number.parseInt(usMatch[3], 10);
    const m = Number.parseInt(usMatch[1], 10);
    const d = Number.parseInt(usMatch[2], 10);
    if (isValidCalendarDate(y, m, d)) {
      return `${usMatch[3]}-${usMatch[1].padStart(2, '0')}-${usMatch[2].padStart(2, '0')}`;
    }
  }

  const namedMatch = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/i
  );
  if (namedMatch) {
    const monthStr = MONTH_MAP[namedMatch[1].toLowerCase()] ?? '11';
    const y = Number.parseInt(namedMatch[3], 10);
    const m = Number.parseInt(monthStr, 10);
    const d = Number.parseInt(namedMatch[2], 10);
    if (isValidCalendarDate(y, m, d)) {
      return `${namedMatch[3]}-${monthStr}-${namedMatch[2].padStart(2, '0')}`;
    }
  }

  return fallbackDate;
}

export function parseReceiptText(
  rawText: string,
  options?: { fallbackMerchant?: string; fallbackDate?: string }
): ParsedReceiptData {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let merchant = options?.fallbackMerchant ?? 'Scanned Merchant';
  for (const line of lines.slice(0, 5)) {
    if (/^(from|subject|date|invoice|receipt|order|thanks|organization)\b[:\s]/i.test(line)) {
      continue;
    }
    if (/^\d{1,4}\s+/.test(line) && /,/.test(line)) continue;
    if (line.length >= 2 && line.length <= 60) {
      merchant = line === line.toUpperCase() ? toTitleCase(line) : line;
      break;
    }
  }

  const date = extractDateFromText(rawText, options?.fallbackDate ?? '2026-11-11');

  let subtotalCents = 0;
  let taxCents = 0;
  let tipCents = 0;
  let totalCents = 0;
  let cardLast4: string | undefined;
  const lineItems: LineItem[] = [];

  for (const line of lines) {
    const cardMatch = line.match(
      /(?:visa|mastercard|amex|card|ending\s+in|ending|\*{2,4})\s*[^\d]{0,6}(\d{4})\b/i
    );
    if (cardMatch) {
      cardLast4 = cardMatch[1];
    }

    const totalMatch = line.match(
      /(?:grand\s+total|total\s+charged|amount\s+paid|balance\s+due|total)\s*[:\-]?\s*\$?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{2}))/i
    );
    if (totalMatch && !/subtotal/i.test(line)) {
      totalCents = parseCentsFromString(totalMatch[1]);
      continue;
    }

    const subtotalMatch = line.match(
      /subtotal\s*[:\-]?\s*\$?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{2}))/i
    );
    if (subtotalMatch) {
      subtotalCents = parseCentsFromString(subtotalMatch[1]);
      continue;
    }

    const taxMatch = line.match(
      /(?:sales\s+)?tax\s*[:\-]?\s*\$?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{2}))/i
    );
    if (taxMatch) {
      taxCents = parseCentsFromString(taxMatch[1]);
      continue;
    }

    const tipMatch = line.match(
      /(?:tip|gratuity)\s*[:\-]?\s*\$?\s*(\d{1,6}(?:,\d{3})*(?:\.\d{2}))/i
    );
    if (tipMatch) {
      tipCents = parseCentsFromString(tipMatch[1]);
      continue;
    }

    const itemMatch = line.match(
      /^(?:(\d+)\s*[x×]\s+)?(.+?)(?:\s*[x×]\s*(\d+))?(?:\s*\([^)]*\))?\s+\$?\s*(\d{1,6}(?:,\d{3})*\.\d{2})$/i
    );
    if (
      itemMatch &&
      !/^(subtotal|tax|sales tax|tip|total|amount|balance|change|visa|mastercard|amex)/i.test(
        itemMatch[2]
      )
    ) {
      const qty = Number.parseInt(itemMatch[1] || itemMatch[3] || '1', 10) || 1;
      const lineTotalCents = parseCentsFromString(itemMatch[4]);
      lineItems.push({
        id: `li_${lineItems.length + 1}`,
        description: itemMatch[2].trim(),
        quantity: qty,
        unitPriceCents: Math.round(lineTotalCents / qty),
        totalCents: lineTotalCents,
      });
    }
  }

  if (subtotalCents === 0 && lineItems.length > 0) {
    subtotalCents = lineItems.reduce((sum, item) => sum + item.totalCents, 0);
  }
  if (totalCents === 0 && subtotalCents > 0) {
    totalCents = subtotalCents + taxCents + tipCents;
  }
  if (subtotalCents === 0 && totalCents > 0) {
    subtotalCents = Math.max(0, totalCents - taxCents - tipCents);
  }

  const category = classifyExpenseCategory(`${merchant} ${rawText}`);
  const confidence =
    totalCents > 0 && merchant !== 'Scanned Merchant' ? 96 : totalCents > 0 ? 88 : 74;

  return {
    merchant,
    normalizedMerchant: normalizeMerchant(merchant),
    date,
    subtotalCents,
    taxCents,
    tipCents,
    totalCents,
    currency: 'USD',
    cardLast4,
    category,
    ocrConfidence: confidence,
    lineItems,
    rawText,
  };
}

export async function extractReceiptWithOptionalAI(params: {
  rawText?: string;
  imageBase64?: string;
  fallbackMerchant?: string;
  fallbackAmountCents?: number;
  fallbackDate?: string;
  fallbackCardLast4?: string;
}): Promise<ParsedReceiptData> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (apiKey && params.imageBase64 && params.imageBase64.startsWith('data:image/')) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Extract receipt JSON with keys: merchant, date (YYYY-MM-DD), subtotalCents, taxCents, tipCents, totalCents, cardLast4, lineItems ([{description, quantity, unitPriceCents, totalCents}]).',
                },
                { type: 'image_url', image_url: { url: params.imageBase64 } },
              ],
            },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content) as Partial<ParsedReceiptData>;
          if (
            typeof parsed.merchant === 'string' &&
            parsed.merchant.trim().length > 0 &&
            typeof parsed.totalCents === 'number' &&
            Number.isFinite(parsed.totalCents) &&
            parsed.totalCents >= 0
          ) {
            const totalCents = Math.round(parsed.totalCents);
            const safeLineItems: LineItem[] = Array.isArray(parsed.lineItems)
              ? parsed.lineItems.map((item, idx) => {
                  const qty =
                    typeof item?.quantity === 'number' &&
                    Number.isFinite(item.quantity) &&
                    item.quantity > 0
                      ? Math.round(item.quantity)
                      : 1;
                  const itemTotal =
                    typeof item?.totalCents === 'number' &&
                    Number.isFinite(item.totalCents) &&
                    item.totalCents >= 0
                      ? Math.round(item.totalCents)
                      : 0;
                  const unitPrice =
                    typeof item?.unitPriceCents === 'number' &&
                    Number.isFinite(item.unitPriceCents) &&
                    item.unitPriceCents >= 0
                      ? Math.round(item.unitPriceCents)
                      : Math.round(itemTotal / qty);
                  return {
                    id: typeof item?.id === 'string' && item.id ? item.id : `li_${idx + 1}`,
                    description:
                      typeof item?.description === 'string' && item.description.trim()
                        ? item.description.trim()
                        : `Item ${idx + 1}`,
                    quantity: qty,
                    unitPriceCents: unitPrice,
                    totalCents: itemTotal,
                  };
                })
              : [];

            return {
              merchant: parsed.merchant.trim(),
              normalizedMerchant: normalizeMerchant(parsed.merchant),
              date:
                typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
                  ? parsed.date
                  : params.fallbackDate || '2026-11-11',
              subtotalCents:
                typeof parsed.subtotalCents === 'number' && Number.isFinite(parsed.subtotalCents)
                  ? Math.max(0, Math.round(parsed.subtotalCents))
                  : totalCents,
              taxCents:
                typeof parsed.taxCents === 'number' && Number.isFinite(parsed.taxCents)
                  ? Math.max(0, Math.round(parsed.taxCents))
                  : 0,
              tipCents:
                typeof parsed.tipCents === 'number' && Number.isFinite(parsed.tipCents)
                  ? Math.max(0, Math.round(parsed.tipCents))
                  : 0,
              totalCents,
              currency: 'USD',
              cardLast4:
                typeof parsed.cardLast4 === 'string'
                  ? parsed.cardLast4.replace(/\D/g, '').slice(-4) || undefined
                  : undefined,
              category: classifyExpenseCategory(parsed.merchant),
              ocrConfidence: 98,
              lineItems: safeLineItems,
              rawText: params.rawText || `AI OCR: ${parsed.merchant.trim()}`,
            };
          }
        }
      }
    } catch {
      // Fall back cleanly to deterministic parser below
    }
  }

  if (params.rawText && params.rawText.trim().length > 0) {
    const parsed = parseReceiptText(params.rawText, {
      fallbackMerchant: params.fallbackMerchant,
      fallbackDate: params.fallbackDate,
    });
    if (parsed.totalCents === 0 && params.fallbackAmountCents) {
      parsed.totalCents = params.fallbackAmountCents;
      parsed.subtotalCents = params.fallbackAmountCents;
    }
    if (!parsed.cardLast4 && params.fallbackCardLast4) {
      parsed.cardLast4 = params.fallbackCardLast4;
    }
    return parsed;
  }

  const merchant = params.fallbackMerchant || 'Blue Bottle Coffee';
  const totalCents = params.fallbackAmountCents ?? 1850;
  return {
    merchant,
    normalizedMerchant: normalizeMerchant(merchant),
    date: params.fallbackDate || '2026-11-11',
    subtotalCents: Math.round(totalCents * 0.92),
    taxCents: totalCents - Math.round(totalCents * 0.92),
    tipCents: 0,
    totalCents,
    currency: 'USD',
    cardLast4: params.fallbackCardLast4 || '4821',
    category: classifyExpenseCategory(merchant),
    ocrConfidence: 93,
    lineItems: [
      {
        id: 'li_1',
        description: `${merchant} Receipt Purchase`,
        quantity: 1,
        unitPriceCents: totalCents,
        totalCents,
      },
    ],
    rawText: `${merchant}\nDate: ${params.fallbackDate || '2026-11-11'}\nTotal: $${(totalCents / 100).toFixed(2)}`,
  };
}
