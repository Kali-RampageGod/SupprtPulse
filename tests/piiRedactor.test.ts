import { describe, expect, it } from 'vitest';
import { redactSensitiveData } from '../src/server/piiRedactor';

describe('piiRedactor', () => {
  it('redacts email addresses and US/Indian phone numbers', () => {
    const input =
      'Reach me at elena@veridianlabs.io or call +91 9823012345 (backup +1 415-555-0192).';
    const result = redactSensitiveData(input);

    expect(result.redactedText).not.toContain('elena@veridianlabs.io');
    expect(result.redactedText).not.toContain('9823012345');
    expect(result.redactedText).not.toContain('415-555-0192');
    expect(result.redactedText).toContain('[REDACTED_EMAIL]');
    expect(result.redactedText).toContain('[REDACTED_PHONE]');
    expect(result.totalRedacted).toBeGreaterThanOrEqual(3);
  });

  it('redacts street addresses, credit cards, and Indian PAN/Aadhaar IDs', () => {
    const input =
      'Ship to Flat 4B, 18 FC Road, Pune 411004. Card 4532 1488 0343 6467, PAN ABCDE1234F.';
    const result = redactSensitiveData(input);

    expect(result.redactedText).not.toContain('FC Road');
    expect(result.redactedText).not.toContain('4532 1488 0343 6467');
    expect(result.redactedText).not.toContain('ABCDE1234F');
    expect(result.redactedText).toContain('[REDACTED_ADDRESS]');
    expect(result.redactedText).toContain('[REDACTED_CARD]');
    expect(result.redactedText).toContain('[REDACTED_ID]');
  });

  it('preserves regular support metrics, HTTP codes, and currency figures', () => {
    const input = 'Pro plans include 1,200 requests/minute and return HTTP 429. Free shipping over Rs. 1,499.';
    const result = redactSensitiveData(input);

    expect(result.totalRedacted).toBe(0);
    expect(result.redactedText).toBe(input);
  });

  it('redacts mobile numbers with a leading zero or Devanagari digits', () => {
    for (const input of ['Call 09876543210', 'माझा नंबर ९८७६५४३२१० आहे']) {
      expect(redactSensitiveData(input).redactedText).toContain('[REDACTED_PHONE]');
    }
  });

  it('keeps order ids and ordinary sentences', () => {
    for (const input of ['order id 1234567890123', 'I ordered 2 sarees on the way']) {
      expect(redactSensitiveData(input).totalRedacted).toBe(0);
    }
  });
});
