import { html, raw } from "hono/html";
import { designSystem, brand } from "../styles";

export function passkeyPage(
  mode: "login" | "security" | "enroll",
  names: string[] = [],
  nonce = "",
) {
  const title = {
    login: "Admin sign-in",
    enroll: "Create your first passkey",
    security: "Sign-in settings",
  }[mode];
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>${title} | Email to RSS</title>
        <style>
          ${raw(designSystem)} .auth-container {
            padding: 16px;
          }
          .auth-card {
            max-width: 460px;
            overflow-wrap: anywhere;
          }
          .auth-card p,
          .auth-card summary,
          .auth-card label,
          .auth-card h2 {
            margin: 1rem 0;
          }
          .auth-card summary {
            cursor: pointer;
            font-weight: 500;
          }
          .auth-card h2 {
            font-size: 1.1rem;
          }
          .auth-title {
            text-align: left;
            margin: 0;
          }
          .auth-card .button {
            width: 100%;
            margin: 0.5rem 0;
          }
          .auth-card code {
            display: block;
            padding: 1rem;
            border: 1px solid var(--color-border);
            border-radius: 8px;
            user-select: all;
            font-size: 1rem;
          }
          .auth-card [hidden] {
            display: none;
          }
          #status:empty {
            display: none;
          }
        </style>
      </head>
      <body class="page">
        <main class="auth-container">
          <section class="auth-card">
            ${brand}
            <h1 class="auth-title">${title}</h1>
            <div id="actions">
              ${mode === "enroll"
                ? html`
                    <p>
                      Enter the one-time code from your local setup file. Then
                      create a passkey and save your new recovery key.
                    </p>
                    <label
                      >Setup code
                      <input
                        id="recovery"
                        type="password"
                        autocomplete="off"
                        autocapitalize="none"
                        spellcheck="false"
                      />
                    </label>
                    <button class="button primary" data-action="recover">
                      Create passkey
                    </button>
                  `
                : mode === "login"
                  ? html`
                      <button class="button primary" data-action="login">
                        Sign in with a passkey
                      </button>
                      <details>
                        <summary>Lost access to your passkeys?</summary>
                        <p>
                          Recovery replaces all existing passkeys and signs out
                          other devices. Your subscriptions stay unchanged.
                        </p>
                        <label
                          >Recovery key<input
                            id="recovery"
                            type="password"
                            autocomplete="off"
                            autocapitalize="none"
                            spellcheck="false"
                        /></label>
                        <button
                          class="button button-secondary"
                          data-action="recover"
                        >
                          Recover with a new passkey
                        </button>
                      </details>
                    `
                  : html`
                      <h2>Registered passkeys</h2>
                      ${names.map(
                        (name, i) =>
                          html`<p>${name}</p>
                            ${names.length > 1
                              ? html`<button
                                  class="button button-secondary"
                                  data-action="remove"
                                  data-index="${i}"
                                >
                                  Remove ${name}
                                </button>`
                              : ""}`,
                      )}
                      <label
                        >New passkey name<input
                          id="name"
                          type="text"
                          maxlength="48"
                          placeholder="Spare security key"
                      /></label>
                      <button class="button" data-action="add">
                        Add passkey
                      </button>
                      <h2>Recovery key</h2>
                      <p>
                        Regenerating invalidates the previous recovery key.
                        Changes require passkey verification and sign out other
                        devices.
                      </p>
                      <button
                        class="button button-secondary"
                        data-action="rotate"
                      >
                        Regenerate recovery key
                      </button>
                      <p><a href="/admin">Back to dashboard</a></p>
                    `}
            </div>
            <div id="pending" hidden>
              <h2 id="next"></h2>
              <div id="save" hidden>
                <p>
                  Save this key offline, separate from your passkey. It will
                  only be shown here. Anyone with it can replace your passkeys.
                </p>
                <code id="key"></code>
                <label
                  ><input type="checkbox" id="saved" /> I saved this recovery
                  key.</label
                >
                <p>
                  The new key takes effect only after successful verification.
                  Finish within five minutes.
                </p>
              </div>
              <button id="proceed" class="button">Continue</button>
              <a href="">Cancel</a>
            </div>
            <p id="status" role="alert"></p>
          </section>
        </main>
        <script nonce="${nonce}">
          ${raw(script)};
        </script>
      </body>
    </html>`;
}

const script = `
const byId = id => document.getElementById(id);
let pending, busy = false;
async function request(body) {
  const res = await fetch('/admin/passkey', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body), redirect:'error', cache:'no-store'
  });
  if (!res.ok) throw new Error(res.status === 429 ? 'Too many attempts. Wait a few minutes.' : 'Verification failed or expired. Check your details and try again.');
  return res.json();
}
async function perform(action, index) {
  if (busy) return;
  busy = true;
  byId('status').textContent = '';
  try {
    if (!window.PublicKeyCredential?.parseRequestOptionsFromJSON || !PublicKeyCredential.parseCreationOptionsFromJSON)
      throw new Error('Use a current browser with passkey support.');
    let step;
    if (action) {
      if (action === 'remove' && !confirm('Remove this passkey and sign out other devices?')) return;
      const field = action === 'recover' ? byId('recovery') : null;
      const name = action === 'add' ? byId('name').value.trim() : undefined;
      if (action === 'add' && !name) throw new Error('Choose a name for this passkey.');
      const input = {action, index, secret:field?.value, name};
      if (field) field.value = '';
      step = await request(input);
    } else {
      step = pending;
    }
    if (!action || !step.recoveryKey) {
      const credential = step.create
        ? await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(step.options)})
        : await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(step.options)});
      step = await request({ticket:step.ticket, response:credential.toJSON()});
    }
    if (step.done) {
      byId('key').textContent = '';
      pending = null;
      const guid = new URLSearchParams(location.search).get('article');
      const destination = guid ? '/admin/article?guid=' + encodeURIComponent(guid) : '/admin';
      location.replace(step.settings ? '/admin/security' : destination);
      return;
    }
    pending = step;
    byId('actions').hidden = true;
    byId('pending').hidden = false;
    byId('save').hidden = !step.recoveryKey;
    byId('key').textContent = step.recoveryKey || '';
    byId('saved').checked = false;
    byId('next').textContent = step.recoveryKey ? 'Save your new recovery key' : step.create ? 'Create another passkey' : 'Verify the new passkey';
    byId('proceed').textContent = step.create ? 'Create passkey' : 'Verify passkey and finish';
    byId('proceed').disabled = !!step.recoveryKey;
  } catch (error) {
    byId('status').textContent = error.name === 'NotAllowedError' ? 'Passkey prompt cancelled or timed out.' : error.message;
    if (pending && error.name !== 'NotAllowedError') {
      byId('pending').hidden = true;
      byId('actions').hidden = false;
      byId('key').textContent = '';
      pending = null;
    }
  } finally { busy = false; }
}
byId('saved').onchange = () => byId('proceed').disabled = !byId('saved').checked;
byId('proceed').onclick = () => perform();
for (const button of document.querySelectorAll('[data-action]')) {
  button.onclick = () => perform(button.dataset.action, button.dataset.index);
}
window.addEventListener('pagehide', () => { byId('key').textContent = ''; pending = null; });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
`;
