import { Router, type IRouter } from "express";
import {
  GetTranslationStatusResponse,
  ListLanguagesResponse,
  TranslateTextBody,
  TranslateTextResponse,
} from "@workspace/api-zod";
import {
  LANGUAGES,
  DeepLNotConfiguredError,
  DeepLRequestError,
  isConfigured,
  translate,
  usage,
} from "../lib/deepl";

const router: IRouter = Router();

router.get("/translation/status", async (req, res): Promise<void> => {
  if (!isConfigured()) {
    res.json(GetTranslationStatusResponse.parse({ configured: false, characterCount: null, characterLimit: null }));
    return;
  }
  try {
    const u = await usage();
    res.json(
      GetTranslationStatusResponse.parse({
        configured: true,
        characterCount: u?.characterCount ?? null,
        characterLimit: u?.characterLimit ?? null,
      }),
    );
  } catch (err) {
    req.log.warn({ err }, "DeepL usage lookup failed");
    res.json(GetTranslationStatusResponse.parse({ configured: true, characterCount: null, characterLimit: null }));
  }
});

router.get("/translation/languages", (_req, res) => {
  res.json(ListLanguagesResponse.parse(LANGUAGES));
});

router.post("/translate", async (req, res): Promise<void> => {
  const parsed = TranslateTextBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { text, sourceLang, targetLang } = parsed.data;
  if (!text.trim()) {
    res.status(400).json({ error: "Text is empty" });
    return;
  }
  try {
    const result = await translate(text, sourceLang, targetLang);
    res.json(TranslateTextResponse.parse(result));
  } catch (err) {
    if (err instanceof DeepLNotConfiguredError) {
      res.status(503).json({ error: "DeepL API key is not configured" });
      return;
    }
    if (err instanceof DeepLRequestError) {
      req.log.error({ status: err.status, message: err.message }, "DeepL translate failed");
      res.status(502).json({ error: err.message });
      return;
    }
    throw err;
  }
});

export default router;
