import fs from "node:fs";
import path from "node:path";
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

function resolveFrontendDistDir(): string | null {
  const candidates = [
    process.env.STATIC_DIR,
    path.resolve(process.cwd(), "artifacts/noted-ai/dist/public"),
    path.resolve(process.cwd(), "../noted-ai/dist/public"),
    path.resolve(__dirname, "../../noted-ai/dist/public"),
    path.resolve(__dirname, "../noted-ai/dist/public"),
  ].filter((value): value is string => Boolean(value));

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return null;
}

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Security headers on every response
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean)
  : ["http://localhost:5173", "http://localhost:3000", "http://127.0.0.1:5173"];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || process.env.NODE_ENV !== "production") {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
  }),
);

// Support base64 OCR payloads up to 10MB (~13.5MB base64) while preventing unbounded requests
app.use(express.json({ limit: "16mb" }));
app.use(express.urlencoded({ extended: true, limit: "16mb" }));

// Strict API CSP scoped to /api JSON/SSE endpoints so HTML pages can load fonts, Supabase, and WebLLM
app.use(
  "/api",
  (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Content-Security-Policy", "default-src 'self'");
    next();
  },
  router,
);

// Serve built Vite SPA frontend when present (enables single-server web deployment)
const frontendDistDir = resolveFrontendDistDir();
if (frontendDistDir) {
  const indexHtmlPath = path.join(frontendDistDir, "index.html");
  app.use(
    "/assets",
    express.static(path.join(frontendDistDir, "assets"), {
      maxAge: "1y",
      immutable: true,
    }),
  );
  app.use(
    express.static(frontendDistDir, {
      index: false,
      maxAge: "1h",
    }),
  );

  app.get(/^\/(?!api(?:\/|$)).*/, (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexHtmlPath);
  });
}

// Production Error Handling (handle Multer/payload errors clearly without leaking stack traces)
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  req.log?.error({ err: err.message || err, code: err.code, correlationId: req.id }, "Unhandled error caught in Express middleware");

  if (err?.name === "MulterError") {
    const status = err.code === "LIMIT_FILE_SIZE" || err.code === "LIMIT_FIELD_VALUE" ? 413 : 400;
    res.status(status).json({
      error:
        status === 413
          ? "Uploaded file exceeds the 10MB size limit."
          : `Upload error: ${err.message}`,
      correlationId: req.id,
    });
    return;
  }

  if (err?.type === "entity.too.large") {
    res.status(413).json({
      error: "Request payload exceeds the maximum allowed size (16MB).",
      correlationId: req.id,
    });
    return;
  }

  res.status(err.status || 500).json({
    error: "An unexpected server error occurred",
    correlationId: req.id,
  });
});

export default app;
