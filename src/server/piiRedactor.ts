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

function passesLuhn(value: string): boolean {
  const digits = value.replace(/\D/g, '').split('').reverse().map(Number);
  const sum = digits.reduce((total, digit, index) => {
    if (index % 2 === 0) return total + digit;
    return total + (digit > 4 ? digit * 2 - 9 : digit * 2);
  }, 0);
  return sum % 10 === 0;
}

function toAsciiDigits(value: string): string {
  return value.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - '०'.charCodeAt(0)));
}

const PII_PATTERNS: Array<{
  type: PiiCategory;
  token: string;
  regex: RegExp;
  isMatch?: (value: string) => boolean;
}> = [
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
    isMatch: (value) => /^\d{4}(?:[ -]\d{4}){3}$/.test(value) || passesLuhn(value),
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
      /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\b0?[6-9]\d{4}[\s.-]?\d{5}\b|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b|\+\d{1,3}[\s.-]?\d{8,12}\b)/g,
  },
  {
    type: 'address',
    token: '[REDACTED_ADDRESS]',
    // Street addresses (e.g. "42 MG Road", "123 Market St", "Flat 4B, 18 Linking Road, Pune 411001")
    regex:
      /\b(?:flat|apt|apartment|suite|house|plot|shop|sector|block)?\s*\d{1,5}[A-Za-z]?(?:,\s*|\s+)[A-Za-z0-9.\s]{2,36}\b(?:street|st\.?|road|rd\.?|avenue|ave\.?|lane|ln\.?|boulevard|blvd\.?|drive|dr\.?|nagar|marg|colony|chowk|plaza|park|way)\b(?:,?\s*[A-Za-z\s]{2,24})?(?:,?\s*\b\d{5,6}\b)?/gi,
    isMatch: (value) => !/\b(?:on|in) the (?:way|road|drive|park|lane)\b/i.test(value),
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

  let working = toAsciiDigits(input);
  const counts = new Map<PiiCategory, number>();

  for (const rule of PII_PATTERNS) {
    working = working.replace(rule.regex, (match) => {
      if (rule.isMatch && !rule.isMatch(match)) return match;
      counts.set(rule.type, (counts.get(rule.type) ?? 0) + 1);
      return rule.token;
    });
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
