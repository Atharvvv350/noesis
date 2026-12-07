# Noesis Supabase Auth Email Templates

Custom HTML email templates aligned with Noesis’s **Scholar’s Folio** visual system (`DESIGN.md`):
- Aged Vellum canvas (`#f8f6f1`), Warm Cream paper card (`#fcfbf8`), Burnt Umber CTA (`#8d5e35`), Espresso Ink (`#30261d`), and Muted Sepia (`#685645`)
- Automatic warm-charcoal dark-mode adaptation (`@media (prefers-color-scheme: dark)` + Outlook `[data-ogsc]`)
- Pure table/CSS Noesis open-folio seal (zero external images and zero inline `<svg>` tags, so Gmail and Outlook render it without blocked-image warnings)
- Single-column responsive layout (`560px` card) with full-width mobile CTA and selectable monospace URL fallback

## Included Templates

| File | Supabase Dashboard Template | Suggested Subject |
|---|---|---|
| `confirm-signup.html` | **Confirm signup** | `Confirm your Noesis account` |
| `reset-password.html` | **Reset password** | `Reset your Noesis password` |
| `magic-link.html` | **Magic Link** | `Your Noesis sign-in link` |
| `change-email.html` | **Change Email Address** | `Confirm your new Noesis email` |

## Visual Preview

Open `email-templates/preview.html` directly in any browser (or copy/paste from its studio toolbar) to inspect all four templates across **Desktop / Mobile (375px)** and **Light Paper / Dark Charcoal** modes.

## How to Apply in Supabase Dashboard

Supabase locks email template editing on its built-in shared mailer (`Set up custom SMTP to edit templates`). Enable **Custom SMTP** first to unlock the template editors and remove the 2-emails/hour sandbox cap:

1. Open your project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Go to **Authentication → Notifications / Email** (or **Project Settings → Authentication → SMTP Settings**) and toggle on **Enable Custom SMTP**:
   - **Resend (recommended if you have a domain):** Host `smtp.resend.com`, Port `465` (or `587`), Username `resend`, Password `<Resend API Key>`, Sender name `Noesis`, Sender email `noreply@yourdomain.com`.
   - **Brevo (free tier, 300/day):** Host `smtp-relay.brevo.com`, Port `587`, Username `<Brevo login email>`, Password `<Brevo SMTP Key>`, Sender name `Noesis`.
   - **Gmail (quickest if you don't have a domain yet):** Turn on 2-Step Verification on your Google account, create an **App Password**, then use Host `smtp.gmail.com`, Port `465`, Username `your@gmail.com`, Password `<16-char App Password>`, Sender name `Noesis`, Sender email `your@gmail.com`.
3. Click **Save**, then return to **Authentication → Emails** (or **Email Templates**):
   - Select the matching template tab (**Confirm signup**, **Reset password**, **Magic Link**, **Change Email Address**).
   - Update the **Subject** field to the suggested subject line above.
   - Paste the full HTML from the corresponding `.html` file (or click **Copy Supabase HTML** in `preview.html`) into the **Body (HTML)** editor.
   - Click **Save**.

## Notes on Google Sign-Up & Sender Branding

- **Google OAuth vs. Email Confirmation:** Signing in with Google normally authenticates immediately via OAuth without sending a Supabase confirmation email, unless Supabase is configured to require email confirmation or send a security/magic-link notice. Customizing **Confirm signup**, **Magic Link**, **Reset password**, and **Change Email Address** covers every transactional auth message Supabase sends.
- **Re-generating after edits:** If you adjust colors, fonts, or shared layout in `email-templates/build.mjs`, run:
  ```bash
  node email-templates/build.mjs
  ```
