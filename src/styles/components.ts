// Component styles for the application
// Contains styles for buttons, cards, forms, modals, etc.

export const componentStyles = `
  [hidden], .hidden { display:none !important }
  .card,.auth-card,dialog,#account {
    padding:clamp(16px,3vw,24px);
    border-radius:var(--radius-lg);
    background:linear-gradient(155deg,#ffffff08,transparent 55%),var(--color-card);
    border:1px solid #ffffff16;
    box-shadow:inset 0 1px #ffffff0d,0 10px 26px #0002;
    min-width:0;
  }
  .card { margin-bottom:18px }
  dialog,#account {
    background-color:#1b2031f5;
    color:inherit;
    backdrop-filter:blur(22px);
    box-shadow:inset 0 1px #ffffff1c,0 20px 60px #0008;
  }
  dialog { width:min(480px,96vw); max-height:92dvh; overscroll-behavior:contain }
  .editor-sheet { width:min(520px,96vw); padding-block:0; scroll-padding-top:80px }
  .editor-sheet .dialog-head,.editor-sheet .edit-actions {
    position:sticky; z-index:1; margin:0; padding:14px 0; background:#1b2031fa;
  }
  .editor-sheet .dialog-head { top:0; border-bottom:1px solid var(--color-border) }
  .editor-sheet .dialog-head button { padding-inline:16px; color:#bad4ff }
  .edit-actions { display:flex; align-items:center; justify-content:space-between; gap:10px }

  .access-panel { padding:16px 0; margin-bottom:16px; border-bottom:1px solid var(--color-border) }
  .access-panel .copyable { margin:12px 0 0; padding-inline:4px }
  .access-panel label { margin:12px 0; min-height:44px; display:flex; align-items:center; gap:6px }
  .access-panel input { flex:none }
  .editor-sheet .dialog-head h2 { white-space:nowrap; text-overflow:ellipsis; overflow:hidden }
  .editor-sheet .dialog-head button { flex:none }
  .editor-sheet .editor-body { min-height:180px }
  .editor-sheet .feed-editor .form-group { margin-bottom:12px }
  .editor-sheet .feed-editor .form-group :is(textarea,input:not([type=checkbox])) { padding:12px }
  .access-panel summary { font-size:14px; font-weight:600 }
  .access-panel details { margin-top:4px }
  .access-panel p,.edit-actions [role=status] { font-size:14px }
  .edit-actions { bottom:0; border-top:1px solid var(--color-border); padding-top:14px }
  .editor-sheet .edit-actions .primary { width:auto; flex:none }
  .edit-actions [role=status] { color:#bbd6ff }
  .editor-sheet .feed-editor { animation:fadeIn 140ms ease-out }
  .feed-editor[inert] { opacity:.7 }
  @media(max-width:650px) {
    dialog.editor-sheet { width:100%; padding-block:0 }
    .editor-sheet .edit-actions { padding-bottom:calc(14px + env(safe-area-inset-bottom)) }
  }
  dialog::backdrop { background:#040815ad; backdrop-filter:blur(5px) }
  body:has(dialog[open]) { overflow:hidden }
  #account {
    position:absolute; inset:90px max(14px,50% - 526px) auto auto;
    margin:0; padding:8px; border-radius:20px;
  }
  .container-wide #account { right:max(14px,50% - 706px) }
  #account .button { width:100%; justify-content:flex-start; background:transparent; box-shadow:none; border:none }
  #account .button:hover { background:#ffffff12 }
  .button,.toggle-button,.segmented-item,.copyable-content {
    touch-action:manipulation; cursor:pointer;
    transition:transform 120ms ease,filter 140ms ease,background-color 140ms ease;
  }
  .button {
    display:inline-flex; align-items:center; justify-content:center; gap:6px;
    min-height:44px; min-width:44px; padding:8px 17px; max-width:100%;
    font:600 14px/1.25 var(--font-family); text-decoration:none; text-align:center;
    color:#eff3ff; background:linear-gradient(#ffffff08,transparent),#ffffff0c;
    border:1px solid #ffffff14; border-radius:999px;
    box-shadow:inset 0 1px #ffffff0c,0 2px 4px #0002;
  }
  .button-small { padding-inline:13px }
  .button-back:before { content:"‹"; font-size:22px; line-height:1 }
  .button-danger { color:#ff9f9f; background:#ff707010; border-color:#ff707024 }
  .button.primary,.button[data-action="add"],#proceed {
    background:linear-gradient(#a1caff,#7fa6ff); color:#081733;
    box-shadow:inset 0 1px #fff8,0 4px 16px #2558ec33;
  }
  dialog .primary { width:100% }
  .button:disabled { opacity:.5; cursor:default }
  :focus-visible { outline:3px solid #95c6ff; outline-offset:2px }
  @media(hover:hover) {
    .button:enabled:hover,a.button:hover,.segmented-item:hover,.copyable-content:hover {
      filter:brightness(1.16); background-color:#ffffff1c;
    }
  }
  :is(.button,.segmented-item,.copyable-content,.toggle-button):not(:disabled):active {
    transform:scale(.96); filter:brightness(.88); transition-duration:65ms;
  }
  .feed-list { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,405px),1fr)); gap:16px }
  .feed-item.card {
    margin:0; padding:20px; display:flex; flex-direction:column; container-type:inline-size;
    background:radial-gradient(ellipse 75% 90% at 0 0,hsl(var(--hue) 70% 65% / .13),transparent),
      linear-gradient(150deg,#ffffff05,transparent),var(--color-card);
  }
  .feed-header,.feed-buttons { display:flex; gap:10px; align-items:center }
  .feed-header { margin-bottom:16px; gap:12px; flex:1; color:inherit; text-decoration:none; border-radius:12px }
  .open-inbox { margin-left:auto; color:#aecbff; display:flex; align-items:center; gap:5px; font-size:14px; font-weight:550; flex:none }
  .open-inbox span { font-size:23px; font-weight:400; transition:transform var(--transition-normal) }
  .feed-header:hover .open-inbox span { transform:translateX(3px) }
  .initial { position:relative; overflow:hidden; transition:transform var(--transition-normal) }
  .initial img,.table-icon { object-fit:contain; background:#202638 }
  .initial img { position:absolute; inset:0; width:100%; height:100% }
  .table-icon { width:32px; height:32px; float:left; margin-right:10px; border-radius:10px }
  .feed-header:active .initial { transform:scale(.93) }
  .addresses {
    background:#060b1666; border-radius:14px; box-shadow:inset 0 1px 3px #0003,0 1px #ffffff0c;
    padding:2px 4px;
  }
  .addresses .copyable { background:none; margin:0; padding:0 }
  .addresses .copyable + .copyable { border-top:1px solid #ffffff0d; border-radius:0 }
  .addresses .copyable-label { min-width:42px }
  .copyable-inline .copyable-label { display:none }
  .copyable-content.copied { background:#46d89217; color:#87edc7 }
  .form-group label:has(input[type=checkbox]) {
    display:flex; align-items:center; gap:10px; min-height:44px; margin-block:10px;
  }
  .form-group label input { flex:none }
  .email-meta .copyable-value { white-space:normal; overflow-wrap:anywhere }
  .feed-header > div { min-width:0 }
  .feed-title,.feed-description {
    display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;
  }
  .feed-title { font-size:20px; margin:0 }
  .feed-description { font-size:14px; margin:3px 0 0 }
  .initial {
    display:grid; place-items:center; flex:none; width:44px; height:44px; border-radius:15px;
    color:hsl(var(--hue) 95% 84%); font-size:21px; font-weight:650;
    background:linear-gradient(145deg,hsl(var(--hue) 46% 35%),hsl(var(--hue) 45% 18%));
    box-shadow:inset 0 1px 2px #fff3,0 3px 6px #0002;
  }
  .feed-buttons { margin-top:12px; justify-content:space-between; flex-wrap:wrap }
  .reeder-button { color:#b3ceff; background:#508bff20; border-color:#86b2ff24; width:100%; margin-top:12px }
  .feed-buttons .reeder-button { flex:1; min-width:0; margin:0; padding-inline:7px }
  .feed-buttons .button { min-height:44px }
  .feed-buttons .button-delete { background:transparent; border-color:transparent; box-shadow:none }
  .feed-buttons .button-delete.is-confirming { background:#702732 }
  .feed-row { scroll-margin-block:24px }
  .feed-row:target { outline:2px solid var(--color-primary); outline-offset:-2px }
  .row-link { color:inherit; text-decoration:none; font-weight:600; line-height:1.5 }
  .row-link:hover { color:var(--color-primary); text-decoration:underline }
  .reader-nav { display:flex; align-items:center; gap:6px; margin:0 0 20px; flex-wrap:wrap }
  .reader-nav span { flex:1 }
  .toggle-view { flex-wrap:wrap; align-items:center }
  .toggle-view form { margin-left:auto }
  .address-panel { margin-bottom:20px }
  .address-panel .addresses { max-width:600px; margin:8px 0 }
  summary { color:#b3ceff; cursor:pointer; padding-block:10px; min-height:44px }
  details[open] > :not(summary) { animation:fadeIn 160ms ease-out }
  @media(max-width:480px) {
    .reader-nav,.toggle-view { gap:4px }
    .reader-nav .button, .toggle-view :is(.button,.toggle-button) { padding-inline:8px; font-size:13px }
    .reader-nav span { display:none }
    .reader-nav .button { flex:auto }
    .reader.card { padding:12px }
  }
  @media(max-width:379px) {
    .feed-buttons .subscribe-prefix { display:none }
  }
  @container (max-width:290px) {
    .feed-buttons:has(.is-confirming,.is-loading) .reeder-button svg { display:none }
    .feed-buttons .button { font-size:13px; padding-inline:8px }
  }
  @container (max-width:360px) {
    .feed-buttons:has(.is-confirming,.is-loading) .subscribe-prefix { display:none }
  }
  .dialog-head button { padding:0 }
  .toolbar-group:has([id^="bulk-delete-"]:disabled:not(.is-loading))
    :is([id^="selected-"],[data-control^="clear"],[id^="bulk-delete-"]:disabled) { display:none }
  .toolbar-group .pill { font-variant-numeric:tabular-nums }
  .table .row-selector { cursor:pointer }
  .table tr:has(input:checked) { background-color:#518dff16 }
  .table .button-small { padding-inline:10px }
  .table .reeder-button { margin-top:6px }
  input[type=checkbox] { width:20px; height:20px; cursor:pointer; vertical-align:middle }
  .toolbar-group { min-width:0 }
  .toolbar .segmented-item,.toggle-view .toggle-button { min-height:44px }
  .toolbar input.search { min-width:0; height:48px; background-color:#05091166 }
  .toolbar-group input.search { flex-basis:240px }
  .toolbar-group .button { flex:0 1 auto }
  @media(max-width:650px) {
    dialog { margin:auto auto 0; width:100%; max-width:100%; border-radius:24px 24px 0 0; padding-bottom:calc(18px + env(safe-area-inset-bottom)) }
    .header-with-actions:has(.brand) { flex-direction:row; align-items:center }
    #account { top:76px }
    .feed-item.card { padding:16px }
    .feed-buttons { gap:6px }
    .button-small { padding-inline:11px }
    .toolbar .segmented-item { padding-inline:10px }
    .toolbar-group input.search { flex-basis:100% }
    .toolbar-group .button { flex:auto }
  }

  /* Form Elements */
  .form-group {
    margin-bottom: var(--spacing-lg);
  }
  
  label {
    display: block;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    margin-bottom: var(--spacing-xs);
    color: var(--color-text-secondary);
  }
  
  input[type="url"],
  input[type="text"],
  input[type="email"],
  input[type="search"],
  input[type="password"],
  textarea {
    display: block;
    width: 100%;
    padding: var(--spacing-md);
    font-size: var(--font-size-md);
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background-color: rgba(0, 0, 0, 0.24);
    color: var(--color-text-primary);
    transition: all var(--transition-fast);
    box-sizing: border-box;
    font-family: var(--font-family);
    backdrop-filter: blur(var(--blur-sm));
    -webkit-backdrop-filter: blur(var(--blur-sm));
  }

  input[type="search"] {
    -webkit-appearance: none;
    appearance: none;
  }

  input[type="search"]::-webkit-search-decoration,

  input[type="search"]::-webkit-search-results-button,
  input[type="search"]::-webkit-search-results-decoration {
    -webkit-appearance: none;
  }
  
  input:focus,
  textarea:focus {
    outline: none;
    border-color: var(--color-primary);
    box-shadow: 0 0 0 2px rgba(10, 132, 255, 0.2);
  }
  
  /* Modal */
  .modal-bg {
    display: none;
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.3);
    backdrop-filter: blur(var(--blur-lg));
    -webkit-backdrop-filter: blur(var(--blur-lg));
    justify-content: center;
    align-items: center;
    z-index: 1000;
    opacity: 0;
    transition: opacity var(--transition-normal);
  }
  
  .modal-bg.visible {
    display: flex;
    opacity: 1;
  }
  
  .modal {
    background-color: var(--color-card);
    padding: var(--spacing-xl);
    border-radius: var(--radius-lg);
    max-width: 90%;
    width: 500px;
    box-shadow: var(--shadow-xl);
    transform: scale(0.98);
    opacity: 0;
    transition: all var(--transition-normal);
    border: 1px solid var(--color-border);
    backdrop-filter: blur(var(--blur-md));
    -webkit-backdrop-filter: blur(var(--blur-md));
  }
  
  .modal-bg.visible .modal {
    transform: scale(1);
    opacity: 1;
  }
  
  .modal-header {
    margin-bottom: var(--spacing-lg);
  }
  
  .modal-buttons {
    display: flex;
    justify-content: flex-end;
    gap: var(--spacing-md);
    margin-top: var(--spacing-xl);
  }
  
  /* Toggle/Switch */
  .toggle-switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--spacing-md);
  }
  
  .toggle-switch input[type="checkbox"] {
    height: 0;
    width: 0;
    visibility: hidden;
    position: absolute;
  }
  
  .toggle-switch label {
    cursor: pointer;
    width: 50px;
    height: 28px;
    background: var(--color-text-tertiary);
    display: block;
    border-radius: 100px;
    position: relative;
    transition: background-color var(--transition-fast);
  }
  
  .toggle-switch label:after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 24px;
    height: 24px;
    background: var(--color-text-on-primary);
    border-radius: 90px;
    transition: transform var(--transition-fast);
    box-shadow: var(--shadow-sm);
  }
  
  .toggle-switch input:checked + label {
    background: var(--color-primary);
  }
  
  .toggle-switch input:checked + label:after {
    transform: translateX(22px);
  }
  
  /* Email Content Iframe */
  .email-iframe-container {
    width: 100%;
    overflow: hidden;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background-color: #ffffff;
  }
  
  .email-iframe {
    width: 100%;
    display:block;
    height:clamp(420px,72dvh,920px);
    border: none;
    background-color: #ffffff;
    transition: height 0.3s ease;
  }

  /* Dark mode specific styling for email iframe */
  @media (prefers-color-scheme: dark) {
    .email-iframe-container {
      background-color: #1c1c1e;
      border-color: #3a3a3c;
    }
    .email-iframe {
      background-color: #1c1c1e;
    }
  }

  /* Email Raw View */
  .email-raw {
    padding: var(--spacing-md);
    background-color: rgba(30, 30, 32, 0.7);
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    overflow: auto;
    max-height: 500px; /* Match iframe default height */
    backdrop-filter: blur(var(--blur-sm));
  }
  

  
  .email-raw pre {
    margin: 0;
    font-family: var(--font-family-mono);
    font-size: 14px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  
  /* Email Metadata Styling */
  .email-meta {
    margin-bottom: var(--spacing-md);
    padding-bottom: var(--spacing-md);
    border-bottom: 1px solid var(--color-border);
  }
  
  .email-meta h2 {
    margin-top: 0;
    margin-bottom: var(--spacing-md);
    font-size: var(--font-size-xl);
    color: var(--color-text-primary);
  }
  
  .email-metadata-grid {
    display: grid;
    grid-template-columns: 1fr;
    grid-template-rows: repeat(4, auto);
    gap: var(--spacing-sm);
  }
  
  @media (min-width: 640px) {
    .email-metadata-grid {
      grid-template-columns: repeat(2, 1fr);
      grid-template-rows: repeat(2, auto);
    }
  }
  
  /* Toggle buttons for email view */
  .toggle-view {
    display: flex;
    gap: var(--spacing-xs);
    margin-bottom: var(--spacing-md);
  }
  
  .toggle-button {
    padding: var(--spacing-sm) var(--spacing-md);
    border-radius: var(--radius-md);
    background-color: rgba(0, 0, 0, 0.24);
    border: 1px solid var(--color-border);
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }
  
  .toggle-button:hover {
    background-color: rgba(60, 60, 67, 0.2);
  }
  
  .toggle-button.active {
    background-color: var(--color-primary);
    color: #081733;
    border-color: var(--color-primary);
  }
  
  /* Email content container */
  .email-content {
    margin-top: var(--spacing-md);
    border-radius: var(--radius-md);
    overflow: hidden;
  }

  /* Toolbar + segmented control (Apple-ish) */
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--spacing-sm);
    flex-wrap: wrap;
    margin-bottom: var(--spacing-md);
  }

  .toolbar-group {
    display: inline-flex;
    align-items: center;
    gap: var(--spacing-sm);
    flex-wrap: wrap;
  }

  .toolbar-group-fill {
    width: 100%;
  }

  input.search {
    min-width: 280px;
    flex: 1;
    height: 40px;
    border-radius: var(--radius-pill);
    padding: 0 14px;
    padding-left: 38px;
    background-color: rgba(60, 60, 67, 0.14);
    background-image: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='%238e8e93'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Ccircle%20cx='11'%20cy='11'%20r='7'/%3E%3Cpath%20d='M21%2021l-4.3-4.3'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: 14px center;
    background-size: 16px 16px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
  }

  input.search::placeholder {
    color: var(--color-text-tertiary);
  }

  .actions-row {
    display: flex;
    justify-content: flex-end;
    margin-top: var(--spacing-md);
  }

  .pill {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 10px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--color-border);
    background-color: rgba(60, 60, 67, 0.12);
    color: var(--color-text-secondary);
    font-size: var(--font-size-sm);
    backdrop-filter: blur(var(--blur-sm));
    -webkit-backdrop-filter: blur(var(--blur-sm));
  }

  .segmented {
    display: inline-flex;
    border-radius: var(--radius-pill);
    padding: 2px;
    border: 1px solid var(--color-border);
    background-color: rgba(60, 60, 67, 0.12);
    backdrop-filter: blur(var(--blur-sm));
    -webkit-backdrop-filter: blur(var(--blur-sm));
    box-shadow: var(--shadow-sm);
  }

  .segmented-item {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 8px 12px;
    border-radius: var(--radius-pill);
    text-decoration: none;
    color: var(--color-text-secondary);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    user-select: none;
    transition: all var(--transition-fast);
  }

  .segmented-item:hover {
    color: var(--color-text-primary);
  }

  .segmented-item.is-active {
    color: var(--color-text-primary);
    background-color: rgba(255, 255, 255, 0.12);
    box-shadow: var(--shadow-sm);
  }

  /* Tables */
  .table-wrap {
    overflow-x: auto;
    border-radius: var(--radius-lg);
    border: 1px solid var(--color-border);
    background-color: rgba(60, 60, 67, 0.05);
  }

  table.table {
    width: 100%;
    border-collapse: collapse;
  }

  table.table.table-feeds {
    min-width: 860px;
    table-layout: fixed;
  }

  table.table.table-emails {
    min-width: 760px;
    table-layout: fixed;
  }

  table.table th,
  table.table td {
    padding: 10px 12px;
    border-bottom: 1px solid var(--color-border);
    text-align: left;
    vertical-align: top;
  }

  /* Resizable headers */
  th.th-resizable {
    position: relative;
    padding-right: 18px;
  }

  .th-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
    user-select: none;
  }

  .th-button:hover {
    color: var(--color-text-primary);
  }

  .sort-indicator {
    width: 12px;
    height: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0.75;
    font-size: 12px;
  }

  .col-resizer {
    position: absolute;
    top: 0;
    right: 0;
    width: 12px;
    height: 100%;
    cursor: col-resize;
    touch-action: none;
  }

  .col-resizer:after {
    content: "";
    position: absolute;
    right: 5px;
    top: 24%;
    bottom: 24%;
    width: 1px;
    background: var(--color-border);
    opacity: 0.9;
    border-radius: 1px;
  }

  th.th-resizable:hover .col-resizer:after {
    background: rgba(255, 255, 255, 0.2);
  }

  body.is-resizing {
    cursor: col-resize;
    user-select: none;
  }

  table.table thead th {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--color-text-secondary);
    background-color: rgba(44, 44, 46, 0.35);
    backdrop-filter: blur(var(--blur-sm));
    -webkit-backdrop-filter: blur(var(--blur-sm));
  }

  table.table tbody tr:hover {
    background-color: rgba(255, 255, 255, 0.04);
  }

  table.table tbody tr:last-child td {
    border-bottom: none;
  }

  table.table code {
    font-family: var(--font-family-mono);
    font-size: 13px;
  }

  .truncate {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }

  /* Compact copy-to-clipboard for table cells */
  .copyable.copyable-inline {
    margin-bottom: 0;
    padding: 0;
    background-color: transparent;
    border: none;
  }

  .copyable.copyable-inline .copyable-content {
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    width: 100%;
  }

  .copyable.copyable-inline .copyable-value {
    margin-right: var(--spacing-xs);
    word-break: normal;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-actions {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .button-delete {
    transition:
      background-color 180ms ease,
      border-color 180ms ease,
      color 180ms ease,
      transform 180ms ease,
      box-shadow 180ms ease;
  }

  .button-delete.is-confirming {
    background-color: rgba(255, 69, 58, 0.22);
    border-color: rgba(255, 69, 58, 0.65);
    color: #fff;
    box-shadow: 0 12px 28px rgba(255, 69, 58, 0.18);
    transform: translateY(-1px);
  }

  .feed-row.is-removing,
  .email-row.is-removing {
    opacity: 0;
    transform: translateY(-6px);
    transition: opacity 200ms ease, transform 200ms ease;
  }

  .feed-item.is-removing {
    opacity: 0;
    transform: translateY(-6px);
    overflow: hidden;
    transition:
      opacity 220ms ease,
      transform 220ms ease,
      max-height 220ms ease,
      margin 220ms ease,
      padding 220ms ease;
  }

  /* Spinner (buttons + toasts) */
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .spinner {
    width: 14px;
    height: 14px;
    border-radius: 999px;
    border: 2px solid rgba(255, 255, 255, 0.35);
    border-top-color: rgba(255, 255, 255, 0.95);
    display: inline-block;
    animation: spin 0.85s linear infinite;
    flex: 0 0 auto;
  }

  .button.is-loading {
    pointer-events: none;
  }

  .button .spinner {
    margin-right: 8px;
  }

  /* Toasts */
  .toast-stack {
    position: fixed;
    top: 18px;
    right: 18px;
    width: min(360px, calc(100vw - 36px));
    display: flex;
    flex-direction: column;
    gap: 10px;
    z-index: 2000;
  }

  .toast {
    opacity: 0;
    transform: translateY(-8px);
    transition: opacity 180ms ease, transform 180ms ease;
    border-radius: var(--radius-lg);
    border: 1px solid rgba(255, 255, 255, 0.12);
    background-color: rgba(44, 44, 46, 0.72);
    backdrop-filter: blur(var(--blur-md));
    -webkit-backdrop-filter: blur(var(--blur-md));
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.28);
    padding: 12px 12px;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    color: var(--color-text-primary);
  }

  .toast.visible {
    opacity: 1;
    transform: translateY(0);
  }

  .toast-body {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    flex: 1;
    min-width: 0;
  }

  .toast-text {
    font-size: 14px;
    line-height: 1.35;
    color: var(--color-text-primary);
    word-break: break-word;
    flex: 1;
    min-width: 0;
    user-select: text;
  }

  .toast-close {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--color-text-tertiary);
    font-size: 18px;
    line-height: 1;
    padding: 2px 6px;
    cursor: pointer;
    border-radius: var(--radius-sm);
    flex: 0 0 auto;
  }

  .toast-close:hover {
    background-color: rgba(255, 255, 255, 0.06);
    color: var(--color-text-secondary);
  }

  .toast-info {
    border-color: rgba(10, 132, 255, 0.35);
  }

  .toast-success {
    border-color: rgba(48, 209, 88, 0.35);
  }

  .toast-error {
    border-color: rgba(255, 69, 58, 0.35);
  }
  
  /* Feed and Email Lists */
  .feed-list,
  .email-list {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  @media(max-width:920px) {
    .table-wrap { border:0; overflow:visible }
    table.table:is(.table-emails,.table-feeds),.table tbody { display:block; min-width:0 }
    .table colgroup,.table .col-resizer,.table thead th:not([data-sort-key]) { display:none }
    .table thead { display:block }
    .table thead tr { display:flex; flex-wrap:wrap; gap:2px }
    table.table thead th { padding:0; border:none; background:transparent }
    .table .th-button { min-height:44px; padding-inline:4px; color:#accaff; gap:2px }
    .table .th-button .sort-indicator:empty::after { content:"↕" }
    .table tbody tr {
      display:grid; grid-template-columns:40px minmax(0,1fr); align-items:center;
      background:#080c1666; border-radius:16px; margin:10px 0; padding:10px;
    }
    .table tr:has(input:checked) { box-shadow:inset 0 0 0 2px var(--color-primary) }
    table.table tbody td { grid-column:1/-1; padding:3px; border:none; min-width:0 }
    table.table tbody td:first-child { grid-column:1 }
    table.table tbody td:nth-child(2) { grid-column:2 }
    .table .truncate { white-space:normal }
    .table td:nth-child(3) { font-size:14px; color:var(--color-text-secondary) }
    .table .row-actions .button { flex:auto }
    .row-selector { display:grid; place-items:center; margin:0 0 0 -6px; width:44px; height:44px; cursor:pointer }
    .table .reeder-button { margin-top:0 }
    .table .copyable-label { display:block; min-width:42px }
  }
`;
