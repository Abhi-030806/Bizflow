import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { createApp } from "./app.js";
import nodemailer from "nodemailer";
import { log } from "./http.js";
const originUrl = z
  .url({ protocol: /^https?$/ })
  .refine((value) => new URL(value).origin === value);
const config = z
  .object({
    DATABASE_URL: z
      .url({ protocol: /^postgres(ql)?$/ })
      .refine((value) => !value.includes("REPLACE_ME")),
    APP_ORIGIN: originUrl,
    CORS_ORIGIN: z.string().trim().optional(),
    JWT_SECRET: z
      .string()
      .min(32)
      .refine((v) => !v.includes("REPLACE_ME")),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    MAIL_FROM: z.email().optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    SLOW_REQUEST_MS: z.coerce.number().int().min(1).max(60000).default(300),
  })
  .parse(process.env);
const extraOrigins = (config.CORS_ORIGIN ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((o) => {
    if (o === "*") {
      throw Error("CORS_ORIGIN cannot contain wildcard '*' when credentials are enabled");
    }
    return originUrl.parse(o);
  });
const allowedOrigins = Array.from(new Set([config.APP_ORIGIN, ...extraOrigins]));
const db = new PrismaClient();
if (
  process.env.NODE_ENV === "production" &&
  allowedOrigins.some((o) => !o.startsWith("https:"))
)
  throw Error("HTTPS required");
const mail = config.SMTP_URL
  ? nodemailer.createTransport({ url: config.SMTP_URL, requireTLS: true })
  : null;
const app = createApp(db, allowedOrigins, {
  secret: config.JWT_SECRET,
  deliver:
    mail && config.MAIL_FROM
      ? async (to, kind, token) => {
          await mail.sendMail({
            from: config.MAIL_FROM,
            to,
            subject: "BizFlow " + kind,
            text: config.APP_ORIGIN + "/" + kind + "#token=" + token,
          });
        }
      : undefined,
}, { slowRequestMs: config.SLOW_REQUEST_MS });
const server = app.listen(config.PORT, "0.0.0.0", () =>
  log.info({ port: config.PORT, host: "0.0.0.0" }, "API listening"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close(() => void db.$disconnect()));
