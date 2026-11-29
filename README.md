# ShopHippy Studio

Your Dream Business Builder.

## Client email replies (quote requests)

Every quote request generates a `client-email-draft` artifact together with the
production pack. It is plain text, ready to copy-paste into a manual email, and
contains only client-stated facts plus non-binding proposed scope — no
invented prices, dates, or commitments.

- **Where to find it:** Admin → open a request → **Client email** tab. Copy
  button and download are available; the draft is also in the ZIP export at
  `<reference>/01-analysis/client-email-draft.txt`.
- **Reply-To:** defaults to `shophippy.us@gmail.com`. Override with
  `CLIENT_REPLY_EMAIL` in `.env.local` and Vercel environment variables.
- **Sending policy:** draft-only by default. Auto-send is off until you
  explicitly enable it and add working SMTP credentials. Nothing client-facing
  is sent automatically without that configuration and the client's recorded
  contact consent.

### Enable auto-send (optional)

1. In Gmail, turn on 2FA and create an **App Password** for the sending account.
2. Add these to `.env.local` and to the Vercel project environment:
   - `CLIENT_EMAIL_AUTO_SEND=true`
   - `SMTP_HOST=smtp.gmail.com`
   - `SMTP_PORT=587`
   - `SMTP_USER=shophippy.us@gmail.com`
   - `SMTP_PASSWORD=<your Gmail App Password>`
   - `CLIENT_EMAIL_FROM="ShopHippy <shophippy.us@gmail.com>"` (optional)
   - `CLIENT_REPLY_EMAIL=shophippy.us@gmail.com`
3. Redeploy. The reply is then sent at most once, only within **1 hour of
   submission**, and only when the client consented to contact at submission.
   Failed sends are recorded in the audit log and the draft remains available
   for manual sending.

Do not commit real passwords to the repository.
