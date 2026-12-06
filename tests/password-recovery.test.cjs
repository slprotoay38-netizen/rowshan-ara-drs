// DRS 2026 Cloudflare Pages — password recovery controller tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPasswordRecoveryController, MARKER_KEY } = require('../password-recovery.js');

class FakeElement {
  constructor(id) {
    this.id = id;
    this.value = '';
    this.disabled = false;
    this.textContent = '';
    this.className = '';
    this.listeners = {};
    this.classes = new Set();
    this.classList = {
      add: (name) => this.classes.add(name),
      remove: (name) => this.classes.delete(name),
      contains: (name) => this.classes.has(name),
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !this.classes.has(name) : Boolean(force);
        if (shouldAdd) this.classes.add(name);
        else this.classes.delete(name);
        return shouldAdd;
      }
    };
  }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  focus() { this.focused = true; }
}

function setup(options = {}) {
  const ids = [
    'public-shell', 'app-shell',
    'login-form', 'login-status', 'login-btn', 'user-email', 'user-password',
    'forgot-password-btn', 'password-recovery-request-form',
    'password-recovery-email', 'password-recovery-send',
    'password-recovery-request-status', 'password-recovery-cancel',
    'password-recovery-reset-form', 'password-recovery-new',
    'password-recovery-confirm', 'password-recovery-save',
    'password-recovery-reset-status', 'password-recovery-complete',
    'password-recovery-finish', 'password-recovery-complete-status'
  ];
  const elements = new Map(ids.map(id => [id, new FakeElement(id)]));
  const documentRef = {
    title: 'DRS 2026',
    getElementById(id) { return elements.get(id) || null; }
  };

  let current = new URL(options.url || 'https://rowshan-ara-drs.pages.dev/index.html');
  let replaced = null;
  const values = new Map(Object.entries(options.storage || {}));
  const sessionStorageRef = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
  const windowRef = {
    get location() {
      return {
        get href() { return current.href; },
        get origin() { return current.origin; },
        get pathname() { return current.pathname; },
        get search() { return current.search; },
        get hash() { return current.hash; }
      };
    },
    history: {
      state: null,
      replaceState(_state, _title, url) {
        current = new URL(url, current.origin);
        replaced = current.href;
      }
    },
    localStorage: sessionStorageRef,
    sessionStorage: sessionStorageRef
  };

  const calls = [];
  const auth = {
    async resetPasswordForEmail(email, opts) {
      calls.push({ method: 'resetPasswordForEmail', email, opts });
      return options.requestError ? { error: options.requestError } : { error: null };
    },
    async updateUser(payload) {
      calls.push({ method: 'updateUser', payload });
      return options.updateError ? { error: options.updateError } : { data: { user: { id: 'recovery-user' } }, error: null };
    },
    async signOut(opts) {
      calls.push({ method: 'signOut', opts });
      return options.signOutError ? { error: options.signOutError } : { error: null };
    },
    async getSession() {
      calls.push({ method: 'getSession' });
      return options.session
        ? { data: { session: options.session }, error: null }
        : { data: { session: null }, error: null };
    }
  };

  const controller = createPasswordRecoveryController({
    supabaseClient: { auth },
    documentRef,
    windowRef,
    storageRef: sessionStorageRef
  });

  return {
    controller, calls, elements, values,
    get currentUrl() { return current.href; },
    get replacedUrl() { return replaced; },
    storageRef: sessionStorageRef
  };
}

test('Recovery 1: request sends the exact production callback and returns a non-enumerating message', async () => {
  const h = setup();
  h.elements.get('password-recovery-email').value = 'sl.protoay88@gmail.com';
  const result = await h.controller.requestRecovery({ preventDefault() {} });

  assert.equal(result.success, true);
  assert.equal(h.calls[0].method, 'resetPasswordForEmail');
  assert.equal(h.calls[0].email, 'sl.protoay88@gmail.com');
  assert.equal(h.calls[0].opts.redirectTo, 'https://rowshan-ara-drs.pages.dev/index.html');
  assert.match(h.elements.get('password-recovery-request-status').textContent, /যদি এই ইমেইলটি/);
});

test('Recovery 2: a PASSWORD_RECOVERY event opens the reset form and removes tokens from the URL', () => {
  const h = setup({
    url: 'https://rowshan-ara-drs.pages.dev/index.html#access_token=access-secret&refresh_token=refresh-secret&type=recovery'
  });
  const handled = h.controller.handleAuthStateChange('PASSWORD_RECOVERY', {
    access_token: 'access-secret',
    refresh_token: 'refresh-secret',
    user: { id: 'recovery-user' }
  });

  assert.equal(handled, true);
  assert.equal(h.controller.isActive(), true);
  assert.equal(h.elements.get('password-recovery-reset-form').classes.has('hidden'), false);
  assert.equal(h.elements.get('login-form').classes.has('hidden'), true);
  assert.equal(h.values.get(MARKER_KEY), 'active');
  assert.equal(h.currentUrl, 'https://rowshan-ara-drs.pages.dev/index.html');
  assert.equal(h.currentUrl.includes('access-secret'), false);
  assert.equal(h.replacedUrl.includes('refresh-secret'), false);
});

