// The full edit page remains a fallback. The sheet uses the same authenticated
// form and POST handler, including the latest URL from the successful write.
export const editorScripts = `
  function setupFeedEditor() {
    const sheet = document.createElement('dialog');
    sheet.className = 'editor-sheet';
    sheet.setAttribute('aria-labelledby', 'editor-heading');
    sheet.innerHTML = '<header class="dialog-head"><h2 id="editor-heading">Edit feed</h2><button class="button" type="button">Done</button></header><div class="editor-body"></div>';
    const body = sheet.querySelector('.editor-body');
    const heading = sheet.querySelector('h2');
    const done = sheet.querySelector('header button');
    let pending;
    let saving = false;
    let dirty = false;
    const headers = { 'X-Feed-Editor': 'sheet' };

    function canClose() {
      return !saving && (!dirty || confirm('Discard unsaved changes?'));
    }
    done.addEventListener('click', () => { if (canClose()) sheet.close(); });
    sheet.addEventListener('cancel', e => { if (!canClose()) e.preventDefault(); });
    sheet.addEventListener('close', () => {
      pending?.abort();
      body.replaceChildren();
      dirty = false;
    });
    sheet.addEventListener('input', () => {
      dirty = true;
      body.querySelector('[role=status]').textContent = 'Unsaved changes';
    });

    async function loadForm(url, options) {
      const response = await fetch(url, { headers, redirect: 'error', ...options });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
        throw new Error('Editor unavailable');
      }
      const template = document.createElement('template');
      template.innerHTML = await response.text();
      const form = template.content.querySelector('form.feed-editor');
      if (!form || new URL(form.getAttribute('action'), location.origin).href !== url) throw new Error('Unexpected form');
      return form;
    }

    document.addEventListener('click', async event => {
      const link = event.target.closest('a[data-edit-feed]');
      if (!link || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (!sheet.isConnected) document.body.append(sheet);
      const request = pending = new AbortController();
      heading.textContent = 'Edit feed';
      body.textContent = 'Loading feed…';
      sheet.showModal();
      try {
        const form = await loadForm(link.href, { signal: request.signal });
        if (request.signal.aborted) return;
        heading.textContent = form.elements.namedItem('title').value;
        body.replaceChildren(form);
      } catch {
        if (!request.signal.aborted) location.assign(link.href);
      }
    });

    function updateDashboard(form) {
      const id = form.dataset.id;
      const title = form.elements.namedItem('title').value;
      const description = form.elements.namedItem('description').value;
      const row = document.getElementById('feed-' + id);
      const target = row || document.querySelector('.address-panel');
      if (!target) return;
      const heading = row ? row.querySelector('.feed-title, .row-link') : document.querySelector('h1');
      heading.title = heading.textContent = title;
      const rss = form.querySelector('.copyable-value');
      const old = target.querySelector('[aria-label="Copy RSS"] .copyable-value');
      if (!old) { location.reload(); return; }
      old.textContent = old.title = old.dataset.copy = rss.dataset.copy;
      target.querySelector('.reeder-button').replaceWith(form.querySelector('.reeder-button').cloneNode(true));
      if (!row) return;
      row.dataset.sortRss = rss.dataset.copy.toLowerCase();
      row.dataset.sortTitle = title.toLowerCase();
      row.dataset.search = [title,id,description].join(' ').toLowerCase();
      const box = row.querySelector('.feed-description, .muted') || document.createElement('div');
      box.className = row.matches('tr') ? 'muted truncate' : 'feed-description';
      box.textContent = box.title = description;
      box.hidden = !description;
      heading.after(box);
      const image = row.querySelector('img');
      if (image) image.src = image.src.split('?')[0] + '?refresh=' + Date.now();
      const checkbox = row.querySelector('.feed-select');
      if (checkbox) checkbox.setAttribute('aria-label','Select ' + title);
    }

    sheet.addEventListener('submit', async event => {
      event.preventDefault();
      if (saving) return;
      const form = event.target;
      const data = new FormData(form);
      const status = form.querySelector('[role=status]');
      status.textContent = 'Saving…';
      form.inert = saving = done.disabled = true;
      try {
        const updated = await loadForm(form.action, { method:'POST', body:data });
        dirty = false;
        heading.textContent = updated.elements.namedItem('title').value;
        body.replaceChildren(updated);
        updated.querySelector('[role=status]').textContent = 'Saved ✓';
        updateDashboard(updated);
        sheet.scrollTop = 0;
        done.focus({preventScroll:true});
      } catch {
        status.textContent = 'Could not confirm save. Check the feed before trying again.';
      } finally {
        form.inert = saving = done.disabled = false;
      }
    });
  }
`;
