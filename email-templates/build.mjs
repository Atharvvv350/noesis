import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Palette & typography aligned directly with DESIGN.md ("The Scholar's Folio").
 * All body/muted text pairs pass >= 4.5:1 WCAG AA contrast on both paper and dark charcoal.
 */
const TOKENS = {
  light: {
    canvas: '#f3f0ea', // Honed Limestone
    card: '#fcfbf8', // Bright Vellum Sheet
    slip: '#f3efe9', // Archival slip
    ink: '#1c1917', // Carbon Charcoal Ink
    muted: '#5e5852', // Warm Slate Text
    border: '#d6d0c6', // Limestone Hairline Border
    innerRule: '#e0dad0',
    primary: '#7a2e2e', // Oxblood Bookcloth
    primaryText: '#fcfbf8',
    accent: '#913b3b', // Crimson-Oxblood Seal
  },
  dark: {
    canvas: '#141210', // Obsidian Desk
    card: '#1d1a17', // Dark Folio Sheet
    slip: '#24201c',
    ink: '#f2ede4', // Warm Ivory Ink
    muted: '#aba296',
    border: '#352f29',
    innerRule: '#2c2722',
    primary: '#c7864d', // Burnished Amber-Brass
    primaryText: '#141210',
    accent: '#cc6a5c',
  },
  fonts: {
    serif: "'EB Garamond', Georgia, 'Times New Roman', serif",
    sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    mono: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
};

export const TEMPLATES = [
  {
    id: 'confirm-signup',
    filename: 'confirm-signup.html',
    supabaseName: 'Confirm signup',
    triggerNote: 'Sent after creating an account with email and password (or resending verification).',
    subject: 'Confirm your Noesis account',
    preheader: 'Confirm your email address to open your Noesis notebooks.',
    heading: 'Confirm your email address',
    leadHtml:
      'Your study desk for <strong class="ink-strong" style="color: #1c1917; font-weight: 600;">{{ .Email }}</strong> is ready. Confirm your email address below to activate your account and open your notebooks.',
    ctaLabel: 'Confirm email address',
    ctaHref: '{{ .ConfirmationURL }}',
    fallbackLabel: 'Or paste this confirmation link into your browser',
    fallbackUrl: '{{ .ConfirmationURL }}',
    reassurance:
      'Your notes and uploaded files stay yours—never shared.',
    disclaimer:
      'If you did not create a Noesis account, you can safely ignore this message—no account will be activated.',
    sampleData: {
      '{{ .Email }}': 'elena.vance@university.edu',
      '{{ .NewEmail }}': '',
      '{{ .ConfirmationURL }}':
        'https://noesis.app/auth/v1/verify?token=pkce_8f3a91c0d4e2&type=signup&redirect_to=https://noesis.app/dashboard',
      '{{ .SiteURL }}': 'https://noesis.app',
    },
  },
  {
    id: 'reset-password',
    filename: 'reset-password.html',
    supabaseName: 'Reset password',
    triggerNote: 'Sent when clicking "Forgot password?" on sign-in or "Send Reset Email" in Settings.',
    subject: 'Reset your Noesis password',
    preheader: 'Use this secure link to choose a new password for your Noesis account.',
    heading: 'Reset your password',
    leadHtml:
      'A password reset was requested for <strong class="ink-strong" style="color: #1c1917; font-weight: 600;">{{ .Email }}</strong>. Follow the link below to choose a new password and return to your notebooks.',
    ctaLabel: 'Set a new password',
    ctaHref: '{{ .ConfirmationURL }}',
    fallbackLabel: 'Or paste this reset link into your browser',
    fallbackUrl: '{{ .ConfirmationURL }}',
    reassurance:
      'This recovery link works once and expires shortly for your security.',
    disclaimer:
      'If you didn’t request a password reset, you can safely ignore this email—your existing password remains unchanged.',
    sampleData: {
      '{{ .Email }}': 'elena.vance@university.edu',
      '{{ .NewEmail }}': '',
      '{{ .ConfirmationURL }}':
        'https://noesis.app/auth/v1/verify?token=pkce_4d2b70e9a1f6&type=recovery&redirect_to=https://noesis.app/login?mode=recovery',
      '{{ .SiteURL }}': 'https://noesis.app',
    },
  },
  {
    id: 'magic-link',
    filename: 'magic-link.html',
    supabaseName: 'Magic Link',
    triggerNote: 'Sent for passwordless sign-in or when Supabase issues a one-click sign-in confirmation.',
    subject: 'Your Noesis sign-in link',
    preheader: 'Use this single-use link to sign in to your Noesis study desk.',
    heading: 'Sign in to Noesis',
    leadHtml:
      'Use the single-use sign-in link below to open your Noesis study desk for <strong class="ink-strong" style="color: #1c1917; font-weight: 600;">{{ .Email }}</strong> without entering a password.',
    ctaLabel: 'Sign in to Noesis',
    ctaHref: '{{ .ConfirmationURL }}',
    fallbackLabel: 'Or paste this sign-in link into your browser',
    fallbackUrl: '{{ .ConfirmationURL }}',
    reassurance:
      'For your protection, this link is valid for one sign-in and expires automatically.',
    disclaimer:
      'If you didn’t request this sign-in link, you can safely ignore this message.',
    sampleData: {
      '{{ .Email }}': 'elena.vance@university.edu',
      '{{ .NewEmail }}': '',
      '{{ .ConfirmationURL }}':
        'https://noesis.app/auth/v1/verify?token=pkce_9c1e55b2a803&type=magiclink&redirect_to=https://noesis.app/dashboard',
      '{{ .SiteURL }}': 'https://noesis.app',
    },
  },
  {
    id: 'change-email',
    filename: 'change-email.html',
    supabaseName: 'Change Email Address',
    triggerNote: 'Sent when updating an account email address via Supabase Auth.',
    subject: 'Confirm your new Noesis email',
    preheader: 'Confirm updating the email address associated with your Noesis account.',
    heading: 'Confirm your new email',
    leadHtml:
      'Confirm updating the email address on your Noesis account from <strong class="ink-strong" style="color: #1c1917; font-weight: 600;">{{ .Email }}</strong> to <strong class="ink-strong" style="color: #1c1917; font-weight: 600;">{{ .NewEmail }}</strong>.',
    ctaLabel: 'Confirm email change',
    ctaHref: '{{ .ConfirmationURL }}',
    fallbackLabel: 'Or paste this confirmation link into your browser',
    fallbackUrl: '{{ .ConfirmationURL }}',
    reassurance:
      'Your existing notebooks, notes, and saved AI settings stay intact after the update.',
    disclaimer:
      'If you didn’t request this email change, ignore this message and review your account settings.',
    sampleData: {
      '{{ .Email }}': 'elena.vance@university.edu',
      '{{ .NewEmail }}': 'elena@research-lab.org',
      '{{ .ConfirmationURL }}':
        'https://noesis.app/auth/v1/verify?token=pkce_7a6c31f8e294&type=email_change&redirect_to=https://noesis.app/settings',
      '{{ .SiteURL }}': 'https://noesis.app',
    },
  },
];

/**
 * Pure table/CSS Noesis open-folio emblem (zero SVG, zero external images).
 * Mirrors `public/favicon.svg` and `NoesisMark` so Gmail & Outlook never block it.
 */
function renderFolioSeal() {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse: separate;">
  <tr>
    <td class="seal-frame" bgcolor="${TOKENS.light.card}" style="width: 38px; height: 38px; border: 1px solid ${TOKENS.light.border}; border-radius: 8px; background-color: ${TOKENS.light.card}; text-align: center; vertical-align: middle; padding: 7px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse: collapse; margin: 0 auto;">
        <tr>
          <td class="folio-leaf" style="width: 10px; height: 15px; border: 1.5px solid ${TOKENS.light.primary}; border-right-width: 1px; border-radius: 2px 0 0 2px; padding: 3px 2px 2px 2px; vertical-align: top;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr><td class="folio-line" style="height: 1px; border-bottom: 1.5px solid ${TOKENS.light.primary}; font-size: 0; line-height: 0;">&nbsp;</td></tr>
              <tr><td style="height: 3px; font-size: 0; line-height: 0;">&nbsp;</td></tr>
              <tr><td class="folio-line" style="height: 1px; border-bottom: 1.5px solid ${TOKENS.light.primary}; font-size: 0; line-height: 0;">&nbsp;</td></tr>
            </table>
          </td>
          <td class="folio-leaf" style="width: 10px; height: 15px; border: 1.5px solid ${TOKENS.light.primary}; border-left-width: 1px; border-radius: 0 2px 2px 0; padding: 3px 2px 2px 2px; vertical-align: top;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr><td class="folio-line" style="height: 1px; border-bottom: 1.5px solid ${TOKENS.light.primary}; font-size: 0; line-height: 0;">&nbsp;</td></tr>
              <tr><td style="height: 3px; font-size: 0; line-height: 0;">&nbsp;</td></tr>
              <tr><td class="folio-line" style="height: 1px; border-bottom: 1.5px solid ${TOKENS.light.primary}; font-size: 0; line-height: 0;">&nbsp;</td></tr>
              <tr><td style="height: 2px; font-size: 0; line-height: 0;">&nbsp;</td></tr>
              <tr>
                <td align="right" style="font-size: 0; line-height: 0;">
                  <span class="folio-dot" style="display: inline-block; width: 4px; height: 4px; border-radius: 9999px; background-color: ${TOKENS.light.accent}; font-size: 0; line-height: 0;">&nbsp;</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

export function renderEmailHtml(tpl) {
  const { light, dark, fonts } = TOKENS;

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${tpl.subject}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=EB+Garamond:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      height: 100% !important;
      background-color: ${light.canvas};
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }
    table, td {
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }
    a[x-apple-data-detectors],
    u + #body a,
    #MessageViewBody a {
      color: inherit !important;
      text-decoration: none !important;
    }
    .cta-link:hover {
      background-color: #662525 !important;
    }
    @media only screen and (max-width: 620px) {
      .email-shell {
        padding: 20px 12px 28px 12px !important;
      }
      .folio-card-pad {
        padding: 24px 20px 24px 20px !important;
      }
      .folio-heading {
        font-size: 26px !important;
        line-height: 1.2 !important;
      }
      .cta-cell {
        width: 100% !important;
        display: block !important;
      }
      .cta-link {
        display: block !important;
        text-align: center !important;
      }
    }
    @media (prefers-color-scheme: dark) {
      html, body, .email-bg {
        background-color: ${dark.canvas} !important;
        color: ${dark.ink} !important;
      }
      .folio-card {
        background-color: ${dark.card} !important;
        border-color: ${dark.border} !important;
      }
      .seal-frame {
        background-color: ${dark.card} !important;
        border-color: ${dark.border} !important;
      }
      .folio-leaf, .folio-line {
        border-color: ${dark.primary} !important;
      }
      .folio-dot {
        background-color: ${dark.accent} !important;
      }
      .ink-primary, .ink-strong, .folio-heading {
        color: ${dark.ink} !important;
      }
      .ink-muted {
        color: ${dark.muted} !important;
      }
      .hairline-rule {
        border-top-color: ${dark.innerRule} !important;
      }
      .slip-box {
        background-color: ${dark.slip} !important;
        border-color: ${dark.border} !important;
      }
      .cta-cell, .cta-link {
        background-color: ${dark.primary} !important;
        border-color: ${dark.primary} !important;
        color: ${dark.primaryText} !important;
      }
      .cta-link:hover {
        background-color: #d6945b !important;
      }
      .url-text {
        color: ${dark.primary} !important;
      }
    }
    [data-ogsc] .email-bg {
      background-color: ${dark.canvas} !important;
    }
    [data-ogsc] .folio-card {
      background-color: ${dark.card} !important;
      border-color: ${dark.border} !important;
    }
    [data-ogsc] .ink-primary, [data-ogsc] .ink-strong, [data-ogsc] .folio-heading {
      color: ${dark.ink} !important;
    }
    [data-ogsc] .ink-muted {
      color: ${dark.muted} !important;
    }
    [data-ogsc] .slip-box {
      background-color: ${dark.slip} !important;
      border-color: ${dark.border} !important;
    }
    [data-ogsc] .cta-cell, [data-ogsc] .cta-link {
      background-color: ${dark.primary} !important;
      color: ${dark.primaryText} !important;
    }
  </style>
</head>
<body id="body" class="email-bg" style="margin: 0; padding: 0; background-color: ${light.canvas}; color: ${light.ink}; font-family: ${fonts.sans};">
  <!-- Preheader -->
  <div style="display: none; font-size: 1px; color: ${light.canvas}; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden; mso-hide: all;">
    ${tpl.preheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-bg" bgcolor="${light.canvas}" style="background-color: ${light.canvas}; width: 100%;">
    <tr>
      <td align="center" class="email-shell" style="padding: 36px 16px 40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 560px; width: 100%; margin: 0 auto;">
          <!-- Masthead -->
          <tr>
            <td style="padding: 0 4px 18px 4px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align: middle; width: 48px;">
                    ${renderFolioSeal()}
                  </td>
                  <td style="vertical-align: middle; padding-left: 10px;">
                    <span class="ink-primary" style="font-family: ${fonts.serif}; font-size: 22px; font-weight: 700; line-height: 1.15; letter-spacing: -0.02em; color: ${light.ink}; display: inline-block; vertical-align: baseline;">
                      Noesis
                    </span>
                    <span class="ink-muted" style="font-family: ${fonts.sans}; font-size: 12px; font-weight: 400; line-height: 1.3; color: ${light.muted}; display: inline-block; padding-left: 8px; vertical-align: baseline;">
                      Knowledge, understood.
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Warm Cream Folio Sheet -->
          <tr>
            <td class="folio-card folio-card-pad" bgcolor="${light.card}" style="background-color: ${light.card}; border: 1px solid ${light.border}; border-radius: 12px; padding: 34px 36px 30px 36px; box-shadow: 0 4px 6px -1px rgba(48, 38, 29, 0.06), 0 2px 4px -1px rgba(48, 38, 29, 0.03);">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <!-- Heading -->
                <tr>
                  <td style="padding: 0 0 12px 0;">
                    <h1 class="folio-heading" style="margin: 0; font-family: ${fonts.serif}; font-size: 29px; font-weight: 600; line-height: 1.18; letter-spacing: -0.025em; color: ${light.ink};">
                      ${tpl.heading}
                    </h1>
                  </td>
                </tr>

                <!-- Lead Copy -->
                <tr>
                  <td class="ink-muted" style="padding: 0 0 24px 0; font-family: ${fonts.sans}; font-size: 15px; font-weight: 400; line-height: 1.65; color: ${light.muted};">
                    ${tpl.leadHtml}
                  </td>
                </tr>

                <!-- Primary Action Button -->
                <tr>
                  <td style="padding: 0 0 26px 0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td class="cta-cell" align="center" bgcolor="${light.primary}" style="background-color: ${light.primary}; border: 1px solid ${light.primary}; border-radius: 6px;">
                          <a href="${tpl.ctaHref}" target="_blank" rel="noopener noreferrer" class="cta-link" style="display: inline-block; padding: 11px 22px; font-family: ${fonts.sans}; font-size: 14px; font-weight: 500; line-height: 1.35; color: ${light.primaryText}; text-decoration: none; border-radius: 6px;">
                            ${tpl.ctaLabel}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <!-- Fallback Link Slip -->
                <tr>
                  <td class="slip-box" bgcolor="${light.slip}" style="background-color: ${light.slip}; border: 1px solid ${light.border}; border-radius: 8px; padding: 14px 16px;">
                    <p class="ink-muted" style="margin: 0 0 6px 0; font-family: ${fonts.sans}; font-size: 12px; font-weight: 500; line-height: 1.4; color: ${light.muted};">
                      ${tpl.fallbackLabel}
                    </p>
                    <p style="margin: 0; font-family: ${fonts.mono}; font-size: 12px; line-height: 1.5; word-break: break-all; overflow-wrap: anywhere;">
                      <a href="${tpl.fallbackUrl}" target="_blank" rel="noopener noreferrer" class="url-text" style="color: ${light.primary}; text-decoration: underline;">${tpl.fallbackUrl}</a>
                    </p>
                  </td>
                </tr>

                <!-- Divider & Reassurance -->
                <tr>
                  <td style="padding: 24px 0 0 0;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td class="hairline-rule" style="border-top: 1px solid ${light.innerRule}; padding-top: 18px;">
                          <p class="ink-muted" style="margin: 0 0 8px 0; font-family: ${fonts.sans}; font-size: 13px; line-height: 1.6; color: ${light.muted};">
                            ${tpl.reassurance}
                          </p>
                          <p class="ink-muted" style="margin: 0; font-family: ${fonts.sans}; font-size: 12px; line-height: 1.55; color: ${light.muted};">
                            ${tpl.disclaimer}
                          </p>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Archival Footer -->
          <tr>
            <td style="padding: 18px 4px 0 4px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td class="ink-muted" style="font-family: ${fonts.sans}; font-size: 12px; line-height: 1.5; color: ${light.muted};">
                    Noesis · Private notebooks &amp; grounded synthesis
                  </td>
                  <td align="right" class="ink-muted" style="font-family: ${fonts.mono}; font-size: 11px; line-height: 1.5; color: ${light.muted}; white-space: nowrap; padding-left: 12px;">
                    <a href="{{ .SiteURL }}" target="_blank" rel="noopener noreferrer" class="ink-muted" style="color: ${light.muted}; text-decoration: underline; white-space: nowrap;">Open Noesis</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

function renderPreviewPage(renderedItems) {
  const safePayload = JSON.stringify(renderedItems).replace(/<\/script/gi, '<\\/script');
  const { light, dark, fonts } = TOKENS;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Noesis — Supabase Email Templates</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=EB+Garamond:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg: ${light.canvas};
      --card: ${light.card};
      --muted-surface: #eeebe7;
      --slip: ${light.slip};
      --ink: ${light.ink};
      --muted: ${light.muted};
      --border: ${light.border};
      --primary: ${light.primary};
      --primary-fg: ${light.primaryText};
      --accent: ${light.accent};
      --font-serif: ${fonts.serif};
      --font-sans: ${fonts.sans};
      --font-mono: ${fonts.mono};
    }
    * { box-sizing: border-box; }
    ::selection {
      background: rgba(122, 46, 46, 0.16);
      color: var(--ink);
    }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100dvh;
      background-color: var(--bg);
      color: var(--ink);
      font-family: var(--font-sans);
      -webkit-font-smoothing: antialiased;
    }
    .header {
      position: sticky;
      top: 0;
      z-index: 20;
      border-bottom: 1px solid var(--border);
      background: rgba(252, 251, 248, 0.94);
      backdrop-filter: blur(8px);
    }
    .header-inner {
      max-width: 1180px;
      margin: 0 auto;
      padding: 12px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand-seal {
      width: 36px;
      height: 36px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--card);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--primary);
      flex-shrink: 0;
    }
    .brand-title {
      font-family: var(--font-serif);
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.1;
    }
    .brand-sub {
      font-size: 12px;
      color: var(--muted);
      margin-left: 8px;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .segmented {
      display: inline-flex;
      padding: 3px;
      border-radius: 8px;
      background: var(--muted-surface);
      border: 1px solid var(--border);
      gap: 2px;
    }
    .seg-btn {
      appearance: none;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      font-family: var(--font-sans);
      font-size: 12px;
      font-weight: 500;
      padding: 6px 12px;
      border-radius: 6px;
      cursor: pointer;
      transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease;
    }
    .seg-btn:hover { color: var(--ink); }
    .seg-btn[aria-pressed="true"],
    .seg-btn[aria-selected="true"] {
      background: var(--card);
      color: var(--ink);
      border-color: var(--border);
      box-shadow: 0 1px 2px rgba(48, 38, 29, 0.06);
    }
    .seg-btn:focus-visible,
    .btn:focus-visible {
      outline: 2px solid var(--primary);
      outline-offset: 2px;
    }
    .btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-family: var(--font-sans);
      font-size: 13px;
      font-weight: 500;
      padding: 8px 14px;
      min-height: 36px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--ink);
      cursor: pointer;
      transition: background-color 160ms ease, border-color 160ms ease;
    }
    .btn:hover { background: var(--slip); }
    .btn-primary {
      background: var(--primary);
      border-color: var(--primary);
      color: var(--primary-fg);
    }
    .btn-primary:hover { background: #662525; border-color: #662525; }

    .main {
      max-width: 1180px;
      margin: 0 auto;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .page-head {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .page-title {
      margin: 0;
      font-family: var(--font-serif);
      font-size: 30px;
      font-weight: 600;
      letter-spacing: -0.025em;
      line-height: 1.15;
    }
    .page-desc {
      margin: 6px 0 0 0;
      font-size: 14px;
      line-height: 1.6;
      color: var(--muted);
      max-width: 65ch;
    }
    .template-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 4px;
      border-radius: 10px;
      background: var(--muted-surface);
      border: 1px solid var(--border);
      width: fit-content;
    }
    .meta-bar {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      box-shadow: 0 1px 2px rgba(48, 38, 29, 0.04);
    }
    .meta-info {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .meta-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 13px;
    }
    .meta-label {
      color: var(--muted);
      font-weight: 500;
    }
    .meta-code {
      font-family: var(--font-mono);
      font-size: 12px;
      background: var(--slip);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 2px 8px;
      color: var(--ink);
    }
    .meta-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .stage {
      background: var(--muted-surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 24px;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      min-height: 640px;
    }
    .device-frame {
      width: 100%;
      max-width: 660px;
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid var(--border);
      background: var(--card);
      box-shadow: 0 6px 14px rgba(48, 38, 29, 0.08);
      transition: max-width 220ms cubic-bezier(0.16, 1, 0.3, 1);
    }
    .device-frame.mobile {
      max-width: 375px;
    }
    .inbox-chrome {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      background: var(--card);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .inbox-subject {
      font-size: 14px;
      font-weight: 600;
      color: var(--ink);
    }
    .inbox-sender {
      font-size: 12px;
      color: var(--muted);
    }
    .preview-iframe {
      width: 100%;
      height: 640px;
      border: 0;
      display: block;
      background: ${light.canvas};
    }
    .source-panel {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .source-panel[hidden] { display: none; }
    .source-head {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: var(--muted);
      background: var(--slip);
    }
    .source-pre {
      margin: 0;
      padding: 16px;
      max-height: 360px;
      overflow: auto;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.55;
      color: var(--ink);
      white-space: pre-wrap;
      word-break: break-word;
    }
    @media (max-width: 640px) {
      .header-inner { padding: 12px 16px; }
      .main { padding: 16px; }
      .stage { padding: 12px; }
      .brand-sub { display: none; }
    }
  </style>
</head>
<body>
  <header class="header">
    <div class="header-inner">
      <div class="brand">
        <div class="brand-seal" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M12 5.2C10.1 4.2 7.5 4.2 5 5V18.2C7.5 17.4 10.1 17.4 12 18.6C13.9 17.4 16.5 17.4 19 18.2V5C16.5 4.2 13.9 4.2 12 5.2Z" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/>
            <path d="M12 5.2V18.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            <path d="M7.2 8.6H9.8M7.2 11.4H9.4M14.2 8.6H16.8M14.6 11.4H16.8" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" opacity="0.72"/>
            <circle cx="15.8" cy="14.2" r="1.1" fill="${light.accent}"/>
          </svg>
        </div>
        <div>
          <span class="brand-title">Noesis</span>
          <span class="brand-sub">Supabase Auth Email Studio</span>
        </div>
      </div>

      <div class="controls">
        <div class="segmented" role="group" aria-label="Viewport width">
          <button type="button" class="seg-btn" data-viewport="desktop" aria-pressed="true">Desktop</button>
          <button type="button" class="seg-btn" data-viewport="mobile" aria-pressed="false">Mobile · 375px</button>
        </div>
        <div class="segmented" role="group" aria-label="Email color scheme">
          <button type="button" class="seg-btn" data-theme="light" aria-pressed="true">Light Paper</button>
          <button type="button" class="seg-btn" data-theme="dark" aria-pressed="false">Dark Charcoal</button>
        </div>
      </div>
    </div>
  </header>

  <main class="main">
    <div class="page-head">
      <div>
        <h1 class="page-title">Auth email templates</h1>
        <p class="page-desc">
          Aligned with Noesis’s Oxblood Folio palette and typography, built with table-safe HTML and zero external images so Gmail, Apple Mail, and Outlook render cleanly. Copy any template below into Supabase Dashboard &rarr; Authentication &rarr; Emails.
        </p>
      </div>
    </div>

    <div class="template-tabs" role="tablist" aria-label="Supabase email template">
      ${renderedItems
        .map(
          (item, index) => `
      <button
        type="button"
        role="tab"
        id="tab-${item.id}"
        class="seg-btn"
        aria-selected="${index === 0 ? 'true' : 'false'}"
        tabindex="${index === 0 ? '0' : '-1'}"
        data-template="${item.id}"
      >${item.supabaseName}</button>`,
        )
        .join('')}
    </div>

    <section class="meta-bar" aria-live="polite">
      <div class="meta-info">
        <div class="meta-row">
          <span class="meta-label">Supabase template:</span>
          <strong id="meta-name"></strong>
          <span class="meta-label">Subject:</span>
          <code id="meta-subject" class="meta-code"></code>
        </div>
        <div class="meta-row">
          <span id="meta-trigger" class="meta-label"></span>
        </div>
      </div>
      <div class="meta-actions">
        <button type="button" id="btn-copy-subject" class="btn">Copy Subject</button>
        <button type="button" id="btn-toggle-source" class="btn" aria-expanded="false">View Source HTML</button>
        <button type="button" id="btn-copy-html" class="btn btn-primary">Copy Supabase HTML</button>
      </div>
    </section>

    <section class="source-panel" id="source-panel" hidden>
      <div class="source-head">
        <span id="source-filename"></span>
        <span>Contains Supabase Go template placeholders ({{ .ConfirmationURL }}, {{ .Email }}, {{ .SiteURL }})</span>
      </div>
      <pre id="source-code" class="source-pre"></pre>
    </section>

    <section class="stage" aria-label="Rendered email preview">
      <div id="device-frame" class="device-frame">
        <div class="inbox-chrome">
          <div id="inbox-subject" class="inbox-subject"></div>
          <div class="inbox-sender">Noesis &lt;noreply@mail.app.supabase.io&gt; &rarr; to elena.vance@university.edu</div>
        </div>
        <iframe id="preview-iframe" class="preview-iframe" title="Email template preview"></iframe>
      </div>
    </section>
  </main>

  <script>
    const TEMPLATES = ${safePayload};
    const LIGHT_TOKENS = ${JSON.stringify(light)};
    const DARK_TOKENS = ${JSON.stringify(dark)};
    let activeId = TEMPLATES[0].id;
    let activeViewport = 'desktop';
    let activeTheme = 'light';
    let sourceOpen = false;

    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    const viewportBtns = Array.from(document.querySelectorAll('[data-viewport]'));
    const themeBtns = Array.from(document.querySelectorAll('[data-theme]'));
    const deviceFrame = document.getElementById('device-frame');
    const iframe = document.getElementById('preview-iframe');
    const metaName = document.getElementById('meta-name');
    const metaSubject = document.getElementById('meta-subject');
    const metaTrigger = document.getElementById('meta-trigger');
    const inboxSubject = document.getElementById('inbox-subject');
    const sourcePanel = document.getElementById('source-panel');
    const sourceFilename = document.getElementById('source-filename');
    const sourceCode = document.getElementById('source-code');
    const btnCopyHtml = document.getElementById('btn-copy-html');
    const btnCopySubject = document.getElementById('btn-copy-subject');
    const btnToggleSource = document.getElementById('btn-toggle-source');

    function buildThemeOverride(palette) {
      return \`<style>
        html, body, .email-bg { background-color: \${palette.canvas} !important; color: \${palette.ink} !important; }
        .folio-card { background-color: \${palette.card} !important; border-color: \${palette.border} !important; }
        .seal-frame { background-color: \${palette.card} !important; border-color: \${palette.border} !important; }
        .folio-leaf, .folio-line { border-color: \${palette.primary} !important; }
        .folio-dot { background-color: \${palette.accent} !important; }
        .ink-primary, .ink-strong, .folio-heading { color: \${palette.ink} !important; }
        .ink-muted { color: \${palette.muted} !important; }
        .hairline-rule { border-top-color: \${palette.innerRule} !important; }
        .slip-box { background-color: \${palette.slip} !important; border-color: \${palette.border} !important; }
        .cta-cell, .cta-link { background-color: \${palette.primary} !important; border-color: \${palette.primary} !important; color: \${palette.primaryText} !important; }
        .url-text { color: \${palette.primary} !important; }
      </style>\`;
    }

    function hydrateSampleHtml(item) {
      let out = item.html;
      for (const [token, val] of Object.entries(item.sampleData)) {
        out = out.split(token).join(val);
      }
      const palette = activeTheme === 'dark' ? DARK_TOKENS : LIGHT_TOKENS;
      out = out.replace('content="light dark"', \`content="\${activeTheme}"\`);
      out = out.replace('</head>', buildThemeOverride(palette) + '</head>');
      return out;
    }

    function syncIframeHeight() {
      try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (!doc || !doc.body) return;
        iframe.style.height = '1px';
        const nextHeight = Math.max(520, doc.documentElement.scrollHeight);
        iframe.style.height = nextHeight + 'px';
      } catch {
        iframe.style.height = '680px';
      }
    }

    iframe.addEventListener('load', syncIframeHeight);
    window.addEventListener('resize', syncIframeHeight);

    function render() {
      const item = TEMPLATES.find((t) => t.id === activeId) || TEMPLATES[0];
      tabs.forEach((btn) => {
        const selected = btn.dataset.template === item.id;
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
        btn.setAttribute('tabindex', selected ? '0' : '-1');
      });
      viewportBtns.forEach((btn) => {
        btn.setAttribute('aria-pressed', btn.dataset.viewport === activeViewport ? 'true' : 'false');
      });
      themeBtns.forEach((btn) => {
        btn.setAttribute('aria-pressed', btn.dataset.theme === activeTheme ? 'true' : 'false');
      });

      deviceFrame.classList.toggle('mobile', activeViewport === 'mobile');
      metaName.textContent = item.supabaseName;
      metaSubject.textContent = item.subject;
      metaTrigger.textContent = item.triggerNote;
      inboxSubject.textContent = item.subject;
      sourceFilename.textContent = 'email-templates/' + item.filename;
      sourceCode.textContent = item.html;
      iframe.srcdoc = hydrateSampleHtml(item);
    }

    tabs.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        activeId = btn.dataset.template;
        render();
      });
      btn.addEventListener('keydown', (e) => {
        let next = -1;
        if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = tabs.length - 1;
        if (next >= 0) {
          e.preventDefault();
          activeId = tabs[next].dataset.template;
          render();
          tabs[next].focus();
        }
      });
    });

    viewportBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeViewport = btn.dataset.viewport;
        render();
        setTimeout(syncIframeHeight, 240);
      });
    });

    themeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTheme = btn.dataset.theme;
        render();
      });
    });

    btnToggleSource.addEventListener('click', () => {
      sourceOpen = !sourceOpen;
      sourcePanel.hidden = !sourceOpen;
      btnToggleSource.setAttribute('aria-expanded', sourceOpen ? 'true' : 'false');
      btnToggleSource.textContent = sourceOpen ? 'Hide Source HTML' : 'View Source HTML';
    });

    async function copyText(text, btn, idleLabel) {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = idleLabel; }, 1600);
      } catch {
        btn.textContent = 'Select & copy source';
        if (!sourceOpen) {
          sourceOpen = true;
          sourcePanel.hidden = false;
        }
        setTimeout(() => { btn.textContent = idleLabel; }, 2000);
      }
    }

    btnCopyHtml.addEventListener('click', () => {
      const item = TEMPLATES.find((t) => t.id === activeId) || TEMPLATES[0];
      copyText(item.html, btnCopyHtml, 'Copy Supabase HTML');
    });

    btnCopySubject.addEventListener('click', () => {
      const item = TEMPLATES.find((t) => t.id === activeId) || TEMPLATES[0];
      copyText(item.subject, btnCopySubject, 'Copy Subject');
    });

    render();
  </script>
</body>
</html>
`;
}

const renderedItems = TEMPLATES.map((tpl) => {
  const html = renderEmailHtml(tpl);
  writeFileSync(join(__dirname, tpl.filename), html, 'utf8');
  console.log(`Generated ${tpl.filename} (${html.length} bytes)`);
  return {
    id: tpl.id,
    filename: tpl.filename,
    supabaseName: tpl.supabaseName,
    triggerNote: tpl.triggerNote,
    subject: tpl.subject,
    sampleData: tpl.sampleData,
    html,
  };
});

const previewHtml = renderPreviewPage(renderedItems);
writeFileSync(join(__dirname, 'preview.html'), previewHtml, 'utf8');
console.log(`Generated preview.html (${previewHtml.length} bytes)`);
