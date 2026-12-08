import app from './app';
import { startAuthCleanup } from './lib/authCleanup';
import { startGoogleRedirectCheck } from './lib/googleRedirectCheck';
import { assertValidTranslatorStartupConfig } from './lib/translator';

/**
 * Entry point for running the API inside another Node HTTP server (the web
 * document server in `artifacts/face-translate/start.mjs`). It runs the same
 * startup checks and background jobs as `index.ts` but does not listen; the
 * caller passes the returned Express app every `/api` request.
 */
export function createApiHandler() {
  assertValidTranslatorStartupConfig();
  startAuthCleanup();
  startGoogleRedirectCheck();
  return app;
}
