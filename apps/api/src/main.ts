import './instrument';
import 'reflect-metadata';
import type { Server, ServerResponse } from 'node:http';
import { createApp } from './app.factory';

/** Boshlangan so'rovlarga beriladigan vaqt; undan uzog'i (osilib qolgan ulanish) kutilmaydi. */
const DRAIN_MS = 10_000;

async function bootstrap() {
  const app = await createApp();
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen({ port, host: '0.0.0.0' });

  // Nest'ning `enableShutdownHooks` tartibi teskari: avval Redis va baza, keyin HTTP server yopiladi — oradagi
  // so'rovlar 500 olardi. Shu sabab avval yangi ulanishlar to'xtaydi va boshlangan so'rovlar tugaydi.
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    const within = (p: Promise<unknown>) =>
      Promise.race([p, new Promise((resolve) => setTimeout(resolve, DRAIN_MS))]).catch(
        () => undefined,
      );
    const http = app.getHttpAdapter().getHttpServer() as Server;
    // Ochiq (keep-alive) ulanishlar yangi so'rovlar bilan yopilishni cho'zib yubormasin: oxirgi javob bilan uziladi.
    http.prependListener('request', (_req, res: ServerResponse) =>
      res.setHeader('connection', 'close'),
    );
    await within(app.getHttpAdapter().getInstance().close());
    http.closeAllConnections();
    await within(app.close());
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
}

void bootstrap();
