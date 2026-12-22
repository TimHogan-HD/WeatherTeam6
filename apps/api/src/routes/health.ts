import { Router, type Request, type Response } from 'express';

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
