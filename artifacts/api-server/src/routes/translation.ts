import { Router, type IRouter } from 'express';
import {
  GetTranslationStatusResponse,
  ListLanguagesResponse,
  TranslateTextBody,
  TranslateTextResponse,
} from '@workspace/api-zod';
import {
  LANGUAGES,
  DeepLNotConfiguredError,
  DeepLRequestError,
  isConfigured,
  translate,
} from '../lib/deepl';
import { getOwnerId } from '../middlewares/session';
import { consumeTranslationQuota } from '../middlewares/rateLimit';

const router: IRouter = Router();

// Only reports whether translation is available. Exact DeepL account usage
// figures are operator-only information and are deliberately not exposed.
router.get('/translation/status', (_req, res) => {
  res.json(
    GetTranslationStatusResponse.parse({
      configured: isConfigured(),
      characterCount: null,
      characterLimit: null,
    }),
  );
});

router.get('/translation/languages', (_req, res) => {
  res.json(ListLanguagesResponse.parse(LANGUAGES));
});

router.post('/translate', async (req, res): Promise<void> => {
  const parsed = TranslateTextBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { text, sourceLang, targetLang } = parsed.data;
  if (!text.trim()) {
    res.status(400).json({ error: 'Text is empty' });
    return;
  }
  if (!consumeTranslationQuota(req, res, getOwnerId(req), text.length)) {
    return;
  }
  try {
    const result = await translate(text, sourceLang, targetLang);
    res.json(TranslateTextResponse.parse(result));
  } catch (err) {
    if (err instanceof DeepLNotConfiguredError) {
      res.status(503).json({ error: 'DeepL API key is not configured' });
      return;
    }
    if (err instanceof DeepLRequestError) {
      req.log.error(
        { status: err.status, message: err.message },
        'DeepL translate failed',
      );
      res.status(502).json({ error: 'Translation provider request failed' });
      return;
    }
    throw err;
  }
});

export default router;
