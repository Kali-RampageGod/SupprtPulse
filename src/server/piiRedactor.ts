export type PiiCategory = 'email' | 'phone' | 'address' | 'card' | 'gov_id';

export interface PiiRedactionHit {
  type: PiiCategory;
  count: number;
}

export interface PiiRedactionResult {
  redactedText: string;
  redactions: PiiRedactionHit[];
  totalRedacted: number;
}

const PII_PATTERNS: Array<{ type: PiiCategory; token: string; regex: RegExp }> = [
  {
    type: 'email',
    token: '[REDACTED_EMAIL]',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    type: 'card',
    token: '[REDACTED_CARD]',
    // 13 to 19 digits grouped by spaces or hyphens (credit/debit cards)
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
  },
  {
    type: 'gov_id',
    token: '[REDACTED_ID]',
    // Indian PAN (ABCDE1234F) or 12-digit Aadhaar (1234 5678 9012)
    regex: /\b(?:[A-Z]{5}\d{4}[A-Z]|\d{4}[\s-]\d{4}[\s-]\d{4})\b/g,
  },
  {
    type: 'phone',
    token: '[REDACTED_PHONE]',
    // International (+91, +1, +44, etc.), US formatted, or 10-digit Indian mobile numbers (6-9xxxxxxxxx)
    regex:
      /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\b[6-9]\d{4}[\s.-]?\d{5}\b|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b|\+\d{1,3}[\s.-]?\d{8,12}\b)/g,
  },
  {
    type: 'address',
    token: '[REDACTED_ADDRESS]',
    // Street addresses (e.g. "42 MG Road", "123 Market St", "Flat 4B, 18 Linking Road, Pune 411001")
    regex:
      /\b(?:flat|apt|apartment|suite|house|plot|shop|sector|block)?\s*\d{1,5}[A-Za-z]?(?:,\s*|\s+)[A-Za-z0-9.\s]{2,36}\b(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|boulevard|blvd\.?|drive|dr\.?|nagar|marg|colony|chowk|plaza|park|way)\b(?:,?\s*[A-Za-z\s]{2,24})?(?:,?\s*\b\d{5,6}\b)?/gi,
  },
];

/**
 * Redacts sensitive personal information (emails, phone numbers, street addresses,
 * payment cards, and government IDs) before text is sent to any LLM or embedding model.
 */
export function redactSensitiveData(input: string): PiiRedactionResult {
  if (!input) {
    return { redactedText: '', redactions: [], totalRedacted: 0 };
  }

  let working = input;
  const counts = new Map<PiiCategory, number>();

  for (const rule of PII_PATTERNS) {
    const matches = working.match(rule.regex);
    if (matches && matches.length > 0) {
      counts.set(rule.type, (counts.get(rule.type) ?? 0) + matches.length);
      working = working.replace(rule.regex, rule.token);
    }
  }

  const redactions: PiiRedactionHit[] = Array.from(counts.entries()).map(([type, count]) => ({
    type,
    count,
  }));
  const totalRedacted = redactions.reduce((sum, item) => sum + item.count, 0);

  return {
    redactedText: working,
    redactions,
    totalRedacted,
  };
}