test('Recovery 3: mismatched passwords are rejected before the Auth update call', async () => {
  const h = setup();
  h.controller.handleAuthStateChange('PASSWORD_RECOVERY', { access_token: 'recovery-token' });
  h.elements.get('password-recovery-new').value = 'StrongPass2026';
  h.elements.get('password-recovery-confirm').value = 'DifferentPass2026';

  const result = await h.controller.submitNewPassword({ preventDefault() {} });
  assert.equal(result.code, 'PASSWORD_CONFIRMATION_MISMATCH');
  assert.equal(h.calls.some(call => call.method === 'updateUser'), false);
});

test('Recovery 4: a valid password updates Auth, then signs out only the local recovery session', async () => {
  const h = setup();
  h.controller.handleAuthStateChange('PASSWORD_RECOVERY', { access_token: 'recovery-token' });
  h.elements.get('password-recovery-new').value = 'StrongPass2026';
  h.elements.get('password-recovery-confirm').value = 'StrongPass2026';

  const result = await h.controller.submitNewPassword({ preventDefault() {} });
  assert.deepEqual(result, { success: true, signedOut: true });
  assert.deepEqual(h.calls.find(call => call.method === 'updateUser').payload, { password: 'StrongPass2026' });
  assert.deepEqual(h.calls.find(call => call.method === 'signOut').opts, { scope: 'local' });
  assert.equal(h.controller.isActive(), false);
  assert.equal(h.values.has(MARKER_KEY), false);
  assert.match(h.elements.get('login-status').textContent, /সফলভাবে পরিবর্তিত হয়েছে/);
  assert.equal(h.elements.get('password-recovery-new').value, '');
  assert.equal(h.elements.get('password-recovery-confirm').value, '');
});

test('Recovery 5: an expired recovery error displays the resend screen without creating a session', async () => {
  const h = setup({ url: 'https://rowshan-ara-drs.pages.dev/index.html#error=access_denied&error_code=otp_expired&type=recovery' });
  const active = await h.controller.initialize();

  assert.equal(active, true);
  assert.equal(h.controller.isActive(), false);
  assert.equal(h.elements.get('password-recovery-request-form').classes.has('hidden'), false);
  assert.match(h.elements.get('password-recovery-request-status').textContent, /মেয়াদোত্তীর্ণ/);
  assert.equal(h.values.has(MARKER_KEY), false);
  assert.equal(h.currentUrl, 'https://rowshan-ara-drs.pages.dev/index.html');
});

test('Recovery 6: an active recovery session is safely restored after a same-tab reload', async () => {
  const h = setup({
    storage: { [MARKER_KEY]: 'active' },
    session: { access_token: 'persisted-recovery-session', user: { id: 'recovery-user' } }
  });
  const active = await h.controller.initialize();

  assert.equal(active, true);
  assert.equal(h.controller.isActive(), true);
  assert.equal(h.elements.get('password-recovery-reset-form').classes.has('hidden'), false);
});

test('Recovery 7: a normal SIGNED_IN event is not treated as a password recovery event', () => {
  const h = setup();
  const handled = h.controller.handleAuthStateChange('SIGNED_IN', {
    access_token: 'normal-login-token',
    user: { id: 'normal-user' }
  });
  assert.equal(handled, false);
  assert.equal(h.controller.isActive(), false);
});

test('Recovery 8: weak passwords fail the application policy without an Auth update', async () => {
  const h = setup();
  h.controller.handleAuthStateChange('PASSWORD_RECOVERY', { access_token: 'recovery-token' });
  h.elements.get('password-recovery-new').value = 'short1';
  h.elements.get('password-recovery-confirm').value = 'short1';

  const result = await h.controller.submitNewPassword({ preventDefault() {} });
  assert.equal(result.code, 'PASSWORD_POLICY_FAILED');
  assert.equal(h.calls.some(call => call.method === 'updateUser'), false);
});

test('Recovery 9: a recovery callback without a restored session fails closed and offers a new email', async () => {
  const h = setup({
    url: 'https://rowshan-ara-drs.pages.dev/index.html?type=recovery&code=one-time-code'
  });
  const active = await h.controller.initialize();

  assert.equal(active, true);
  assert.equal(h.controller.isActive(), false);
  assert.equal(h.elements.get('password-recovery-request-form').classes.has('hidden'), false);
  assert.match(h.elements.get('password-recovery-request-status').textContent, /নতুন Recovery Email/);
  assert.equal(h.currentUrl, 'https://rowshan-ara-drs.pages.dev/index.html');
});

