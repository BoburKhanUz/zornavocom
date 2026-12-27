import { createServer, type IncomingMessage, type Server } from 'node:http';

/**
 * Minimal in-process S3 (path-style) — integratsiya testlari uchun (MinIO binari mavjud bo'lmaganda).
 * AWS SDK v3 ishlatadigan amallar: PutObject (aws-chunked ham), GetObject, HeadObject, DeleteObject,
 * DeleteObjects, ListObjectsV2. Imzo tekshirilmaydi.
 */
export interface S3Object {
  body: Buffer;
  contentType?: string;
  cacheControl?: string;
  lastModified: Date;
}

export class S3Mock {
  readonly objects = new Map<string, S3Object>(); // `${bucket}/${key}`
  private server?: Server;
  port = 0;

  get endpoint() {
    return `http://127.0.0.1:${this.port}`;
  }

  keys(bucket: string, prefix = ''): string[] {
    return [...this.objects.keys()]
      .filter((k) => k.startsWith(`${bucket}/${prefix}`))
      .map((k) => k.slice(bucket.length + 1))
      .sort();
  }

  get(bucket: string, key: string): S3Object | undefined {
    return this.objects.get(`${bucket}/${key}`);
  }

  put(bucket: string, key: string, body: Buffer, contentType?: string) {
    this.objects.set(`${bucket}/${key}`, { body, contentType, lastModified: new Date() });
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.handle(req).then(
        ({ status, headers, body }) => {
          res.writeHead(status, headers);
          res.end(body);
        },
        (err: Error) => {
          res.writeHead(500, { 'content-type': 'text/plain' });
          res.end(String(err.message));
        },
      );
    });
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', () => r()));
    this.port = (this.server.address() as { port: number }).port;
  }

  async stop(): Promise<void> {
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
  }

  private async readBody(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const enc = String(req.headers['content-encoding'] ?? '');
    const sha = String(req.headers['x-amz-content-sha256'] ?? '');
    if (!enc.includes('aws-chunked') && !sha.startsWith('STREAMING-')) return raw;
    // aws-chunked: <hex>[;chunk-signature=..]\r\n<data>\r\n ... 0\r\n[trailers]\r\n\r\n
    const out: Buffer[] = [];
    let i = 0;
    for (;;) {
      const nl = raw.indexOf('\r\n', i);
      if (nl < 0) break;
      const size = parseInt(raw.subarray(i, nl).toString().split(';')[0], 16);
      if (!size) break;
      out.push(raw.subarray(nl + 2, nl + 2 + size));
      i = nl + 2 + size + 2;
    }
    return Buffer.concat(out);
  }

  private async handle(
    req: IncomingMessage,
  ): Promise<{ status: number; headers: Record<string, string>; body?: Buffer | string }> {
    const url = new URL(req.url ?? '/', 'http://x');
    const [, bucket, ...rest] = url.pathname.split('/');
    const key = decodeURIComponent(rest.join('/'));
    const id = `${bucket}/${key}`;
    const xml = { 'content-type': 'application/xml' };
    if (req.method === 'PUT' && key) {
      const body = await this.readBody(req);
      this.objects.set(id, {
        body,
        contentType: req.headers['content-type'],
        cacheControl: req.headers['cache-control'] as string | undefined,
        lastModified: new Date(),
      });
      return { status: 200, headers: { etag: '"mock"' } };
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && key) {
      const o = this.objects.get(id);
      if (!o)
        return {
          status: 404,
          headers: xml,
          body: req.method === 'HEAD' ? undefined : '<Error><Code>NoSuchKey</Code></Error>',
        };
      const headers: Record<string, string> = {
        'content-length': String(o.body.length),
        'last-modified': o.lastModified.toUTCString(),
        etag: '"mock"',
      };
      if (o.contentType) headers['content-type'] = o.contentType;
      return { status: 200, headers, body: req.method === 'HEAD' ? undefined : o.body };
    }
    if (req.method === 'DELETE' && key) {
      this.objects.delete(id);
      return { status: 204, headers: {} };
    }
    if (req.method === 'POST' && url.searchParams.has('delete')) {
      const body = (await this.readBody(req)).toString();
      for (const m of body.matchAll(/<Key>([^<]+)<\/Key>/g))
        this.objects.delete(`${bucket}/${m[1].replace(/&amp;/g, '&')}`);
      return {
        status: 200,
        headers: xml,
        body: '<?xml version="1.0" encoding="UTF-8"?><DeleteResult></DeleteResult>',
      };
    }
    if (req.method === 'GET' && !key) {
      const prefix = url.searchParams.get('prefix') ?? '';
      const items = this.keys(bucket, prefix)
        .map((k) => {
          const o = this.objects.get(`${bucket}/${k}`)!;
          return `<Contents><Key>${k}</Key><Size>${o.body.length}</Size><LastModified>${o.lastModified.toISOString()}</LastModified></Contents>`;
        })
        .join('');
      return {
        status: 200,
        headers: xml,
        body: `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${bucket}</Name><Prefix>${prefix}</Prefix><IsTruncated>false</IsTruncated>${items}</ListBucketResult>`,
      };
    }
    return { status: 400, headers: xml, body: '<Error><Code>NotImplemented</Code></Error>' };
  }
}
