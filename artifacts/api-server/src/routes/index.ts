import { Router, type IRouter } from 'express';
import translationRouter from './translation';
import conversationsRouter from './conversations';
import authRouter from './auth';

const router: IRouter = Router();

router.use(translationRouter);
router.use(conversationsRouter);
router.use(authRouter);

export default router;
