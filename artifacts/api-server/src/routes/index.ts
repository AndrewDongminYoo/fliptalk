import { Router, type IRouter } from "express";
import healthRouter from "./health";
import translationRouter from "./translation";
import conversationsRouter from "./conversations";

const router: IRouter = Router();

router.use(healthRouter);
router.use(translationRouter);
router.use(conversationsRouter);

export default router;
