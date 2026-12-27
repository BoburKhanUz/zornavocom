import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  apiErrorMessagesUzLatn,
  renderGeneratedModule,
  translitMessages,
  validationMessagesUzLatn,
} from '@zornavo/shared';
import { apiErrorCyrlOverrides, validationCyrlOverrides } from '../src/overrides';

const ROOT = resolve(__dirname, '../../..');
const UPDATE = process.env.UPDATE_I18N === '1';

/** Generatsiya qilinadigan kirill lug'atlari (ilovalarning o'zinikilari — ularning testlarida). */
const TARGETS = [
  {
    file: 'packages/shared/src/i18n/api-errors.uz-Cyrl.ts',
    render: () =>
      renderGeneratedModule({
        exportName: 'apiErrorMessagesUzCyrl',
        type: 'Record<string, string>',
        source:
          'packages/shared/src/i18n/api-errors.ts; tuzatishlar: packages/i18n-tools/src/overrides.ts',
        command: 'pnpm --filter @zornavo/i18n-tools i18n:gen',
        value: translitMessages(apiErrorMessagesUzLatn, apiErrorCyrlOverrides),
      }),
  },
  {
    file: 'packages/shared/src/i18n/validation-messages.uz-Cyrl.ts',
    render: () =>
      renderGeneratedModule({
        exportName: 'validationMessagesUzCyrl',
        type: 'Record<string, string>',
        source:
          'packages/shared/src/i18n/validation-messages.ts; tuzatishlar: packages/i18n-tools/src/overrides.ts',
        command: 'pnpm --filter @zornavo/i18n-tools i18n:gen',
        value: translitMessages(validationMessagesUzLatn, validationCyrlOverrides),
      }),
  },
];

describe("generatsiya qilingan uz-Cyrl lug'atlari dolzarb", () => {
  it.each(TARGETS)('$file', ({ file, render }) => {
    const path = resolve(ROOT, file);
    const next = render();
    if (UPDATE) writeFileSync(path, next);
    expect(
      readFileSync(path, 'utf8') === next,
      `${file} eskirgan — \`pnpm --filter @zornavo/i18n-tools i18n:gen\` ni ishga tushiring`,
    ).toBe(true);
  });
  it("qo'lda tuzatishlar faqat mavjud kalitlarga", () => {
    expect(
      Object.keys(apiErrorCyrlOverrides).filter((k) => !(k in apiErrorMessagesUzLatn)),
    ).toEqual([]);
  });
});
