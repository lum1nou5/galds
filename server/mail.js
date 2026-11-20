import nodemailer from "nodemailer";
import { secret } from "./scan.js";

// Emails the shopping brief to your shopping assistant (settings.assistant.email) from your Gmail.
// Needs GMAIL_USER and GMAIL_APP_PASSWORD in state/secrets.env (a Google app password, not your
// normal password). Read on every send, so no restart is needed after adding them.

export class MailError extends Error {}

export function mailReady() {
  if (!secret("GMAIL_USER") || !secret("GMAIL_APP_PASSWORD")) return { ok: false, reason: "Gmail sending isn't set up on the Mac (see “Shopping assistant by email” in SETUP.md)" };
  return { ok: true };
}

export async function sendAssistantEmail({ to, subject, text }) {
  const ready = mailReady();
  if (!ready.ok) throw new MailError(ready.reason);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to || "")) throw new MailError("No valid shopping assistant email in Settings");
  const user = secret("GMAIL_USER");
  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass: secret("GMAIL_APP_PASSWORD") } });
  try {
    const info = await transport.sendMail({ from: `Galds <${user}>`, to, subject, text });
    return { id: info.messageId };
  } catch (e) {
    throw new MailError(e.code === "EAUTH" ? "Gmail rejected the app password (check GMAIL_APP_PASSWORD in state/secrets.env)" : `Couldn't send the email (${e.code || e.message})`);
  }
}
