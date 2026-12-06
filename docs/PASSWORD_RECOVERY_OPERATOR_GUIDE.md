# DRS 2026 — Production Password Recovery Operator Guide

**Cloudflare Pages project:** rowshan-ara-drs  
**Production website:** https://rowshan-ara-drs.pages.dev/  
**Supabase Production project:** olpzkoqskwjpnhurtcnw  
**Feature branch:** fix/production-password-recovery

## Current release state

The recovery screen and Supabase Auth callback handling are implemented on this isolated branch. GitHub Actions run [47684959577](https://github.com/slprotoay38-netizen/rowshan-ara-drs/actions/runs/47684959577) passed all **15 tests** and both JavaScript syntax checks. The feature is not merged or deployed. The existing Production recovery email has not been clicked or consumed by this work.

## Supabase URL configuration — required before release

In the Supabase Dashboard, select the **School Management System** Production project (project ref olpzkoqskwjpnhurtcnw), then:

1. Open **Authentication**.
2. Open **URL Configuration**.
3. Set **Site URL** to:
   https://rowshan-ara-drs.pages.dev
4. Under **Redirect URLs**, add this exact URL:
   https://rowshan-ara-drs.pages.dev/index.html
5. Keep any existing local-development URL only if it is still needed; do not delete unrelated allow-list entries without reviewing them.
6. Click **Save changes**.

Do not perform these settings changes in the DRS 2026 Staging project. Do not put localhost:3000 as the Production Site URL.

The app explicitly requests the callback window.location.origin + '/index.html'; Supabase requires the resulting URL to be in the Redirect URLs allow list. The application uses the JavaScript client-only **implicit** flow and relies on Supabase JS to detect the recovery session from the URL fragment and emit PASSWORD_RECOVERY. It then calls supabase.auth.updateUser({ password }). See the official [resetPasswordForEmail reference](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail), [password-based Auth guide](https://supabase.com/docs/guides/auth/passwords), and [recent recovery-link troubleshooting note](https://supabase.com/kb/troubleshooting/password-reset-link-logs-user-in-without-prompting-for-a-new-password-e51b22).

## Operator steps after merge and deployment

Do not use a recovery email until the pull request has been reviewed, merged into the Cloudflare Pages production branch, and the live website contains the new recovery control.

1. Open https://rowshan-ara-drs.pages.dev/.
2. On the login panel, click **পাসওয়ার্ড ভুলে গেছেন?**
3. Enter the Production Super Admin's registered email address.
4. Click **Recovery Email পাঠান** and check Inbox and Spam. The response is intentionally generic and does not reveal whether an email is registered.
5. Open the newest email from Supabase Auth and click its password-reset link. Do not copy or share the link.
6. The browser should return to the Pages website and display **নতুন পাসওয়ার্ড নির্ধারণ করুন**.
7. Enter a unique password with at least 8 characters, including at least one English letter and one number. Enter it again to confirm.
8. Click **নতুন পাসওয়ার্ড সংরক্ষণ করুন** once.
9. When the success message appears, click **Recovery Session বন্ধ করে লগইনে ফিরুন**.
10. Sign in using the Production Super Admin email and the new password.

Password recovery changes only the Auth password. It does not enroll TOTP, change the user's role, grant AAL2, or bypass MFA. Super Admin privileged actions must still require a separately verified TOTP AAL2 session and the server-authoritative role contract.

## If the screen does not appear

- If the link is expired or invalid, return to the login page and request a new email. Use the newest link only.
- If the browser opens localhost:3000, stop. Production Site URL/Redirect URLs or deployment configuration is wrong.
- If the normal login page appears after clicking a link, stop and confirm the new version has actually deployed to Cloudflare Pages. Do not guess credentials.
- If Supabase returns a redirect-not-allowed error, verify the exact Redirect URL above in the **Production** project.
- If Supabase rejects the new password as weak, choose a stronger unique password and try once more.

Never share a password, recovery email URL, access token, refresh token, OTP, QR code, or recovery code in chat.

## Validation and scope

- GitHub Actions [run 47684685960](https://github.com/slprotoay38-netizen/rowshan-ara-drs/actions/runs/47684685960): 12 passed, 0 failed.
- Tests cover reset email target, PASSWORD_RECOVERY callback, URL token scrubbing, password mismatch and weak-password rejection, Auth update, local-only sign-out, reload restoration, expired link handling, and preventing the recovery event from bootstrapping the normal app.
- The recovery-only marker is stored in same-origin localStorage so all open tabs can see it. The login page and separate dashboard page both block ordinary dashboard bootstrap while the marker exists.
- No Production password, Auth setting, TOTP factor, SQL, database data, or Cloudflare deployment was changed by this implementation.
- Do not merge/deploy until the Production URL configuration is reviewed and saved.
