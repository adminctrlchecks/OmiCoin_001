// Server-only email. Real delivery needs SMTP settings (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS,
// MAIL_FROM). Until they are set, no email can leave the server, so run with REQUIRE_EMAIL_CONFIRMATION=false (sign-up then signs
// the person straight in); with it ON, new sign-ups cannot complete until an admin runs deploy/confirm-user.sh.
// Links are never written to logs in production.
export interface Mail { to: string; subject: string; text: string; link: string }

export async function sendMail(m: Mail): Promise<boolean> {
  const host = process.env["SMTP_HOST"];
  if (!host) {
    if (process.env["NODE_ENV"] !== "production" && process.env["OMI_DEV_MAIL_LOG"] === "1") console.info(`[dev mail] to=${m.to} link=${m.link}`);
    else console.warn("[mail] SMTP is not configured; email not sent.");
    return false;
  }
  const { createTransport } = await import("nodemailer");
  const port = Number(process.env["SMTP_PORT"] ?? 587);
  const t = createTransport({
    host, port, secure: port === 465,
    ...(process.env["SMTP_USER"] ? { auth: { user: process.env["SMTP_USER"], pass: process.env["SMTP_PASS"] ?? "" } } : {}),
  });
  await t.sendMail({
    from: process.env["MAIL_FROM"] ?? "Omicoin <no-reply@omicoin.org>", to: m.to, subject: m.subject,
    text: `${m.text}\n\n${m.link}\n\nIf you did not ask for this, you can ignore this email.`,
  });
  return true;
}

export const siteUrl = () => (process.env["SITE_URL"] ?? "http://localhost:3000").replace(/\/+$/, "");
