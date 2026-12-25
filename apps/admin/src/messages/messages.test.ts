import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  compareCatalogs,
  flattenMessages,
  formatCatalogIssues,
  renderGeneratedModule,
  translitMessages,
} from '@zornavo/shared';
import { uz } from './uz';
import { uzCyrl } from './uz-Cyrl';
import { ru } from './ru';
import { en } from './en';
import { cyrlOverrides } from './uz-Cyrl.overrides';

const CYRL_FILE = fileURLToPath(new URL('./uz-Cyrl.ts', import.meta.url));
const COMMAND = 'pnpm --filter @zornavo/admin i18n:cyrl';

function renderCyrl() {
  return renderGeneratedModule({
    exportName: 'uzCyrl',
    type: 'DeepStrings<AdminMessages>',
    imports: [
      "import type { DeepStrings } from '@zornavo/panel-ui/i18n';",
      "import type { AdminMessages } from './uz';",
    ],
    source: 'apps/admin/src/messages/uz.ts; tuzatishlar: uz-Cyrl.overrides.ts',
    command: COMMAND,
    value: translitMessages(uz, cyrlOverrides),
  });
}

describe("Admin lug'atlari", () => {
  it("uz-Cyrl generatsiyasi dolzarb (uz-Latn + qo'lda tuzatishlar)", () => {
    const next = renderCyrl();
    if (process.env.UPDATE_I18N === '1') writeFileSync(CYRL_FILE, next);
    expect(
      readFileSync(CYRL_FILE, 'utf8') === next,
      `messages/uz-Cyrl.ts eskirgan — \`${COMMAND}\``,
    ).toBe(true);
  });

  it("qo'lda tuzatishlar faqat mavjud kalitlarga", () => {
    const keys = flattenMessages(uz);
    expect(Object.keys(cyrlOverrides).filter((k) => !(k in keys))).toEqual([]);
  });

  it("4 til: bir xil kalitlar, bo'sh qiymat yo'q, parametrlar mos, kirillda lotin qolmagan", () => {
    const issues = compareCatalogs(
      uz,
      { 'uz-Cyrl': uzCyrl, ru, en },
      { skipLatin: Object.keys(cyrlOverrides) },
    );
    expect(issues, formatCatalogIssues(issues)).toEqual([]);
  });
});
