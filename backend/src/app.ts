import { authentication, type Security } from "./auth.js";
import spec from "./openapi.json" with { type: "json" };
import express, { type RequestHandler } from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import type { PrismaClient } from "@prisma/client";
import { businesses } from "./business.js";
import { catalogRouter } from "./inventory.js";
import { send, fail, errors, log } from "./http.js";
export function createApp(
  db: PrismaClient,
  origin: string | string[],
  security: RequestHandler | Security,
  options?: { slowRequestMs?: number },
) {
  const allowedOrigins = Array.from(
    new Set(
      (Array.isArray(origin) ? origin : [origin])
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  );
  if (allowedOrigins.includes("*")) {
    throw Error("Wildcard CORS origin '*' is not allowed with credentials");
  }
  const allowedSet = new Set(allowedOrigins);
  const primaryOrigin = allowedOrigins[0] ?? "";
  const slowMs = options?.slowRequestMs ?? 300;
  const app = express();
  if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
  }
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      if (durationMs >= slowMs) {
        const routePath =
          req.route && typeof req.route.path === "string"
            ? `${req.baseUrl}${req.route.path}`
            : `${req.baseUrl}${req.path}`;
        log.warn(
          {
            method: req.method,
            route: routePath,
            status: res.statusCode,
            durationMs: Math.round(durationMs),
          },
          "Slow request",
        );
      }
    });
    next();
  });
  app.use(
    helmet(),
    compression({
      filter: (req, res) => {
        const ct = res.getHeader("Content-Type");
        if (typeof ct === "string" && ct.includes("text/event-stream")) {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
    cors({
      origin: (reqOrigin, cb) =>
        cb(null, !reqOrigin || allowedSet.has(reqOrigin)),
      credentials: true,
    }),
    rateLimit({
      windowMs: 60000,
      limit: 120,
      handler: (_req, res) => fail(res, 429, "RATE_LIMITED"),
    }),
    express.json({ limit: "16kb" }),
    cookieParser(),
  );
  app.get("/api/v1/openapi.json", (_req, res) => res.json(spec));
  app.get("/api/v1/health", (_req, res) => send(res, { status: "ok" }));
  app.get("/api/v1/ready", async (_req, res) => {
    try {
      await db.business.count({ take: 1 });
      send(res, { status: "ready" });
    } catch {
      fail(res, 503, "DATABASE_UNAVAILABLE");
    }
  });
  const auth =
    typeof security === "function"
      ? null
      : authentication(db, primaryOrigin, security);
  if (auth) {
    app.use("/api/v1", (req, res, next) => {
      res.set("Cache-Control", "no-store");
      const reqOrigin = req.get("Origin");
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        (!reqOrigin || !allowedSet.has(reqOrigin))
      )
        return fail(res, 403, "ORIGIN_DENIED");
      next();
    });
    app.use("/api/v1/auth", auth.router);
  }
  const identify =
    typeof security === "function" ? security : auth!.identify;
  app.use("/api/v1/catalog", catalogRouter(db, identify));
  app.use(
    "/api/v1/businesses",
    businesses(
      db,
      identify,
      typeof security === "function" ? undefined : security.deliver,
    ),
  );
  app.use((_req, res) => fail(res, 404, "NOT_FOUND"));
  app.use(errors);
  return app;
}
