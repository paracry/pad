// ashPad — lightweight Monaco notepad. One script, no frameworks.
'use strict';
(() => {
  const $ = id => document.getElementById(id);

  // ---------- Storage ----------
  const PREFS_KEY = 'ashpadPrefs';
  const SESSION_KEY = 'ashpadSession';
  const UI_KEY = 'ashpadUI';
  const MAX_SESSION_CHARS = 4000000;
  const OLD_KEYS = ['ashCfg', 'ashSession', 'ashBootTheme', 'ashUserThemes', 'ashClosedTabsV1', 'ashRecentV1',
    'ashScratchpad', 'ashTerminalHeight', 'ashStatusBarCoreInfoV1', 'ashBreadcrumbsDefaultOffV2'];

  function readJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback; }
    catch { return fallback; }
  }

  const DEFAULTS = {
    theme: 'monokai', lastDark: 'monokai', lastLight: 'monokai-light',
    font: 14, tabSize: 4,
    suggest: true, paramHints: true, hover: true, diagnostics: true, autoClose: true, formatPaste: false,
    mini: true, sticky: true, lineNumbers: true, wrap: false, folding: true,
    bracketColors: true, indentGuides: true, whitespace: false,
    black: false,
    explorer: false
  };
  const prefs = Object.assign({}, DEFAULTS, readJSON(PREFS_KEY, {}));
  if (prefs.theme === 'dark') prefs.theme = 'monokai';        // values from the first lean build
  if (prefs.theme === 'light') prefs.theme = 'monokai-light';
  const savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} };

  // ---------- Tauri bridge (only used in the desktop build) ----------
  const T = window.__TAURI__;
  const isTauri = !!T?.core?.invoke;
  const invoke = (cmd, args) => T.core.invoke(cmd, args);

  // ---------- State ----------
  let ed = null, active = null, ready = false, seq = 0;
  const tabs = []; // { id, name, path, handle, model, view, savedVersion, dirty }

  // ---------- Small helpers ----------
  const baseName = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || 'file';
  const langOf = m => (m.getLanguageId ? m.getLanguageId() : m.getModeId());
  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }
  function fail(msg, err) { console.error('[ashPad]', msg, err); toast(msg); }

  // ---------- Themes ----------
  // ui: app chrome colours. t: syntax colours. e: editor colours.
  const THEMES = {
    'monokai': { name: 'Monokai', dark: true,
      ui: { editor: '#272822', bar: '#1e1f1a', status: '#1a1a16', side: '#22231e', fg: '#f8f8f2', muted: '#90908a', line: '#3c3d38', hover: '#34352f', accent: '#a6e22e', menu: '#393a35', dirty: '#e6db74' },
      t: { comment: '88846f', keyword: 'f92672', string: 'e6db74', number: 'ae81ff', type: '66d9ef', fn: 'a6e22e', tag: 'f92672', attr: 'a6e22e', fg: 'f8f8f2' },
      e: { sel: '#49483e', lineHL: '#2f302a', lineNo: '#75715e', cursor: '#f8f8f0' } },
    'monokai-light': { name: 'Monokai Light', dark: false,
      ui: { editor: '#faf8f2', bar: '#eceae5', status: '#e4e1da', side: '#f3f1eb', fg: '#2d2a26', muted: '#6f6a60', line: '#d6d3cc', hover: '#e0ddd5', accent: '#d33682', menu: '#ffffff', dirty: '#b78659' },
      t: { comment: '8a8576', keyword: 'cd347e', string: '6a7900', number: '676bba', type: '2177b5', fn: '217f78', tag: 'cd347e', attr: '217f78', fg: '2d2a26' },
      e: { sel: '#d8ecff', lineHL: '#f0ece3', lineNo: '#8b8578', cursor: '#d33682' } },
    'dracula': { name: 'Dracula', dark: true,
      ui: { editor: '#282a36', bar: '#21222c', status: '#191a21', side: '#21222c', fg: '#f8f8f2', muted: '#8a8fa8', line: '#44475a', hover: '#343746', accent: '#bd93f9', menu: '#343746', dirty: '#f1fa8c' },
      t: { comment: '6272a4', keyword: 'ff79c6', string: 'f1fa8c', number: 'bd93f9', type: '8be9fd', fn: '50fa7b', tag: 'ff79c6', attr: '50fa7b', fg: 'f8f8f2' },
      e: { sel: '#44475a', lineHL: '#2f3140', lineNo: '#6272a4', cursor: '#f8f8f2' } },
    'one-dark': { name: 'One Dark', dark: true,
      ui: { editor: '#282c34', bar: '#21252b', status: '#1e2227', side: '#21252b', fg: '#abb2bf', muted: '#7f848e', line: '#3a3f4b', hover: '#2c313a', accent: '#61afef', menu: '#2c313a', dirty: '#e5c07b' },
      t: { comment: '7f848e', keyword: 'c678dd', string: '98c379', number: 'd19a66', type: 'e5c07b', fn: '61afef', tag: 'e06c75', attr: 'd19a66', fg: 'abb2bf' },
      e: { sel: '#3e4451', lineHL: '#2c313c', lineNo: '#636d83', cursor: '#528bff' } },
    'nord': { name: 'Nord', dark: true,
      ui: { editor: '#2e3440', bar: '#272c36', status: '#242933', side: '#2a303b', fg: '#d8dee9', muted: '#8a93a5', line: '#3b4252', hover: '#3b4252', accent: '#88c0d0', menu: '#3b4252', dirty: '#ebcb8b' },
      t: { comment: '616e88', keyword: '81a1c1', string: 'a3be8c', number: 'b48ead', type: '8fbcbb', fn: '88c0d0', tag: '81a1c1', attr: '8fbcbb', fg: 'd8dee9' },
      e: { sel: '#434c5e', lineHL: '#3b4252', lineNo: '#4c566a', cursor: '#d8dee9' } },
    'solarized-dark': { name: 'Solarized Dark', dark: true,
      ui: { editor: '#002b36', bar: '#00232c', status: '#001e26', side: '#00252f', fg: '#93a1a1', muted: '#657b83', line: '#0d3b47', hover: '#073642', accent: '#268bd2', menu: '#073642', dirty: '#b58900' },
      t: { comment: '586e75', keyword: '859900', string: '2aa198', number: 'd33682', type: 'b58900', fn: '268bd2', tag: '268bd2', attr: '93a1a1', fg: '93a1a1' },
      e: { sel: '#274642', lineHL: '#073642', lineNo: '#586e75', cursor: '#d30102' } },
    'solarized-light': { name: 'Solarized Light', dark: false,
      ui: { editor: '#fdf6e3', bar: '#eee8d5', status: '#e8e1cc', side: '#f5efdc', fg: '#586e75', muted: '#839496', line: '#ddd6c1', hover: '#e6dfca', accent: '#268bd2', menu: '#fdf6e3', dirty: '#b58900' },
      t: { comment: '93a1a1', keyword: '859900', string: '2aa198', number: 'd33682', type: 'b58900', fn: '268bd2', tag: '268bd2', attr: '657b83', fg: '586e75' },
      e: { sel: '#e3dcc6', lineHL: '#f5efdc', lineNo: '#93a1a1', cursor: '#657b83' } },
    'github-light': { name: 'GitHub Light', dark: false,
      ui: { editor: '#ffffff', bar: '#f6f8fa', status: '#f0f2f4', side: '#f6f8fa', fg: '#24292f', muted: '#57606a', line: '#d0d7de', hover: '#eaeef2', accent: '#0969da', menu: '#ffffff', dirty: '#bf8700' },
      t: { comment: '6e7781', keyword: 'cf222e', string: '0a3069', number: '0550ae', type: '953800', fn: '8250df', tag: '116329', attr: '0550ae', fg: '24292f' },
      e: { sel: '#b6e3ff', lineHL: '#f6f8fa', lineNo: '#8c959f', cursor: '#0969da' } }
  };
  const themeOf = id => THEMES[id] || THEMES.monokai;

  // Pitch-black overlay: works on any dark theme, keeps its syntax colours.
  const BLACK_UI = { editor: '#000000', bar: '#0a0a0a', status: '#050505', side: '#070707', line: '#262626', hover: '#1a1a1a', menu: '#161616' };
  const BLACK_E = { lineHL: '#0e0e0e' };
  const useBlack = () => !!prefs.black && themeOf(prefs.theme).dark;
  const monacoThemeName = () => 'ash-' + (THEMES[prefs.theme] ? prefs.theme : 'monokai') + (useBlack() ? '-black' : '');

  function defineThemes() {
    const variants = [];
    for (const [id, th] of Object.entries(THEMES)) {
      variants.push([id, th, th.ui, th.e]);
      if (th.dark) variants.push([id + '-black', th, { ...th.ui, ...BLACK_UI }, { ...th.e, ...BLACK_E }]);
    }
    for (const [id, th, u, e] of variants) {
      const t = th.t;
      monaco.editor.defineTheme('ash-' + id, {
        base: th.dark ? 'vs-dark' : 'vs', inherit: true,
        rules: [
          { token: '', foreground: t.fg },
          { token: 'comment', foreground: t.comment, fontStyle: 'italic' },
          { token: 'keyword', foreground: t.keyword },
          { token: 'operator', foreground: t.keyword },
          { token: 'string', foreground: t.string },
          { token: 'regexp', foreground: t.string },
          { token: 'number', foreground: t.number },
          { token: 'constant', foreground: t.number },
          { token: 'type', foreground: t.type },
          { token: 'type.identifier', foreground: t.type },
          { token: 'predefined', foreground: t.fn },
          { token: 'function', foreground: t.fn },
          { token: 'tag', foreground: t.tag },
          { token: 'metatag', foreground: t.tag },
          { token: 'attribute.name', foreground: t.attr },
          { token: 'attribute.value', foreground: t.string },
          { token: 'variable', foreground: t.fg },
          { token: 'delimiter', foreground: t.fg }
        ],
        colors: {
          'editor.background': u.editor, 'editor.foreground': u.fg,
          'editor.lineHighlightBackground': e.lineHL, 'editor.selectionBackground': e.sel,
          'editorCursor.foreground': e.cursor, 'editorLineNumber.foreground': e.lineNo,
          'editorLineNumber.activeForeground': u.fg,
          'editorIndentGuide.background1': u.line, 'editorIndentGuide.activeBackground1': e.lineNo,
          'editorStickyScroll.background': u.editor, 'editorStickyScrollHover.background': e.lineHL,
          'editorWidget.background': u.menu, 'editorWidget.border': u.line,
          'editorSuggestWidget.background': u.menu, 'editorSuggestWidget.border': u.line,
          'editorSuggestWidget.selectedBackground': u.hover, 'editorHoverWidget.background': u.menu,
          'editorHoverWidget.border': u.line, 'input.background': u.editor, 'focusBorder': u.accent,
          'list.hoverBackground': u.hover, 'list.activeSelectionBackground': u.hover,
          'list.highlightForeground': u.accent, 'minimap.background': u.editor,
          'menu.background': u.menu, 'menu.selectionBackground': u.hover
        }
      });
    }
  }

  function applyThemeUI() {
    const th = themeOf(prefs.theme), vars = {};
    const ui = useBlack() ? { ...th.ui, ...BLACK_UI } : th.ui;
    for (const [k, v] of Object.entries(ui)) vars['--' + k] = v;
    vars['color-scheme'] = th.dark ? 'dark' : 'light';
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    try { localStorage.setItem(UI_KEY, JSON.stringify(vars)); } catch {}
  }

  function toggleLightDark() {
    const th = themeOf(prefs.theme);
    const next = th.dark ? prefs.lastLight : prefs.lastDark;
    setPref('theme', THEMES[next] ? next : (th.dark ? 'monokai-light' : 'monokai'));
  }

  // ---------- Language detection (from Monaco's own registry) ----------
  const extMap = new Map(), nameMap = new Map(), knownLangs = new Set();
  function buildLangMap() {
    for (const l of monaco.languages.getLanguages()) {
      knownLangs.add(l.id);
      for (const e of l.extensions || []) { const k = e.toLowerCase(); if (!extMap.has(k)) extMap.set(k, l.id); }
      for (const f of l.filenames || []) nameMap.set(f.toLowerCase(), l.id);
    }
    extMap.set('.jsp', 'html'); extMap.set('.jspx', 'html'); extMap.set('.txt', 'plaintext'); extMap.set('.log', 'plaintext');
  }
  function langFor(name) {
    const n = String(name || '').toLowerCase();
    if (nameMap.has(n)) return nameMap.get(n);
    const i = n.lastIndexOf('.');
    return (i >= 0 && extMap.get(n.slice(i))) || 'plaintext';
  }

  // ---------- Language services: error checking on/off ----------
  function langDefaults() {
    const L = monaco.languages, out = [];
    const pick = (ns, ...keys) => { if (ns) for (const k of keys) if (ns[k]) out.push([k, ns[k]]); };
    pick(L.typescript || monaco.typescript, 'typescriptDefaults', 'javascriptDefaults');
    pick(L.json || monaco.json, 'jsonDefaults');
    pick(L.css || monaco.css, 'cssDefaults', 'scssDefaults', 'lessDefaults');
    return out;
  }
  function applyDiagnostics() {
    const on = !!prefs.diagnostics;
    for (const [key, d] of langDefaults()) {
      try {
        if (key === 'typescriptDefaults' || key === 'javascriptDefaults') {
          d.setDiagnosticsOptions({ noSemanticValidation: !on || key === 'javascriptDefaults', noSyntaxValidation: !on });
        } else {
          d.setDiagnosticsOptions({ ...(d.diagnosticsOptions || {}), validate: on });
        }
      } catch {}
    }
    if (!on) for (const t of tabs) monaco.editor.setModelMarkers(t.model, 'owner', []);
  }

  // ---------- Preferences → editor ----------
  function editorOptions() {
    return {
      fontSize: prefs.font,
      lineHeight: Math.round(prefs.font * 1.5),
      wordWrap: prefs.wrap ? 'on' : 'off',
      minimap: { enabled: !!prefs.mini, renderCharacters: false, showSlider: 'mouseover', maxColumn: 100 },
      stickyScroll: { enabled: !!prefs.sticky, maxLineCount: 5 },
      lineNumbers: prefs.lineNumbers ? 'on' : 'off',
      folding: !!prefs.folding,
      bracketPairColorization: { enabled: !!prefs.bracketColors },
      guides: { indentation: !!prefs.indentGuides, bracketPairs: prefs.bracketColors ? 'active' : false },
      renderWhitespace: prefs.whitespace ? 'all' : 'selection',
      quickSuggestions: prefs.suggest ? { other: true, comments: false, strings: false } : false,
      suggestOnTriggerCharacters: !!prefs.suggest,
      wordBasedSuggestions: prefs.suggest ? 'currentDocument' : 'off',
      parameterHints: { enabled: !!prefs.paramHints },
      hover: { enabled: !!prefs.hover, delay: 400 },
      autoClosingBrackets: prefs.autoClose ? 'languageDefined' : 'never',
      autoClosingQuotes: prefs.autoClose ? 'languageDefined' : 'never',
      autoSurround: prefs.autoClose ? 'languageDefined' : 'never',
      formatOnPaste: !!prefs.formatPaste
    };
  }

  function applyPrefs() {
    applyThemeUI();
    if (!window.monaco || !ed) return;
    monaco.editor.setTheme(monacoThemeName());
    ed.updateOptions(editorOptions());
    for (const t of tabs) t.model.updateOptions({ tabSize: prefs.tabSize, indentSize: prefs.tabSize });
    applyDiagnostics();
    syncSettingsUI();
    updateStatus();
  }

  function setPref(key, value) {
    prefs[key] = value;
    if (key === 'theme') { if (themeOf(value).dark) prefs.lastDark = value; else prefs.lastLight = value; }
    savePrefs(); applyPrefs();
  }
  function zoom(dir) { setPref('font', Math.max(8, Math.min(40, prefs.font + dir))); }

  // ---------- Settings panel ----------
  function fillSettings() {
    const sel = $('setTheme');
    const opt = (id, th) => { const o = document.createElement('option'); o.value = id; o.textContent = th.name; return o; };
    const gDark = document.createElement('optgroup'); gDark.label = 'Dark';
    const gLight = document.createElement('optgroup'); gLight.label = 'Light';
    for (const [id, th] of Object.entries(THEMES)) (th.dark ? gDark : gLight).append(opt(id, th));
    sel.replaceChildren(gDark, gLight);
    sel.addEventListener('change', () => setPref('theme', sel.value));

    $('setFont').addEventListener('change', e => {
      const v = parseInt(e.target.value, 10);
      setPref('font', Number.isFinite(v) ? Math.max(8, Math.min(40, v)) : DEFAULTS.font);
    });
    $('setTab').addEventListener('change', e => setPref('tabSize', parseInt(e.target.value, 10) || 4));
    document.querySelectorAll('#settings [data-pref]').forEach(cb =>
      cb.addEventListener('change', () => setPref(cb.dataset.pref, cb.checked)));
    $('resetPrefs').addEventListener('click', () => {
      const keepExplorer = prefs.explorer;
      Object.assign(prefs, DEFAULTS, { explorer: keepExplorer });
      savePrefs(); applyPrefs(); toast('Settings reset');
    });
  }
  function syncSettingsUI() {
    $('setTheme').value = THEMES[prefs.theme] ? prefs.theme : 'monokai';
    $('setFont').value = prefs.font;
    $('setTab').value = String(prefs.tabSize);
    document.querySelectorAll('#settings [data-pref]').forEach(cb => { cb.checked = !!prefs[cb.dataset.pref]; });
    const dark = themeOf(prefs.theme).dark;
    const bc = document.querySelector('#settings [data-pref="black"]');
    bc.disabled = !dark;
    $('blackRow').classList.toggle('off', !dark);
    $('blackRow').title = dark ? '' : 'Only for dark themes';
  }

  // ---------- Tabs ----------
  function isBlank(t) { return !!t && !t.path && !t.handle && !t.dirty && t.model.getValueLength() === 0; }

  function addTab({ name, text = '', path = null, handle = null, dirty = false, language = null, view = null }, activate = true) {
    const lang = language && knownLangs.has(language) ? language : langFor(name);
    const model = monaco.editor.createModel(text, lang);
    model.updateOptions({ tabSize: prefs.tabSize, indentSize: prefs.tabSize });
    const t = { id: ++seq, name, path, handle, model, view, savedVersion: model.getAlternativeVersionId(), dirty: false };
    if (dirty) { t.savedVersion = -1; t.dirty = true; }
    model.onDidChangeContent(() => {
      const d = model.getAlternativeVersionId() !== t.savedVersion;
      if (d !== t.dirty) { t.dirty = d; renderTabs(); updateTitle(); saveSession(); }
    });
    tabs.push(t);
    if (activate) switchTo(t); else renderTabs();
    return t;
  }

  function switchTo(t) {
    if (!t) return;
    if (active && active !== t && tabs.includes(active)) active.view = ed.saveViewState();
    active = t;
    ed.setModel(t.model);
    if (t.view) ed.restoreViewState(t.view);
    ed.focus();
    renderTabs(); updateStatus(); updateTitle(); syncLang(); markTreeCurrent(); saveSession();
  }

  function dropTab(t) {
    const i = tabs.indexOf(t);
    if (i < 0) return;
    tabs.splice(i, 1);
    if (active === t) {
      active = null;
      const next = tabs[Math.min(i, tabs.length - 1)];
      if (next) switchTo(next); else newFile();
    }
    t.model.dispose();
    renderTabs(); saveSession();
  }

  function closeTab(t = active) {
    if (!t) return;
    if (t.dirty && !confirm(`"${t.name}" has unsaved changes.\n\nClose without saving?`)) return;
    dropTab(t);
  }

  function cycle(dir) {
    if (tabs.length < 2) return;
    const i = tabs.indexOf(active);
    switchTo(tabs[(i + dir + tabs.length) % tabs.length]);
  }

  function renderTabs() {
    const host = $('tabs'), frag = document.createDocumentFragment();
    for (const t of tabs) {
      const el = document.createElement('div');
      el.className = 'tab' + (t === active ? ' active' : '') + (t.dirty ? ' dirty' : '');
      el.dataset.id = t.id;
      el.title = (t.path || t.name) + (t.dirty ? ' • unsaved' : '');
      el.setAttribute('role', 'tab');
      el.setAttribute('aria-selected', String(t === active));
      const name = document.createElement('span');
      name.className = 'tab-name'; name.textContent = t.name;
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'tab-close'; x.dataset.close = t.id;
      x.setAttribute('aria-label', 'Close ' + t.name);
      el.append(name, x); frag.append(el);
    }
    host.replaceChildren(frag);
    host.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function updateTitle() {
    const title = active ? (active.dirty ? '● ' : '') + active.name + ' — ashPad' : 'ashPad';
    document.title = title;
    $('winTitle').textContent = title;
    if (isTauri) { try { T.window?.getCurrentWindow?.().setTitle(title); } catch {} }
  }

  // ---------- Status bar ----------
  let statusQueued = false;
  function queueStatus() {
    if (statusQueued) return;
    statusQueued = true;
    requestAnimationFrame(() => { statusQueued = false; updateStatus(); });
  }
  function updateStatus() {
    if (!active || !ed) return;
    const p = ed.getPosition();
    if (p) $('pos').textContent = `Ln ${p.lineNumber}, Col ${p.column}`;
    let chars = 0;
    for (const s of ed.getSelections() || []) if (!s.isEmpty()) chars += active.model.getValueLengthInRange(s);
    $('sel').textContent = chars ? `(${chars.toLocaleString()} selected)` : '';
    $('eol').textContent = active.model.getEOL() === '\r\n' ? 'CRLF' : 'LF';
    const o = active.model.getOptions();
    $('indent').textContent = (o.insertSpaces ? 'Spaces: ' : 'Tab Size: ') + o.tabSize;
  }
  function fillLangSelect() {
    const seen = new Set();
    const list = monaco.languages.getLanguages()
      .filter(l => !seen.has(l.id) && seen.add(l.id))
      .map(l => ({ id: l.id, label: (l.aliases && l.aliases[0]) || l.id }))
      .sort((a, b) => a.id === 'plaintext' ? -1 : b.id === 'plaintext' ? 1 : a.label.localeCompare(b.label));
    const sel = $('lang');
    sel.replaceChildren(...list.map(l => { const o = document.createElement('option'); o.value = l.id; o.textContent = l.label; return o; }));
    sel.addEventListener('change', () => {
      if (!active) return;
      monaco.editor.setModelLanguage(active.model, sel.value);
      saveSession(); ed.focus();
    });
  }
  function syncLang() { if (active) $('lang').value = langOf(active.model); }

  // ---------- Files ----------
  function newFile() {
    let n = 1;
    while (tabs.some(t => t.name === `Untitled-${n}`)) n++;
    return addTab({ name: `Untitled-${n}` });
  }

  function openText(name, text, src = {}) {
    const blank = isBlank(active) ? active : null; // Notepad-style: replace an empty untitled tab
    const t = addTab({ name, text, path: src.path || null, handle: src.handle || null });
    if (blank && blank !== t) dropTab(blank);
    return t;
  }

  async function openHandle(h) {
    for (const t of tabs) {
      if (t.handle && await t.handle.isSameEntry(h).catch(() => false)) return switchTo(t);
    }
    const f = await h.getFile();
    openText(f.name, await f.text(), { handle: h });
  }

  async function openPath(p) {
    const existing = tabs.find(t => t.path === p);
    if (existing) return switchTo(existing);
    try { openText(baseName(p), await invoke('read_text_file', { path: p }), { path: p }); }
    catch (e) { fail('Could not open ' + baseName(p), e); }
  }

  async function openFile() {
    if (isTauri) {
      try { const p = await invoke('pick_file'); if (p) await openPath(p); }
      catch (e) { fail('Could not open file', e); }
      return;
    }
    if (window.showOpenFilePicker) {
      try { for (const h of await showOpenFilePicker({ multiple: true })) await openHandle(h); }
      catch (e) { if (e?.name !== 'AbortError') fail('Could not open file', e); }
      return;
    }
    $('fileInput').click();
  }

  async function writeHandle(h, text) { const w = await h.createWritable(); await w.write(text); await w.close(); }

  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function renameTab(t, name) {
    if (t.name === name) return;
    t.name = name;
    monaco.editor.setModelLanguage(t.model, langFor(name));
    if (t === active) syncLang();
  }

  async function save(t = active, as = false) {
    if (!t) return false;
    const version = t.model.getAlternativeVersionId();
    const text = t.model.getValue();
    try {
      if (isTauri) {
        let p = t.path;
        if (as || !p) { p = await invoke('pick_save_file', { suggestedName: t.name }); if (!p) return false; }
        await invoke('write_text_file', { path: p, contents: text });
        t.path = p; renameTab(t, baseName(p));
      } else if (!as && t.handle?.createWritable) {
        await writeHandle(t.handle, text);
      } else if (window.showSaveFilePicker) {
        const h = await showSaveFilePicker({ suggestedName: t.name });
        await writeHandle(h, text);
        t.handle = h; renameTab(t, h.name);
      } else {
        download(t.name, text);
      }
    } catch (e) {
      if (e?.name !== 'AbortError') fail('Could not save', e);
      return false;
    }
    t.savedVersion = version;
    t.dirty = t.model.getAlternativeVersionId() !== version;
    renderTabs(); updateTitle(); saveSession();
    toast('Saved');
    return true;
  }

  // ---------- Explorer (lazy: a folder is read only when expanded) ----------
  // Node: { name, kind: 'dir'|'file', path?, handle?, children: null|[], open }
  let root = null;
  const SKIP_DIRS = new Set(['.git', 'node_modules', '.svn', '.hg', 'target', 'dist', '__pycache__', '.idea', '.vs']);
  const sortNodes = arr => arr.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'dir' ? -1 : 1) ||
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

  const folderNode = p => ({ name: baseName(p), kind: 'dir', path: p, children: null, open: true });

  async function loadChildren(node) {
    if (node.children) return;
    const out = [];
    if (node.path && isTauri) {
      for (const e of await invoke('list_dir', { path: node.path })) {
        out.push({ name: e.name, kind: e.kind === 'directory' ? 'dir' : 'file', path: e.path, children: null, open: false });
      }
    } else if (node.handle) {
      for await (const h of node.handle.values()) {
        out.push({ name: h.name, kind: h.kind === 'directory' ? 'dir' : 'file', handle: h, children: null, open: false });
      }
    }
    node.children = sortNodes(out);
  }

  async function openFolder() {
    try {
      if (isTauri) {
        const p = await invoke('pick_folder');
        if (!p) return;
        root = folderNode(p);
        await loadChildren(root);
      } else if (window.showDirectoryPicker) {
        const h = await showDirectoryPicker({ mode: 'readwrite' });
        root = { name: h.name, kind: 'dir', handle: h, children: null, open: true };
        await loadChildren(root);
      } else {
        toast('Open Folder needs Edge or Chrome'); return;
      }
      root.open = true;
      setPref('explorer', true);
      renderTree();
    } catch (e) { if (e?.name !== 'AbortError') fail('Could not open folder', e); }
  }

  async function reloadDir(n) {
    const wasOpen = new Set((n.children || []).filter(c => c.kind === 'dir' && c.open).map(c => c.name));
    n.children = null;
    await loadChildren(n);
    for (const c of n.children) {
      if (c.kind === 'dir' && wasOpen.has(c.name)) { c.open = true; await reloadDir(c).catch(() => { c.open = false; }); }
    }
  }
  async function refreshFolder() {
    if (!root) return;
    try { await reloadDir(root); } catch (e) { fail('Could not refresh', e); }
    renderTree();
  }

  const nodeIndex = new Map(); let nodeSeq = 0;
  function renderTree() {
    const tree = $('tree');
    $('exTitle').textContent = root ? root.name : 'No folder';
    $('exTitle').title = root?.path || root?.name || '';
    if (!root) { tree.replaceChildren($('exEmpty') || makeEmptyBtn()); return; }
    nodeIndex.clear(); nodeSeq = 0;
    const frag = document.createDocumentFragment();
    const walk = (list, depth) => {
      for (const n of list) {
        if (n.kind === 'dir' && SKIP_DIRS.has(n.name)) continue;
        const id = String(++nodeSeq); nodeIndex.set(id, n);
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'node ' + n.kind; b.dataset.node = id;
        b.style.setProperty('--d', depth);
        b.setAttribute('role', 'treeitem');
        if (n.kind === 'dir') b.setAttribute('aria-expanded', String(n.open));
        b.title = n.path || n.name;
        const tw = document.createElement('span'); tw.className = 'tw';
        tw.textContent = n.kind === 'dir' ? (n.open ? '▾' : '▸') : '';
        const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = n.name;
        b.append(tw, nm); frag.append(b);
        if (n.kind === 'dir' && n.open && n.children) walk(n.children, depth + 1);
      }
    };
    walk(root.children || [], 0);
    if (!frag.childNodes.length) {
      const empty = document.createElement('div'); empty.className = 'node note'; empty.textContent = 'Empty folder';
      frag.append(empty);
    }
    tree.replaceChildren(frag);
    markTreeCurrent();
  }
  function makeEmptyBtn() {
    const b = document.createElement('button');
    b.id = 'exEmpty'; b.type = 'button'; b.className = 'link-btn'; b.textContent = 'Open Folder…';
    return b;
  }

  async function markTreeCurrent() {
    const tree = $('tree');
    tree.querySelectorAll('.node.current').forEach(el => el.classList.remove('current'));
    if (!active || !root) return;
    for (const [id, n] of nodeIndex) {
      if (n.kind !== 'file') continue;
      let same = false;
      if (n.path && active.path) same = n.path === active.path;
      else if (n.handle && active.handle) same = await active.handle.isSameEntry(n.handle).catch(() => false);
      if (same) { tree.querySelector(`[data-node="${id}"]`)?.classList.add('current'); break; }
    }
  }

  async function onTreeClick(e) {
    if (e.target.closest('#exEmpty')) { openFolder(); return; }
    const el = e.target.closest('[data-node]');
    const n = el && nodeIndex.get(el.dataset.node);
    if (!n) return;
    if (n.kind === 'dir') {
      n.open = !n.open;
      if (n.open && !n.children) {
        try { await loadChildren(n); } catch (err) { n.open = false; fail('Could not read folder', err); }
      }
      renderTree();
      $('tree').querySelector(`[data-node]`) && [...$('tree').querySelectorAll('[data-node]')]
        .find(b => nodeIndex.get(b.dataset.node) === n)?.focus();
      return;
    }
    try {
      if (n.path) await openPath(n.path);
      else if (n.handle) await openHandle(n.handle);
    } catch (err) { fail('Could not open ' + n.name, err); }
  }

  function setExplorer(show) {
    $('explorer').hidden = !show;
    $('explorerBtn').setAttribute('aria-pressed', String(show));
    if (prefs.explorer !== show) { prefs.explorer = show; savePrefs(); }
  }

  // ---------- Session (saved on tab changes and when the window hides/closes) ----------
  function saveSession() {
    if (!ready) return;
    try {
      if (active) active.view = ed.saveViewState();
      let used = 0;
      const files = [];
      for (const t of tabs) {
        if (!t.path && t.handle && !t.dirty) continue; // clean browser file: can't be reopened without its handle
        const entry = { name: t.name, path: t.path || null, language: langOf(t.model), dirty: t.dirty, active: t === active, view: t.view || null };
        if (t.dirty || !t.path) {
          const c = t.model.getValue();
          if (used + c.length > MAX_SESSION_CHARS) continue;
          used += c.length; entry.content = c;
        }
        files.push(entry);
      }
      const session = { v: 1, files };
      if (isTauri && root?.path) session.folder = root.path;
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) { console.warn('[ashPad] session save failed', e); }
  }

  function migrateOldSession() {
    const old = readJSON('ashSession', null);
    if (!Array.isArray(old?.files)) return null;
    const files = old.files
      .filter(f => f && typeof f.content === 'string' && (f.dirty || /^Untitled/.test(f.name || '')))
      .map(f => ({ name: f.name || 'Untitled', content: f.content, language: f.language, dirty: !!f.dirty }));
    return { files };
  }

  async function restoreSession() {
    const s = readJSON(SESSION_KEY, null) || migrateOldSession();
    try { OLD_KEYS.forEach(k => localStorage.removeItem(k)); } catch {}
    let toActivate = null;
    for (const f of s?.files || []) {
      try {
        let text = f.content;
        if (text == null && f.path && isTauri) text = await invoke('read_text_file', { path: f.path });
        if (text == null) continue;
        const t = addTab({ name: f.name, text, path: f.path || null, dirty: !!f.dirty, language: f.language, view: f.view }, false);
        if (f.active) toActivate = t;
      } catch (e) { console.warn('[ashPad] skipped', f?.name, e); }
    }
    if (isTauri && s?.folder) {
      try { root = folderNode(s.folder); await loadChildren(root); renderTree(); } catch { root = null; }
    }
    if (toActivate || tabs.length) switchTo(toActivate || tabs[tabs.length - 1]);
  }

  // ---------- Commands ----------
  const runAction = id => { ed.focus(); ed.getAction(id)?.run(); };
  const pops = {};
  const COMMANDS = {
    new: newFile,
    open: openFile,
    folder: openFolder,
    save: () => save(),
    saveas: () => save(active, true),
    close: () => closeTab(),
    find: () => runAction('actions.find'),
    replace: () => runAction('editor.action.startFindReplaceAction'),
    goto: () => runAction('editor.action.gotoLine'),
    format: () => {
      const a = ed.getAction('editor.action.formatDocument');
      if (a && a.isSupported()) { ed.focus(); a.run(); } else toast('No formatter for this language');
    },
    explorer: () => setExplorer($('explorer').hidden),
    settings: () => pops.settings?.(true),
    wrap: () => setPref('wrap', !prefs.wrap),
    theme: toggleLightDark,
    zoomin: () => zoom(1),
    zoomout: () => zoom(-1),
    zoomreset: () => setPref('font', DEFAULTS.font)
  };
  const run = cmd => COMMANDS[cmd]?.();

  // ---------- UI wiring ----------
  function wireUI() {
    // Popovers: the ☰ menu, and Settings (opened from the menu). Only one open at a time.
    const menuBtn = $('menuBtn');
    const popPairs = [['menu', $('menu')], ['settings', $('settings')]];
    const anyOpen = () => popPairs.some(([, p]) => !p.hidden);
    const closeAll = except => {
      popPairs.forEach(([k, p]) => { if (k !== except) p.hidden = true; });
      menuBtn.setAttribute('aria-expanded', String(anyOpen()));
    };
    for (const [key, pop] of popPairs) {
      pops[key] = open => {
        closeAll(key);
        pop.hidden = !open;
        menuBtn.setAttribute('aria-expanded', String(anyOpen()));
        if (open && key === 'settings') { syncSettingsUI(); $('setTheme').focus(); }
      };
    }
    menuBtn.addEventListener('click', () => { if (anyOpen()) closeAll(); else pops.menu(true); });
    $('menu').addEventListener('click', e => {
      const b = e.target.closest('[data-cmd]');
      if (!b) return;
      closeAll(); run(b.dataset.cmd);
    });
    document.addEventListener('pointerdown', e => { if (!e.target.closest('.pop-wrap')) closeAll(); }, true);

    $('newBtn').addEventListener('click', newFile);
    $('themeBtn').addEventListener('click', toggleLightDark);
    $('explorerBtn').addEventListener('click', COMMANDS.explorer);
    $('exOpen').addEventListener('click', openFolder);
    $('exRefresh').addEventListener('click', refreshFolder);
    $('tree').addEventListener('click', onTreeClick);

    const tabHost = $('tabs');
    const tabById = el => tabs.find(t => String(t.id) === el?.dataset.id || String(t.id) === el?.dataset.close);
    tabHost.addEventListener('click', e => {
      const x = e.target.closest('[data-close]');
      if (x) { closeTab(tabById(x)); return; }
      const el = e.target.closest('.tab');
      if (el) switchTo(tabById(el));
    });
    tabHost.addEventListener('auxclick', e => { if (e.button === 1) { const el = e.target.closest('.tab'); if (el) closeTab(tabById(el)); } });
    tabHost.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
    tabHost.addEventListener('wheel', e => { if (!e.ctrlKey && e.deltaY) { tabHost.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    document.querySelector('.tabbar').addEventListener('dblclick', e => { if (!e.target.closest('.tab,button')) newFile(); });

    $('fileInput').addEventListener('change', async e => {
      for (const f of e.target.files) openText(f.name, await f.text());
      e.target.value = '';
    });

    // Keyboard shortcuts (capture phase so they win over the browser where allowed).
    let chordK = 0;
    window.addEventListener('keydown', e => {
      const ctrl = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase(), c = e.code;
      let cmd = null, act = null;
      if (e.key === 'Escape' && anyOpen()) { closeAll(); ed?.focus(); e.preventDefault(); return; }
      if (e.key === 'F1') { e.preventDefault(); return; }
      if (ctrl && !e.altKey) {
        if (k === 'k' && !e.shiftKey) { chordK = Date.now(); e.preventDefault(); e.stopPropagation(); return; }
        const inChord = Date.now() - chordK < 1500; chordK = 0;
        if (inChord && k === 'o') cmd = 'folder';
        else if (k === 'n' && !e.shiftKey) cmd = 'new';
        else if (k === 'o') cmd = 'open';
        else if (k === 's') cmd = e.shiftKey ? 'saveas' : 'save';
        else if (k === 'w') cmd = 'close';
        else if (k === 'b') cmd = 'explorer';
        else if (k === ',') cmd = 'settings';
        else if (k === 'p') act = () => {}; // swallow browser print
        else if (k === 'tab') act = () => cycle(e.shiftKey ? -1 : 1);
        else if (k === 'pagedown') act = () => cycle(1);
        else if (k === 'pageup') act = () => cycle(-1);
        else if (k === '=' || k === '+' || c === 'Equal' || c === 'NumpadAdd') cmd = 'zoomin';
        else if (k === '-' || k === '_' || c === 'Minus' || c === 'NumpadSubtract') cmd = 'zoomout';
        else if (k === '0' || c === 'Digit0' || c === 'Numpad0') cmd = 'zoomreset';
      } else if (e.altKey && !ctrl && !e.shiftKey && k === 'z') cmd = 'wrap';
      if (!cmd && !act) return;
      e.preventDefault(); e.stopPropagation();
      cmd ? run(cmd) : act();
    }, true);

    // Ctrl + wheel = editor zoom (never page zoom).
    window.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopPropagation();
      zoom(e.deltaY < 0 ? 1 : -1);
    }, { passive: false, capture: true });

    // Drag & drop files (browser). Tauri delivers drops through its own event.
    document.addEventListener('dragover', e => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy';
    }, true);
    document.addEventListener('drop', e => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault(); e.stopPropagation();
      const items = [...e.dataTransfer.items].filter(i => i.kind === 'file');
      const handles = items.map(i => i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null));
      const files = items.map(i => i.getAsFile());
      Promise.all(handles).then(async hs => {
        for (let i = 0; i < items.length; i++) {
          try {
            if (hs[i]?.kind === 'file') await openHandle(hs[i]);
            else if (hs[i]?.kind === 'directory') {
              root = { name: hs[i].name, kind: 'dir', handle: hs[i], children: null, open: true };
              await loadChildren(root); setExplorer(true); renderTree();
            }
            else if (files[i] && !hs[i]) openText(files[i].name, await files[i].text());
          } catch (err) { fail('Could not open dropped item', err); }
        }
      });
    }, true);

    // Session safety: capture unsaved text whenever the window hides or closes.
    window.addEventListener('beforeunload', saveSession);
    window.addEventListener('pagehide', saveSession);
    window.addEventListener('blur', saveSession);
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveSession(); });
  }

  async function wireTauri() {
    if (!isTauri) return;
    // Window buttons in the title bar (the window has no native frame).
    const win = T.window?.getCurrentWindow?.();
    if (win) {
      $('winCtl').hidden = false;
      const maxBtn = $('winMax');
      const ICON_MAX = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1"/></svg>';
      const ICON_RESTORE = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="5.5" width="7" height="7" rx="1"/><path d="M5.5 5.5V4.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1"/></svg>';
      let lastMax = null;
      const syncMax = async () => {
        const max = await win.isMaximized().catch(() => false);
        if (max === lastMax) return;
        lastMax = max;
        maxBtn.innerHTML = max ? ICON_RESTORE : ICON_MAX;
        maxBtn.title = max ? 'Restore' : 'Maximize';
        maxBtn.setAttribute('aria-label', maxBtn.title);
        document.body.classList.toggle('maximized', max);
      };
      let resizeTimer = 0;
      win.onResized?.(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(syncMax, 80); });
      syncMax();

      $('winMin').addEventListener('click', () => win.minimize().catch(() => {}));
      maxBtn.addEventListener('click', async () => {
        if (await win.isFullscreen().catch(() => false)) await win.setFullscreen(false).catch(() => {});
        else await win.toggleMaximize().catch(() => {});
        syncMax();
      });
      $('winClose').addEventListener('click', () => { saveSession(); win.close().catch(() => {}); });

      // F11 = full screen on/off (hides the taskbar).
      window.addEventListener('keydown', async e => {
        if (e.key !== 'F11') return;
        e.preventDefault();
        const full = await win.isFullscreen().catch(() => false);
        await win.setFullscreen(!full).catch(() => {});
        document.body.classList.toggle('fullscreen', !full);
      });
    }
    const openPaths = async paths => {
      for (const p of paths || []) {
        let dir = false;
        try { dir = await invoke('is_dir', { path: p }); } catch {}
        if (!dir) { await openPath(p); continue; }
        try { root = folderNode(p); await loadChildren(root); setExplorer(true); renderTree(); saveSession(); }
        catch (e) { root = null; fail('Could not open folder', e); }
      }
    };
    try { await openPaths(await invoke('get_launch_paths')); } catch {}
    try { await T.event?.listen('ashpad-open-paths', e => openPaths(e.payload?.paths)); } catch {}
    try { await T.event?.listen('tauri://drag-drop', e => openPaths(e.payload?.paths)); } catch {}
    try { T.window?.getCurrentWindow?.().onCloseRequested?.(() => saveSession()); } catch {}
  }

  // ---------- Boot ----------
  async function init() {
    buildLangMap();
    defineThemes();
    try { monaco.editor.addKeybindingRule?.({ keybinding: monaco.KeyCode.F1, command: null }); } catch {}

    $('editor').replaceChildren();
    ed = monaco.editor.create($('editor'), Object.assign({
      model: null,
      automaticLayout: true,
      theme: monacoThemeName(),
      fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, "Courier New", monospace',
      lineNumbersMinChars: 3,
      glyphMargin: false,
      showFoldingControls: 'mouseover',
      renderLineHighlight: 'line',
      scrollBeyondLastLine: false,
      smoothScrolling: false,
      cursorBlinking: 'smooth',
      padding: { top: 6, bottom: 6 },
      codeLens: false,
      inlineSuggest: { enabled: false },
      'semanticHighlighting.enabled': false,
      unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false, nonBasicASCII: false },
      dropIntoEditor: { enabled: false },
      fixedOverflowWidgets: true
    }, editorOptions()));
    ed.onDidChangeCursorSelection(queueStatus);
    ed.onDidChangeModelOptions?.(queueStatus);

    fillLangSelect();
    fillSettings();
    wireUI();
    setExplorer(!!prefs.explorer);
    renderTree();
    applyPrefs();

    await restoreSession();
    await wireTauri();
    if (!tabs.length) newFile();
    ready = true;
    saveSession();
  }

  applyThemeUI();
  const showLoadError = err => {
    console.error('[ashPad] Monaco failed to load', err);
    $('editor').innerHTML = '<div class="loading">Could not load ./vendor/monaco/vs — check that the Monaco folder is there.</div>';
  };
  if (typeof require === 'undefined') { showLoadError('loader.js missing'); return; }
  require.config({ paths: { vs: './vendor/monaco/vs' } });
  require(['vs/editor/editor.main'], () => { init().catch(showLoadError); }, showLoadError);
})();