test('Recovery 10: recovery route/session marker is removed only after successful local sign-out', async () => {
  const h = setup({ signOutError: { message: 'temporary failure' } });
  h.controller.handleAuthStateChange('PASSWORD_RECOVERY', { access_token: 'recovery-token' });
  h.elements.get('password-recovery-new').value = 'StrongPass2026';
  h.elements.get('password-recovery-confirm').value = 'StrongPass2026';

  const result = await h.controller.submitNewPassword({ preventDefault() {} });
  assert.deepEqual(result, { success: true, signedOut: false });
  assert.equal(h.controller.isActive(), true);
  assert.equal(h.values.get(MARKER_KEY), 'completed');
  assert.match(h.elements.get('password-recovery-complete-status').textContent, /tab বন্ধ করে/);
});

test('Recovery markup: the live Pages login includes all recovery screens and controller script', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
  for (const id of [
    'forgot-password-btn',
    'password-recovery-request-form',
    'password-recovery-email',
    'password-recovery-reset-form',
    'password-recovery-new',
    'password-recovery-confirm',
    'password-recovery-complete',
    'password-recovery-finish'
  ]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /<script src="\.\/password-recovery\.js"><\/script>/);
  assert.match(html, /flowType:\s*'implicit'/);
  assert.match(html, /detectSessionInUrl:\s*true/);
});

test('Recovery controller: app auth listener delegates PASSWORD_RECOVERY before dashboard bootstrap', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
  const recovery = html.indexOf('passwordRecovery.handleAuthStateChange(event, session)');
  const listener = html.indexOf('supabaseClient.auth.onAuthStateChange');
  const bootstrap = html.indexOf('void bootstrapApp();', listener);
  assert.ok(listener >= 0);
  assert.ok(recovery > listener);
  assert.ok(bootstrap > recovery);
});

test('Recovery 11: a marker in shared localStorage blocks normal SIGNED_IN bootstrap in another tab', () => {
  const h = setup({
    storage: { [MARKER_KEY]: 'active' }
  });
  const handled = h.controller.handleAuthStateChange('SIGNED_IN', {
    access_token: 'recovery-session-in-another-tab',
    user: { id: 'recovery-user' }
  });

  assert.equal(handled, true);
  assert.equal(h.controller.isActive(), true);
  assert.equal(h.elements.get('password-recovery-reset-form').classes.has('hidden'), false);
});

test('Recovery 12: the separate dashboard page redirects while a recovery-only marker exists', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'dashboard.html'), 'utf8');
  assert.match(html, /localStorage\.getItem\('drs\.passwordRecovery\.state'\)/);
  assert.match(html, /window\.location\.replace\('\.\/index\.html'\)/);
});

test('Recovery 13: an already-open dashboard tab reacts to the shared recovery marker', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'dashboard.html'), 'utf8');
  assert.match(html, /window\.addEventListener\('storage'/);
  assert.match(html, /event\.key === 'drs\.passwordRecovery\.state'/);
  assert.match(html, /window\.location\.replace\('\.\/index\.html'\)/);
});

test('Recovery 14: recovery redirect SIGNED_IN callback is gated and forces the public reset form visible', () => {
  const h = setup({
    url: 'https://rowshan-ara-drs.pages.dev/index.html#access_token=recovery-secret&refresh_token=refresh-secret&type=recovery'
  });
  h.elements.get('public-shell').classList.add('hidden');
  h.elements.get('app-shell').classList.remove('hidden');

  const handled = h.controller.handleAuthStateChange('SIGNED_IN', {
    access_token: 'recovery-secret',
    refresh_token: 'refresh-secret',
    user: { id: 'recovery-user' }
  });

  assert.equal(handled, true);
  assert.equal(h.elements.get('public-shell').classes.has('hidden'), false);
  assert.equal(h.elements.get('app-shell').classes.has('hidden'), true);
  assert.equal(h.elements.get('password-recovery-reset-form').classes.has('hidden'), false);
  assert.equal(h.elements.get('login-form').classes.has('hidden'), true);
  assert.equal(h.values.get(MARKER_KEY), 'active');
  assert.equal(h.currentUrl, 'https://rowshan-ara-drs.pages.dev/index.html');
});

test('Recovery 15: normal SIGNED_IN without a recovery redirect still remains a normal login', () => {
  const h = setup();
  const handled = h.controller.handleAuthStateChange('SIGNED_IN', {
    access_token: 'normal-login-token',
    user: { id: 'normal-user' }
  });
  assert.equal(handled, false);
  assert.equal(h.elements.get('app-shell').classes.has('hidden'), false);
});
