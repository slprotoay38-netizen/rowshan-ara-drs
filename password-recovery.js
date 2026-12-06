(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DRS_PASSWORD_RECOVERY = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MARKER_KEY = 'drs.passwordRecovery.state';

  function createPasswordRecoveryController(options) {
    const client = options && options.supabaseClient;
    const doc = (options && options.documentRef) || (typeof document !== 'undefined' ? document : null);
    const win = (options && options.windowRef) || (typeof window !== 'undefined' ? window : null);
    const storage = (options && options.storageRef) ||
      (win && win.localStorage ? win.localStorage : null);

    if (!client || !client.auth || !doc || !win) {
      throw new Error('Password recovery requires Supabase Auth, document, and window.');
    }

    const state = { active: false, sending: false, updating: false, completed: false };
    const recoveryRedirectAtLoad = (() => {
      try {
        const url = new URL(win.location.href);
        const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
        return (url.searchParams.get('type') || hash.get('type')) === 'recovery';
      } catch (_) {
        return false;
      }
    })();
    const el = (id) => doc.getElementById(id);

    function setStatus(id, message, kind) {
      const node = el(id);
      if (!node) return;
      node.textContent = message || '';
      node.className = 'status' + (kind ? ' ' + kind : '');
    }

    function hide(id, hidden) {
      const node = el(id);
      if (node) node.classList.toggle('hidden', Boolean(hidden));
    }

    function ensurePublicShell() {
      // Recovery UI must be visible even if a SIGNED_IN callback briefly
      // bootstrapped the dashboard before the recovery callback was handled.
      const publicShell = el('public-shell');
      const appShell = el('app-shell');
      if (publicShell) publicShell.classList.remove('hidden');
      if (appShell) appShell.classList.add('hidden');
    }

    function showLogin(message, kind) {
      ensurePublicShell();
      state.active = false;
      state.completed = false;
      hide('login-form', false);
      hide('password-recovery-request-form', true);
      hide('password-recovery-reset-form', true);
      hide('password-recovery-complete', true);
      if (message) setStatus('login-status', message, kind || 'success');
      const pass = el('user-password');
      if (pass) pass.value = '';
      const submit = el('login-btn');
      if (submit) submit.disabled = false;
    }

    function showRequest(message, kind) {
      ensurePublicShell();
      hide('login-form', true);
      hide('password-recovery-request-form', false);
      hide('password-recovery-reset-form', true);
      hide('password-recovery-complete', true);
      if (message) setStatus('password-recovery-request-status', message, kind || '');
      const loginEmail = el('user-email');
      const recoveryEmail = el('password-recovery-email');
      if (loginEmail && recoveryEmail && loginEmail.value.trim()) {
        recoveryEmail.value = loginEmail.value.trim();
      }
      recoveryEmail?.focus?.();
    }

    function showReset() {
      ensurePublicShell();
      state.active = true;
      state.completed = false;
      hide('login-form', true);
      hide('password-recovery-request-form', true);
      hide('password-recovery-reset-form', false);
      hide('password-recovery-complete', true);
      setStatus('password-recovery-reset-status', '', '');
      el('password-recovery-new')?.focus?.();
    }

    function showComplete(message) {
      ensurePublicShell();
      state.active = true;
      state.completed = true;
      hide('login-form', true);
      hide('password-recovery-request-form', true);
      hide('password-recovery-reset-form', true);
      hide('password-recovery-complete', false);
      setStatus('password-recovery-complete-status', message || 'পাসওয়ার্ড পরিবর্তিত হয়েছে।', 'success');
    }

    function clearMarker() {
      try { storage?.removeItem(MARKER_KEY); } catch (_) {}
    }

    function setMarker(value) {
      try { storage?.setItem(MARKER_KEY, value); } catch (_) {}
    }

    function scrubRecoveryUrl() {
      try {
        const url = new URL(win.location.href);
        [
          'access_token', 'refresh_token', 'expires_in', 'expires_at',
          'token_type', 'type', 'code', 'error', 'error_code',
          'error_description', 'state'
        ].forEach((key) => url.searchParams.delete(key));
        url.hash = '';
        win.history.replaceState(win.history.state || null, doc.title || '', url.pathname + url.search);
      } catch (_) {
        try { win.history.replaceState(null, doc.title || '', win.location.pathname); } catch (_) {}
      }
    }

    function hasRecoveryErrorInUrl() {
      try {
        const url = new URL(win.location.href);
        const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
        const query = url.searchParams;
        const type = query.get('type') || hash.get('type');
        const error = query.get('error') || query.get('error_code') ||
          hash.get('error') || hash.get('error_code');
        return type === 'recovery' && Boolean(error);
      } catch (_) {
        return false;
      }
    }

    async function requestRecovery(event) {
      event?.preventDefault?.();
      if (state.sending) return { success: false, code: 'REQUEST_IN_PROGRESS' };

      const emailInput = el('password-recovery-email');
      const email = String(emailInput?.value || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setStatus('password-recovery-request-status', 'সঠিক ইমেইল ঠিকানা লিখুন।', 'error');
        emailInput?.focus?.();
        return { success: false, code: 'INVALID_EMAIL' };
      }

      const button = el('password-recovery-send');
      state.sending = true;
      if (button) button.disabled = true;
      setStatus('password-recovery-request-status', 'Recovery Email পাঠানো হচ্ছে…', '');

      try {
        const redirectTo = new URL('/index.html', win.location.origin).toString();
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;

        // Keep the response generic to avoid account enumeration.
        setStatus(
          'password-recovery-request-status',
          'যদি এই ইমেইলটি DRS 2026-এ নিবন্ধিত থাকে, Recovery নির্দেশনা পাঠানো হয়েছে। Inbox ও Spam folder দেখুন।',
          'success'
        );
        return { success: true };
      } catch (error) {
        const code = String(error?.code || '').toLowerCase();
        const message = code.includes('rate') || error?.status === 429
          ? 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।'
          : 'Recovery Email পাঠানো যায়নি। ইন্টারনেট সংযোগ ও Supabase Email সেটিং যাচাই করুন।';
        setStatus('password-recovery-request-status', message, 'error');
        return { success: false, code: error?.code || 'RECOVERY_REQUEST_FAILED' };
      } finally {
        state.sending = false;
        if (button) button.disabled = false;
      }
    }

    async function finishLocalSignOut() {
      const button = el('password-recovery-finish');
      if (button) button.disabled = true;
      try {
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error) throw error;
        clearMarker();
        state.active = false;
        state.completed = false;
        showLogin('পাসওয়ার্ড সফলভাবে পরিবর্তিত হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে সাইন-ইন করুন।', 'success');
        return { success: true };
      } catch (_) {
        if (button) button.disabled = false;
        setStatus(
          'password-recovery-complete-status',
          'পাসওয়ার্ড পরিবর্তিত হয়েছে, কিন্তু এই browser session বন্ধ করা যায়নি। এই tab বন্ধ করে নতুন tab-এ DRS 2026 খুলুন।',
          'warning'
        );
        return { success: false, code: 'LOCAL_SIGNOUT_FAILED' };
      }
    }

    async function submitNewPassword(event) {
      event?.preventDefault?.();
      if (state.updating) return { success: false, code: 'UPDATE_IN_PROGRESS' };
      if (!state.active || state.completed) {
        setStatus('password-recovery-reset-status', 'বৈধ Recovery Session পাওয়া যায়নি। নতুন Recovery Email নিন।', 'error');
        return { success: false, code: 'RECOVERY_SESSION_REQUIRED' };
      }

      const passwordInput = el('password-recovery-new');
      const confirmInput = el('password-recovery-confirm');
      const password = String(passwordInput?.value || '');
      const confirm = String(confirmInput?.value || '');
      setStatus('password-recovery-reset-status', '', '');

      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        setStatus('password-recovery-reset-status', 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে এবং অন্তত একটি ইংরেজি বর্ণ ও একটি সংখ্যা থাকতে হবে।', 'error');
        passwordInput?.focus?.();
        return { success: false, code: 'PASSWORD_POLICY_FAILED' };
      }
      if (password !== confirm) {
        setStatus('password-recovery-reset-status', 'দুইবার লেখা পাসওয়ার্ড মিলছে না।', 'error');
        confirmInput?.focus?.();
        return { success: false, code: 'PASSWORD_CONFIRMATION_MISMATCH' };
      }

      state.updating = true;
      const button = el('password-recovery-save');
      if (button) button.disabled = true;
      setStatus('password-recovery-reset-status', 'নতুন পাসওয়ার্ড সংরক্ষণ হচ্ছে…', '');

      try {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;

        if (passwordInput) passwordInput.value = '';
        if (confirmInput) confirmInput.value = '';
        setMarker('completed');
        showComplete('আপনার পাসওয়ার্ড Supabase Auth-এ সফলভাবে পরিবর্তিত হয়েছে। নিরাপত্তার জন্য এই Recovery Session বন্ধ করতে নিচের বোতাম চাপুন।');
        const signOut = await finishLocalSignOut();
        return { success: true, signedOut: signOut.success };
      } catch (error) {
        const code = String(error?.code || '').toLowerCase();
        const message = code.includes('weak_password') || code.includes('password_too_short')
          ? 'Supabase পাসওয়ার্ডটি গ্রহণ করেনি। আরও শক্তিশালী পাসওয়ার্ড দিন।'
          : code.includes('otp_expired') || code.includes('invalid_token') || code.includes('session_not_found')
            ? 'Recovery Link-এর মেয়াদ শেষ হয়েছে। নতুন Recovery Email নিন।'
            : 'পাসওয়ার্ড পরিবর্তন হয়নি। Recovery Link বৈধ আছে কি না যাচাই করে আবার চেষ্টা করুন।';
        setStatus('password-recovery-reset-status', message, 'error');
        return { success: false, code: error?.code || 'PASSWORD_UPDATE_FAILED' };
      } finally {
        state.updating = false;
        if (button && !state.completed) button.disabled = false;
      }
    }

    function handleAuthStateChange(event, session) {
      // Depending on the Auth SDK callback order, a recovery redirect can
      // first surface as SIGNED_IN/INITIAL_SESSION. Never let that session
      // bootstrap the ordinary dashboard; the URL was classified at page load.
      if (recoveryRedirectAtLoad && session?.access_token) {
        setMarker('active');
        scrubRecoveryUrl();
        showReset();
        return true;
      }

      if (event === 'PASSWORD_RECOVERY' && session?.access_token) {
        setMarker('active');
        scrubRecoveryUrl();
        showReset();
        return true;
      }

      let marker = null;
      try { marker = storage?.getItem(MARKER_KEY); } catch (_) {}

      if (event === 'SIGNED_OUT' && (state.active || marker)) {
        clearMarker();
        state.active = false;
        state.completed = false;
        showLogin();
        return true;
      }

      // The marker is shared across same-origin tabs; never bootstrap the
      // ordinary dashboard while any tab is completing password recovery.
      if (marker) {
        state.active = true;
        if (marker === 'completed') {
          showComplete('পাসওয়ার্ড পরিবর্তনের কাজ সম্পন্ন হয়েছে। নিরাপত্তার জন্য Recovery Session বন্ধ করুন।');
        } else {
          showReset();
        }
        return true;
      }

      return state.active;
    }

    async function initialize() {
      if (hasRecoveryErrorInUrl()) {
        scrubRecoveryUrl();
        clearMarker();
        showRequest('Recovery Link মেয়াদোত্তীর্ণ বা গ্রহণযোগ্য নয়। নতুন Recovery Email নিন।', 'warning');
        return true;
      }

      let marker = null;
      try { marker = storage?.getItem(MARKER_KEY); } catch (_) {}
      if (!marker && !recoveryRedirectAtLoad) return false;

      try {
        // getSession waits for the SDK to finish automatic recovery URL detection.
        const { data, error } = await client.auth.getSession();
        if (error || !data?.session) {
          clearMarker();
          if (recoveryRedirectAtLoad) {
            scrubRecoveryUrl();
            showRequest('Recovery Session তৈরি হয়নি। নতুন Recovery Email নিন।', 'warning');
            return true;
          }
          return false;
        }
        state.active = true;
        setMarker(marker === 'completed' ? 'completed' : 'active');
        scrubRecoveryUrl();
        if (marker === 'completed') {
          showComplete('পাসওয়ার্ড পরিবর্তনের কাজ সম্পন্ন হয়েছে। নিরাপত্তার জন্য Recovery Session বন্ধ করুন।');
        } else {
          showReset();
        }
        return true;
      } catch (_) {
        clearMarker();
        if (recoveryRedirectAtLoad) {
          showRequest('Recovery Link যাচাই করা যায়নি। নতুন Recovery Email নিন।', 'warning');
          return true;
        }
        return false;
      }
    }

    function bind() {
      el('forgot-password-btn')?.addEventListener('click', () => showRequest());
      el('password-recovery-cancel')?.addEventListener('click', () => showLogin());
      el('password-recovery-back')?.addEventListener('click', () => showLogin());
      el('password-recovery-request-form')?.addEventListener('submit', requestRecovery);
      el('password-recovery-reset-form')?.addEventListener('submit', submitNewPassword);
      el('password-recovery-finish')?.addEventListener('click', finishLocalSignOut);
    }

    return {
      bind,
      initialize,
      handleAuthStateChange,
      requestRecovery,
      submitNewPassword,
      finishLocalSignOut,
      isActive: () => state.active,
      isCompleted: () => state.completed,
      showRequest
    };
  }

  return { createPasswordRecoveryController, MARKER_KEY };
});
