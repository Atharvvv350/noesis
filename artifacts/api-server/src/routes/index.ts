import { Router, type IRouter } from "express";
import { rateLimit } from "../lib/rateLimit.js";
import healthRouter from "./health";
import configRouter from "./config";
import meRouter from "./me";
import notebooksRouter from "./notebooks";
import notesRouter from "./notes";
import aiRouter from "./ai";

const router: IRouter = Router();

// Check 3.5 & 5.4: General API rate limit (120 requests per minute per user/IP)
router.use(rateLimit(120, 60_000));

router.use(healthRouter);
router.use(configRouter);
router.use(meRouter);
router.use(notebooksRouter);
router.use(notesRouter);
router.use(aiRouter);

export default router;
