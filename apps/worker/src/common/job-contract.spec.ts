import {
  defaultJobId,
  JOB_QUEUE,
  jobPayloadSchemas,
  JOBS,
  QUEUE_JOB_DEFAULTS,
  QUEUES,
  type JobName,
} from '@zornavo/shared';
import { BillingProcessor } from '../billing/billing.processor';
import { DiscoveryProcessor } from '../discovery/discovery.processor';
import { DomainEventsProcessor } from '../domain-events/domain-events.processor';
import { MailProcessor } from '../mail/mail.processor';
import { MaintenanceProcessor } from '../maintenance/maintenance.processor';
import { MediaProcessor } from '../media/media.processor';
import { NotificationsProcessor } from '../notifications/notifications.processor';
import { PresaleProcessor } from '../presale/presale.processor';
import { PrivacyProcessor } from '../privacy/privacy.processor';
import { RoyaltyProcessor } from '../royalty/royalty.processor';
import { SearchProcessor } from '../search/search.processor';
import type { JobHandlers } from './job-runner';

/** Handler xaritasi konstruktorsiz (bog'liqliklar faqat handler ichida, chaqirilganda kerak). */
const handlersOf = (P: { prototype: { handlers(): JobHandlers } }) =>
  (Object.create(P.prototype) as { handlers(): JobHandlers }).handlers();

const PROCESSORS = [
  MediaProcessor,
  SearchProcessor,
  NotificationsProcessor,
  RoyaltyProcessor,
  BillingProcessor,
  MaintenanceProcessor,
  PrivacyProcessor,
  DiscoveryProcessor,
  DomainEventsProcessor,
  MailProcessor,
  PresaleProcessor,
];

describe('navbat kontrakti (producer ↔ consumer)', () => {
  const all = PROCESSORS.flatMap((P) => Object.keys(handlersOf(P)));

  it('har bir job nomi uchun (dead-letter bundan mustasno) aynan bitta worker handleri', () => {
    const names = (Object.values(JOBS) as JobName[]).filter((n) => n !== JOBS.deadLetter);
    for (const n of names) expect([n, all.filter((h) => h === n).length]).toEqual([n, 1]);
    // Kontraktda yo'q nomga handler yo'q.
    for (const h of all) expect(names).toContain(h);
  });

  it('har bir job nomining navbati va sxemasi bor; navbat sozlamalari bor', () => {
    for (const n of Object.values(JOBS) as JobName[]) {
      expect(jobPayloadSchemas[n]).toBeDefined();
      expect(Object.values(QUEUES)).toContain(JOB_QUEUE[n]);
    }
    for (const q of Object.values(QUEUES)) expect(QUEUE_JOB_DEFAULTS[q]).toBeDefined();
  });

  it('deterministik jobId lar ":" belgisiz (BullMQ ajratuvchisi)', () => {
    const id = '0b4f2f3e-8a51-4c8e-9a39-2f0e7d1c9a10';
    const samples: [JobName, unknown][] = [
      [JOBS.processAsset, { assetId: id }],
      [JOBS.generateRingtone, { ringtoneId: id }],
      [JOBS.transcodeVideo, { videoId: id, moderationItemId: id }],
      [JOBS.audioFeaturesExtract, { trackId: id }],
      [JOBS.audioFeaturesBackfill, { afterTrackId: id, force: true }],
      [
        JOBS.validateUpload,
        { type: 'validate-upload', assetId: id, kind: 'audio', requestedByUserId: id },
      ],
      [
        JOBS.transcodeTrackRevision,
        {
          type: 'transcode-track-revision',
          revisionId: id,
          trackId: id,
          assetId: id,
          requestedByUserId: id,
        },
      ],
      [JOBS.searchIndex, { op: 'upsert', entity: 'track', ids: [id] }],
      [JOBS.searchIndex, { op: 'upsert', entity: 'track', ids: [id, id.replace('0b', '1c')] }],
      [JOBS.searchIndex, { op: 'reindex', entity: 'artist' }],
      [JOBS.releaseFanout, { targetType: 'album', targetId: id }],
      [JOBS.royaltyExecuteRun, { runId: id }],
      [
        JOBS.privacyExport,
        {
          version: 1,
          requestId: id,
          userId: id,
          type: 'export',
          notBefore: new Date().toISOString(),
          requestedAt: new Date().toISOString(),
        },
      ],
      [JOBS.contractPdf, { type: 'contract-pdf', signatureId: id }],
      [
        JOBS.releasePublished,
        { kind: 'release.published', albumId: id, trackIds: [id], artistIds: [id] },
      ],
      [
        JOBS.takedownApplied,
        { kind: 'takedown.applied', targetType: 'track', targetId: id, claimId: id },
      ],
      [JOBS.supportReplied, { kind: 'support.replied', ticketId: id, userId: id, messageId: id }],
    ];
    for (const [name, data] of samples) {
      const parsed = jobPayloadSchemas[name].parse(data);
      const jobId = defaultJobId(name, parsed as never);
      expect(jobId).toBeTruthy();
      expect(jobId).not.toContain(':');
    }
  });

  it("support.replied: messageId bo'yicha deterministik jobId (takror hodisa birlashadi)", () => {
    const t = '0b4f2f3e-8a51-4c8e-9a39-2f0e7d1c9a10';
    const m = '1c4f2f3e-8a51-4c8e-9a39-2f0e7d1c9a11';
    const a = defaultJobId(JOBS.supportReplied, {
      kind: 'support.replied',
      ticketId: t,
      userId: t,
      messageId: m,
    });
    const b = defaultJobId(JOBS.supportReplied, {
      kind: 'support.replied',
      ticketId: t,
      userId: t,
      messageId: m,
    });
    expect(a).toBe(`support-replied-${m}`);
    expect(b).toBe(a);
    expect(
      defaultJobId(JOBS.supportReplied, {
        kind: 'support.replied',
        ticketId: t,
        userId: t,
        messageId: t,
      }),
    ).not.toBe(a);
  });
});
