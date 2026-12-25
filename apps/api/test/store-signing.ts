/**
 * Do'kon imzolari uchun test yordamchilari (tarmoqsiz):
 * - Apple: openssl bilan o'z "Apple Root CA - G3" → oraliq → leaf zanjiri (haqiqiy Apple OID'lari bilan), ES256 JWS;
 * - Google: Pub/Sub push OIDC ID token (RS256) va unga mos JWKS.
 * Unit (`src/presale/store/*.spec.ts`) va e2e (`presale-store*.e2e-spec.ts`) testlari ishlatadi.
 */
import { execFileSync } from 'node:child_process';
import { createPrivateKey, createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const openssl = (dir: string, args: string[]) =>
  execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });

export interface Pki {
  rootPem: string;
  x5c: string[];
  leafKeyPem: string;
  otherRootPem: string;
}

export function makePki(dir: string, opts: { leafOid?: boolean } = {}): Pki {
  const ec = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
  openssl(dir, [
    'req',
    '-x509',
    ...ec,
    '-keyout',
    'root.key',
    '-out',
    'root.pem',
    '-days',
    '30',
    '-subj',
    '/CN=Test Apple Root CA - G3',
    '-addext',
    'basicConstraints=critical,CA:true',
    '-addext',
    'keyUsage=critical,keyCertSign,cRLSign',
  ]);
  openssl(dir, [
    'req',
    '-x509',
    ...ec,
    '-keyout',
    'other.key',
    '-out',
    'other.pem',
    '-days',
    '30',
    '-subj',
    '/CN=Not Apple',
  ]);
  writeFileSync(
    join(dir, 'int.ext'),
    'basicConstraints=critical,CA:true,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n1.2.840.113635.100.6.2.1=ASN1:NULL\n',
  );
  openssl(dir, [
    'req',
    '-new',
    ...ec,
    '-keyout',
    'int.key',
    '-out',
    'int.csr',
    '-subj',
    '/CN=Test Apple Worldwide Developer Relations CA - G6',
  ]);
  openssl(dir, [
    'x509',
    '-req',
    '-in',
    'int.csr',
    '-CA',
    'root.pem',
    '-CAkey',
    'root.key',
    '-CAcreateserial',
    '-out',
    'int.pem',
    '-days',
    '30',
    '-extfile',
    'int.ext',
  ]);
  writeFileSync(
    join(dir, 'leaf.ext'),
    `basicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\n${opts.leafOid === false ? '' : '1.2.840.113635.100.6.11.1=ASN1:NULL\n'}`,
  );
  openssl(dir, [
    'req',
    '-new',
    ...ec,
    '-keyout',
    'leaf.key',
    '-out',
    'leaf.csr',
    '-subj',
    '/CN=Test Prod ECC Mac App Store and iTunes Store Receipt Signing',
  ]);
  openssl(dir, [
    'x509',
    '-req',
    '-in',
    'leaf.csr',
    '-CA',
    'int.pem',
    '-CAkey',
    'int.key',
    '-CAcreateserial',
    '-out',
    'leaf.pem',
    '-days',
    '30',
    '-extfile',
    'leaf.ext',
  ]);
  const der = (f: string) => openssl(dir, ['x509', '-in', f, '-outform', 'DER']).toString('base64');
  return {
    rootPem: readFileSync(join(dir, 'root.pem'), 'utf8'),
    otherRootPem: readFileSync(join(dir, 'other.pem'), 'utf8'),
    x5c: [der('leaf.pem'), der('int.pem'), der('root.pem')],
    leafKeyPem: readFileSync(join(dir, 'leaf.key'), 'utf8'),
  };
}

const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

export function signJws(pki: Pki, payload: Record<string, unknown>, x5c = pki.x5c): string {
  const head = enc({ alg: 'ES256', x5c });
  const body = enc(payload);
  const sig = createSign('sha256')
    .update(`${head}.${body}`)
    .sign({ key: createPrivateKey(pki.leafKeyPem), dsaEncoding: 'ieee-p1363' })
    .toString('base64url');
  return `${head}.${body}.${sig}`;
}

/** ASSN V2 `signedPayload` (ichida imzolangan `signedTransactionInfo`). */
export function signAppleNotification(
  pki: Pki,
  n: {
    notificationType: string;
    subtype?: string;
    notificationUUID?: string;
    bundleId?: string;
    environment?: string;
    signedDate?: number;
    transaction?: Record<string, unknown> | null;
  },
): string {
  return signJws(pki, {
    notificationType: n.notificationType,
    ...(n.subtype ? { subtype: n.subtype } : {}),
    notificationUUID: n.notificationUUID ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    version: '2.0',
    signedDate: n.signedDate ?? Date.now(),
    data: {
      bundleId: n.bundleId ?? 'uz.zornavo.app',
      environment: n.environment ?? 'Production',
      ...(n.transaction ? { signedTransactionInfo: signJws(pki, n.transaction) } : {}),
    },
  });
}

export interface GoogleOidc {
  kid: string;
  key: KeyObject;
  jwks: { keys: Record<string, unknown>[] };
}

export function makeGoogleOidc(kid = 'test-kid-1'): GoogleOidc {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    kid,
    key: privateKey,
    jwks: {
      keys: [
        {
          ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
          kid,
          alg: 'RS256',
          use: 'sig',
        },
      ],
    },
  };
}

/** Pub/Sub push `Authorization` sarlavhasi uchun ID token. */
export function signPushToken(
  oidc: GoogleOidc,
  claims: Record<string, unknown>,
  kid = oidc.kid,
): string {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: 'RS256', kid, typ: 'JWT' });
  const body = enc({
    iss: 'https://accounts.google.com',
    iat: now,
    exp: now + 3600,
    email_verified: true,
    sub: '1234567890',
    ...claims,
  });
  const sig = createSign('RSA-SHA256')
    .update(`${head}.${body}`)
    .sign(oidc.key)
    .toString('base64url');
  return `${head}.${body}.${sig}`;
}

/** Pub/Sub push tanasi (`message.data` = base64(DeveloperNotification)). */
export function pubsubPush(
  notification: Record<string, unknown>,
  messageId = `${Date.now()}${Math.floor(Math.random() * 1e6)}`,
) {
  return {
    message: {
      data: Buffer.from(JSON.stringify(notification)).toString('base64'),
      messageId,
      publishTime: new Date().toISOString(),
    },
    subscription: 'projects/zornavo/subscriptions/play-rtdn',
  };
}
