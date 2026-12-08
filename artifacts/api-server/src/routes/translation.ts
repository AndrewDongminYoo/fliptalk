import { Router, type IRouter } from 'express';
import {
  CheckTranslationBody,
  CheckTranslationResponse,
  GetTranslationStatusResponse,
  ListLanguagesResponse,
} from '@workspace/api-zod';
import {
  LANGUAGES,
  TranslatorConfigError,
  TranslatorNotConfiguredError,
  TranslatorQuotaError,
  TranslatorRequestError,
  isConfigured,
  translate,
} from '../lib/translator';
import { quotaKey } from '../middlewares/session';
import { consumeTranslationQuota } from '../middlewares/rateLimit';
import { signCheckToken } from '../lib/checkToken';

const router: IRouter = Router();

// Only reports whether translation is available. Exact provider account usage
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

// Translates the draft to the partner's language and back to the speaker's
// language. The speaker can read only the back-translation, so it is what they
// check before sending. Each leg is charged against the quota before it runs.
router.post('/translate/check', async (req, res): Promise<void> => {
  const parsed = CheckTranslationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { text, sourceLang, targetLang } = parsed.data;
  if (!text.trim()) {
    res.status(400).json({ error: 'Text is empty' });
    return;
  }
  const key = quotaKey(req);
  if (!consumeTranslationQuota(req, res, key, text.length)) {
    return;
  }
  try {
    const forward = await translate(text, sourceLang, targetLang);
    if (
      !consumeTranslationQuota(req, res, key, forward.translatedText.length)
    ) {
      return;
    }
    const back = await translate(
      forward.translatedText,
      targetLang,
      sourceLang,
    );
    const hasDurableOwner = Boolean(req.user) || !req.ownerIsNew;
    res.json(
      CheckTranslationResponse.parse({
        translatedText: forward.translatedText,
        backTranslatedText: back.translatedText,
        detectedSourceLang: forward.detectedSourceLang,
        ...(hasDurableOwner
          ? {
              checkToken: signCheckToken({
                ownerKey: key,
                originalText: text,
                translatedText: forward.translatedText,
                sourceLang,
                targetLang,
              }),
            }
          : {}),
      }),
    );
  } catch (err) {
    if (err instanceof TranslatorConfigError) {
      req.log.error({ message: err.message }, 'Translator configuration error');
      res.status(503).json({ error: 'Translation provider is misconfigured' });
      return;
    }
    if (err instanceof TranslatorNotConfiguredError) {
      res
        .status(503)
        .json({ error: 'Translation provider key is not configured' });
      return;
    }
    if (err instanceof TranslatorQuotaError) {
      req.log.error(
        { message: err.message },
        'Translator monthly free quota is used up',
      );
      res.status(503).json({ error: 'Translation quota is used up' });
      return;
    }
    if (err instanceof TranslatorRequestError) {
      req.log.error(
        { status: err.status, message: err.message },
        'Translator request failed',
      );
      res.status(502).json({ error: 'Translation provider request failed' });
      return;
    }
    throw err;
  }
});

export default router;
