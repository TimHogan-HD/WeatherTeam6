import { Router, type Request, type Response } from 'express';
import { sendServerError } from '../lib/http.js';
import { liveReading, REUSE_MS } from '../lib/uptime/liveReading.js';

export const healthRouter: Router = Router();

// Public and unauthenticated. `commit` is what the `release` workflow compares
// with the commit it released (`.github/scripts/check-live.mjs`); null anywhere
// but Vercel, and there too if system environment variables are off.
healthRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    data: { status: 'ok', commit: process.env['VERCEL_GIT_COMMIT_SHA'] || null },
    error: null,
    status: 200,
  });
});

/**
 * The state of every part the app depends on, for the owner's phone widget, which can hold no key.
 * **Public, so it says only what a stranger may read**: names, states, counts and ages, never a
 * place, an account or an error's text (`PublicItem`). One reading serves every caller for a minute.
 */
healthRouter.get('/health/uptime', async (_req: Request, res: Response) => {
  try {
    const data = await liveReading();
    res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${REUSE_MS / 1000}`);
    res.status(200).json({ data, error: null, status: 200 });
  } catch (err) {
    sendServerError(res, err, 'GET /health/uptime');
  }
});
