// Production entry point: one process serves the web documents and the API on
// one origin. The document server hands every /api request to the Express app
// built from artifacts/api-server (run `pnpm run build` in both packages first).
import { createAppServer } from './server.mjs';
import { createApiHandler } from '../api-server/dist/embedded.mjs';

const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error('PORT must be a valid TCP port');
}

createAppServer({ api: createApiHandler() }).listen(port, '0.0.0.0', () => {
  console.log(`Web and API server listening on port ${port}`);
});
