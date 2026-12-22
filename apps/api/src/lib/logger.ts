import pino from 'pino';
import { describeError } from './describeError.js';

const envLevel = process.env.LOG_LEVEL;
const level =
  envLevel !== undefined && envLevel !== ''
    ? envLevel
    : process.env.NODE_ENV === 'production'
      ? 'info'
      : 'debug';

export const logger = pino({
  level,
  // The last line of defence, not the rule: a call site still logs through
  // describeError. This catches one that passes the error, or its message, as is.
  serializers: { err: describeError },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-cron-secret"]',
      'req.body.password',
      'req.body.passphrase',
      'req.body.token',
      'req.body.apiKey',
      'req.body.api_key',
      '*.password',
      '*.passphrase',
      '*.secret',
      '*.connectionString',
      '*.token',
      '*.apiKey',
      '*.api_key',
    ],
    censor: '[REDACTED]',
  },
});
