/**
 * I-4 (ACCEPTANCE-REPORT): arizadagi bank rekvizitlari tasdiqlanganda `pending_verification` to'lov rekvizitiga
 * aylanadi (studio bilan bir xil shifrlash) — artist ularni qayta kiritmaydi.
 */
import { after, before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PartnerApplicationCrypto } from '../src/partners/partner-application.crypto';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("I-4: ariza rekvizitlari → to'lov rekviziti", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let partner: Staff;
  let finance: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    partner = await fx.staff('+998907393001', 'partners.manage');
    finance = await fx.staff('+998907393002', 'payouts.execute');
  });

  after(async () => {
    await app.close();
  });

  const application = async (userId: string, kind: 'artist' | 'label', payload: object) => {
    const id = randomUUID();
    const payloadEnc = app.get(PartnerApplicationCrypto).seal(id, payload as never);
    await fx.prisma.partnerApplication.create({
      data: {
        id,
        userId,
        kind,
        status: 'submitted',
        submittedAt: new Date(),
        payloadEnc,
        summary: {
          displayName: kind === 'artist' ? 'Bank Artist' : 'Bank Leybl',
          genres: ['pop'],
          links: [],
        },
      },
    });
    const r = await http({
      method: 'POST',
      url: `/admin/partners/applications/${id}/decision`,
      headers: bearer(partner.at),
      payload: { decision: 'approve' },
    });
    expect(r.statusCode).toBe(200);
    return r.json() as { artistId: string | null; labelId: string | null };
  };

  it("artist: tasdiqdan keyin studio'da rekvizit bor (tekshiruvda), shifrlangan, moliya ro'yxatida", async () => {
    const applicant = await fx.listener('+998907393003');
    const out = await application(applicant.userId, 'artist', {
      kind: 'artist',
      fullName: 'Bobur Karimov',
      birthDate: '1995-01-01',
      phone: '+998907393003',
      bank: {
        holderName: 'Bobur Karimov',
        bankName: 'Kapitalbank',
        account: '20208000900100200300',
        mfo: '01018',
        inn: '',
      },
    });
    const acc = await fx.prisma.payoutAccount.findFirstOrThrow({
      where: { artistId: out.artistId!, isDefault: true, deletedAt: null },
    });
    expect(acc).toMatchObject({
      status: 'pending_verification',
      type: 'bank_account',
      displayMask: '2020 •••• 0300',
      holderName: 'Bobur Karimov',
      bankName: 'Kapitalbank',
      createdByUserId: applicant.userId,
    });
    expect(acc.detailsEnc).not.toContain('20208000900100200300');
    expect(
      app.get(FieldEncryptionService).decryptJson(acc.detailsEnc, `payout_account:${acc.id}`),
    ).toMatchObject({ accountNumber: '20208000900100200300', mfo: '01018' });
    const bank = await http({
      method: 'GET',
      url: '/studio/payout/bank',
      headers: bearer(applicant.at),
    });
    expect(bank.json()).toMatchObject({
      accountMasked: '2020 •••• 0300',
      status: 'pending_verification',
      holderName: 'Bobur Karimov',
    });
    const list = (
      await http({ method: 'GET', url: '/admin/payout-accounts', headers: bearer(finance.at) })
    ).json();
    expect(list.map((a: { id: string }) => a.id)).toContain(acc.id);
    const audit = await fx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'partner.application.approve' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.meta).toMatchObject({
      payoutAccountId: acc.id,
      payoutAccountMask: '2020 •••• 0300',
    });
    expect(JSON.stringify(audit.meta)).not.toContain('20208000900100200300');
  });

  it('leybl: STIR va hisob raqami bilan; rekvizitsiz ariza — rekvizit yaratilmaydi; mavjud rekvizit almashtirilmaydi', async () => {
    const owner = await fx.listener('+998907393004');
    const out = await application(owner.userId, 'label', {
      kind: 'label',
      legalName: 'Bank Records MCHJ',
      stir: '301234567',
      directorFullName: 'Direktor Ismi',
      phone: '+998907393004',
      email: 'lbl@zornavo.uz',
      legalAddress: 'Toshkent',
      bankAccount: '20208000900100200999',
      bankMfo: '00873',
    });
    const acc = await fx.prisma.payoutAccount.findFirstOrThrow({
      where: { labelId: out.labelId!, isDefault: true },
    });
    expect(acc).toMatchObject({
      status: 'pending_verification',
      holderType: 'label',
      holderName: 'Bank Records MCHJ',
      displayMask: '2020 •••• 0999',
    });
    expect(
      app.get(FieldEncryptionService).decryptJson(acc.detailsEnc, `payout_account:${acc.id}`),
    ).toMatchObject({ accountNumber: '20208000900100200999', mfo: '00873', stir: '301234567' });

    const noBank = await fx.listener('+998907393005');
    const o2 = await application(noBank.userId, 'artist', {
      kind: 'artist',
      fullName: 'Rekvizitsiz Artist',
      birthDate: '1996-01-01',
      phone: '+998907393005',
    });
    expect(await fx.prisma.payoutAccount.count({ where: { artistId: o2.artistId! } })).toBe(0);

    // Mavjud artist sahifasiga ariza (artistda allaqachon tasdiqlangan rekvizit bor) — tegilmaydi.
    const existing = await fx.artist('Rekvizitli Artist');
    const keep = await fx.prisma.payoutAccount.create({
      data: {
        holderType: 'artist',
        artistId: existing.id,
        type: 'card',
        detailsEnc: 'x',
        displayMask: '8600 •••• 0001',
        holderName: 'Eski',
        isDefault: true,
        status: 'verified',
      },
    });
    const applicant = await fx.listener('+998907393006');
    const id = randomUUID();
    await fx.prisma.partnerApplication.create({
      data: {
        id,
        userId: applicant.userId,
        kind: 'artist',
        artistId: existing.id,
        status: 'submitted',
        submittedAt: new Date(),
        summary: { displayName: 'Rekvizitli Artist', genres: [], links: [] },
        payloadEnc: app
          .get(PartnerApplicationCrypto)
          .seal(id, {
            kind: 'artist',
            fullName: 'Yangi Egasi',
            birthDate: '1990-01-01',
            phone: '+998907393006',
            bank: {
              holderName: 'Yangi Egasi',
              bankName: 'Xalq banki',
              account: '8600123412341234',
              mfo: '',
              inn: '',
            },
          }),
      },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/partners/applications/${id}/decision`,
          headers: bearer(partner.at),
          payload: { decision: 'approve' },
        })
      ).statusCode,
    ).toBe(200);
    const accounts = await fx.prisma.payoutAccount.findMany({ where: { artistId: existing.id } });
    expect(accounts.map((a) => a.id)).toEqual([keep.id]);
  });
});
