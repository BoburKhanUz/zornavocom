import { REDACTED, redactAuditPayload } from './redact';

describe('redactAuditPayload', () => {
  it("sirlarni olib tashlaydi, telefon/emailni maskalaydi, ID'larni saqlaydi", () => {
    const out = redactAuditPayload({
      id: '01a29e04-0000-7000-8000-000000000001',
      userId: '01a29e04-0000-7000-8000-000000000002',
      phone: '+998901234567',
      email: 'user@example.com',
      password: 'hunter2hunter2',
      refreshToken: 'abc',
      detailsEnc: 'v1:...',
      providerTokenEnc: 'v1:...',
      cardNumber: '8600123412341234',
      pinfl: '12345678901234',
      holderName: 'Ali Valiyev',
      status: 'active',
      amountMinor: '1000',
      nested: { contactPhone: '+998911112233', items: [{ email: 'a@b.uz', code: '123456' }] },
    });
    expect(out).toEqual({
      id: '01a29e04-0000-7000-8000-000000000001',
      userId: '01a29e04-0000-7000-8000-000000000002',
      phone: '+99890***4567',
      email: 'u***@example.com',
      holderName: REDACTED,
      status: 'active',
      amountMinor: '1000',
      nested: { contactPhone: '+99891***2233', items: [{ email: 'a***@b.uz' }] },
    });
    expect(JSON.stringify(out)).not.toMatch(
      /hunter2|8600123412341234|12345678901234|Ali Valiyev|1234567/,
    );
  });

  it('entity_changes diff formatida ham ishlaydi', () => {
    const out = redactAuditPayload({
      title: { from: 'A', to: 'B' },
      email: { from: 'old@example.com', to: 'new@example.com' },
      passwordHash: { from: 'x', to: 'y' },
      payoutDetailsEnc: { from: 'x', to: 'y' },
    });
    expect(out).toEqual({
      title: { from: 'A', to: 'B' },
      email: { from: 'o***@example.com', to: 'n***@example.com' },
    });
  });

  it("null/primitivlar va sanalar o'zgarmaydi", () => {
    expect(redactAuditPayload(null)).toBeNull();
    expect(redactAuditPayload('x')).toBe('x');
    const d = new Date();
    expect(redactAuditPayload({ at: d, phone: null })).toEqual({ at: d, phone: null });
  });

  it('`__proto__` kaliti prototipni almashtirmaydi va ichidagi sirlar ham olib tashlanadi', () => {
    const out = redactAuditPayload(
      JSON.parse('{"a":1,"__proto__":{"isAdmin":true,"password":"x"}}') as Record<string, unknown>,
    );
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(out.isAdmin).toBeUndefined();
    expect(JSON.stringify(out)).toBe('{"a":1,"__proto__":{"isAdmin":true}}');
  });
});
