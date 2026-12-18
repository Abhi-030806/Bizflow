import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { createApp } from "./app.js";
import nodemailer from "nodemailer";
import { log } from "./http.js";
const config = z
  .object({
    DATABASE_URL: z
      .url({ protocol: /^postgres(ql)?$/ })
      .refine((value) => !value.includes("REPLACE_ME")),
    APP_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .refine((value) => new URL(value).origin === value),
    JWT_SECRET: z
      .string()
      .min(32)
      .refine((v) => !v.includes("REPLACE_ME")),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    MAIL_FROM: z.email().optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  })
  .parse(process.env);
const db = new PrismaClient();
if (
  process.env.NODE_ENV === "production" &&
  !config.APP_ORIGIN.startsWith("https:")
)
  throw Error("HTTPS required");
const mail = config.SMTP_URL
  ? nodemailer.createTransport({ url: config.SMTP_URL, requireTLS: true })
  : null;
const app = createApp(db, config.APP_ORIGIN, {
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
});
const server = app.listen(config.PORT, "127.0.0.1", () =>
  log.info({ port: config.PORT }, "API listening"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close(() => void db.$disconnect()));
