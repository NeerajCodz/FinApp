import { widgetTooltipScript } from './tooltip';

/**
 * Browser runtime shared by every widget document. Plain JavaScript in a string (no
 * template interpolation) that expects these globals from the shell:
 *
 * - `KIT`   the instantiated kit (see kit.ts),
 * - `VIEWS` map of widget id → render(data, kit) → HTML string (the widget plus any `views`),
 * - `WIDGET` `{ id, title }`, and `EMPTY` the widget's empty data (used when a result is null).
 *
 * It talks to the host through the MCP Apps bridge (JSON-RPC over postMessage: ui/initialize,
 * ui/notifications/tool-result, host-context-changed, tools/call, ui/message, size-changed) and
 * falls back to the ChatGPT Apps SDK globals (window.openai.toolOutput / toolResponseMetadata /
 * theme / callTool).
 * Rendered HTML only ever contains kit-escaped strings; tooltips and flashes use textContent.
 */
export const widgetRuntime = String.raw`
(function () {
  'use strict';
  var root = document.getElementById('app');
  var state = { data: undefined, view: WIDGET.id, error: null };

  // ---------- Host bridge ----------
  var nextId = 1, waiting = new Map(), bridgeReady = false, hostResult = false;
  var protocolVersion = '2026-01-26';
  var parent = window.parent;
  function post(message) { parent.postMessage(message, '*'); }
  function request(method, params) {
    return new Promise(function (resolve, reject) {
      var id = nextId++;
      var timeout = setTimeout(function () {
        waiting.delete(id);
        reject(new Error('The host did not respond.'));
      }, 30000);
      waiting.set(id, { resolve: resolve, reject: reject, timeout: timeout });
      post({ jsonrpc: '2.0', id: id, method: method, params: params });
    });
  }
  function notify(method, params) { post({ jsonrpc: '2.0', method: method, params: params || {} }); }
  var appearance = null;
  function isHex(color, length) {
    return typeof color === 'string' && color.length === length && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color);
  }
  function readPalette(palette) {
    if (!palette || typeof palette !== 'object') return null;
    var accent = palette.accent, ink = palette.ink, soft = palette.soft;
    if (!isHex(accent, 7) || !isHex(ink, 7) || !isHex(soft, 9)) return null;
    return { accent: accent, ink: ink, soft: soft };
  }
  function paintAccent() {
    if (!appearance) return;
    var html = document.documentElement;
    var palette = html.getAttribute('data-theme') === 'dark' ? appearance.dark : appearance.light;
    html.style.setProperty('--accent', palette.accent);
    html.style.setProperty('--accent-ink', palette.ink);
    html.style.setProperty('--accent-soft', palette.soft);
  }
  function applyAppearance(meta) {
    var value = meta && meta.finappAppearance;
    if (!value || typeof value !== 'object') return;
    var light = readPalette(value.light), dark = readPalette(value.dark);
    if (!light || !dark) return;
    appearance = { light: light, dark: dark };
    paintAccent();
  }
  function applyTheme(theme) {
    if (theme !== 'light' && theme !== 'dark') return;
    document.documentElement.setAttribute('data-theme', theme);
    paintAccent();
  }
  function applyContext(context) { if (context && context.theme) applyTheme(context.theme); }
  function unwrap(content) { return content && typeof content === 'object' && 'data' in content ? content.data : content; }
  // Resolve private, result-relative slots without ever mutating the host's model-visible object.
  function withAvatars(data, media) {
    if (!data || typeof data !== 'object' || !media ||
        !Array.isArray(media.images) || media.images.length > 128 ||
        !Array.isArray(media.placements) || media.placements.length > 512) return data;
    var copies = new WeakMap();
    function copy(node) {
      var edited = copies.get(node);
      if (!edited) {
        edited = Array.isArray(node) ? node.slice() : Object.assign(Object.create(null), node);
        copies.set(node, edited);
      }
      return edited;
    }
    for (var i = 0; i < media.placements.length; i++) {
      var entry = media.placements[i];
      if (!Array.isArray(entry) || entry.length !== 3) continue;
      var path = entry[0], slot = entry[1], index = entry[2];
      if (!Array.isArray(path) || path.length > 6 || !Number.isInteger(index) ||
          index < 0 || index >= media.images.length ||
          typeof slot !== 'string' || !/^(?:avatar|(?:sender|actor|from|to|payer)Avatar)$/.test(slot)) continue;
      var image = media.images[index];
      if (typeof image !== 'string' || image.length > 90 * 1024 ||
          !/^data:image\/(?:png|jpeg|webp);base64,/.test(image)) continue;
      var original = data, target = copy(data);
      for (var j = 0; j < path.length; j++) {
        var step = path[j];
        var valid = Array.isArray(original)
          ? Number.isInteger(step) && step >= 0 && step < original.length
          : typeof step === 'string' && /^[a-zA-Z][a-zA-Z0-9]*$/.test(step) &&
            step !== 'constructor' && step !== 'prototype';
        if (!valid || !Object.prototype.hasOwnProperty.call(original, step)) break;
        var child = original[step];
        if (!child || typeof child !== 'object') break;
        var edited = copy(child);
        target[step] = edited;
        original = child;
        target = edited;
      }
      if (j !== path.length || Array.isArray(original)) continue;
      target[slot + 'DataUri'] = image;
      // The legacy expense, balance and list renderers already pass avatarUrl through the
      // inline-only avatar kit. Give those views the same validated render-local bytes.
      if (slot === 'avatar') target.avatarUrl = image;
    }
    return copies.get(data) || data;
  }
  function textOf(result) {
    var blocks = (result && result.content) || [];
    for (var i = 0; i < blocks.length; i++) if (blocks[i] && blocks[i].type === 'text') return blocks[i].text;
    return '';
  }
  function receive(result, fallbackMeta) {
    if (!result) return;
    if (!result.isError) {
      var meta = result._meta;
      applyAppearance(meta && meta.finappAppearance !== undefined ? meta : fallbackMeta);
    }
    var content = unwrap(result.structuredContent);
    var metadata = result._meta || {};
    if (result.isError) {
      state.error = textOf(result) || 'The request failed.';
      state.data = undefined;
    } else if (content !== undefined) {
      state.error = null;
      state.data = withAvatars(content,
        metadata.finappAvatars || (fallbackMeta && fallbackMeta.finappAvatars));
      if (WIDGET.isPreview && content) {
        state.data = {
          title: content.title,
          html: metadata.finappWidgetPreview || (fallbackMeta && fallbackMeta.finappWidgetPreview)
        };
      }
      state.view = WIDGET.id;
    } else return;
    render();
  }
  function onMessage(event) {
    if (event.source !== parent) return;
    var message = event.data;
    if (!message || message.jsonrpc !== '2.0') return;
    if (message.id !== undefined && message.id !== null) {
      if (message.method) {
        if (message.method === 'ui/resource-teardown') {
          post({ jsonrpc: '2.0', id: message.id, result: {} });
          bridgeReady = false;
          window.removeEventListener('message', onMessage);
          if (resizeObserver) resizeObserver.disconnect();
          waiting.forEach(function (entry) {
            clearTimeout(entry.timeout);
            entry.reject(new Error('The widget has closed.'));
          });
          waiting.clear();
        } else {
          post({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
        }
        return;
      }
      var entry = waiting.get(message.id);
      if (!entry) return;
      waiting.delete(message.id);
      clearTimeout(entry.timeout);
      if (message.error) entry.reject(new Error(message.error.message || 'Request failed.'));
      else entry.resolve(message.result);
      return;
    }
    if (message.method === 'ui/notifications/tool-result') {
      if (message.params && (message.params.isError || message.params.structuredContent !== undefined)) hostResult = true;
      receive(message.params);
    } else if (message.method === 'ui/notifications/host-context-changed') {
      applyContext(message.params);
    } else if (message.method === 'ui/notifications/tool-cancelled') {
      receive({ isError: true, content: [{ type: 'text', text: 'The request was cancelled.' }] });
    }
  }
  window.addEventListener('message', onMessage);
  function callTool(name, args) {
    var call = bridgeReady
      ? request('tools/call', { name: name, arguments: args })
      : window.openai && window.openai.callTool
        ? Promise.resolve(window.openai.callTool(name, args))
        : Promise.reject(new Error('This client cannot run actions from the widget. Ask in chat instead.'));
    return call.then(function (result) {
      if (result && result.isError) throw new Error(textOf(result) || 'The action failed.');
      if (result) applyAppearance(result._meta);
      return withAvatars(
        unwrap(result && result.structuredContent),
        result && result._meta && result._meta.finappAvatars
      );
    });
  }
  function sendMessage(text) {
    if (bridgeReady) return request('ui/message', { role: 'user', content: [{ type: 'text', text: text }] })
      .then(function (result) {
        if (result && result.isError) throw new Error('The host declined the follow-up message.');
      });
    if (window.openai && window.openai.sendFollowUpMessage) return Promise.resolve(window.openai.sendFollowUpMessage({ prompt: text }));
    return Promise.reject(new Error('This client cannot send messages from the widget.'));
  }
  var lastHeight = 0, lastWidth = 0;
  function reportSize() {
    if (!bridgeReady) return;
    var bounds = root.getBoundingClientRect();
    var height = Math.ceil(bounds.height);
    var width = Math.ceil(bounds.width);
    if (height === lastHeight && width === lastWidth) return;
    lastHeight = height;
    lastWidth = width;
    notify('ui/notifications/size-changed', { width: width, height: height });
  }
  var resizeObserver;
  if (window.ResizeObserver) {
    resizeObserver = new ResizeObserver(reportSize);
    resizeObserver.observe(root);
  }

  // ---------- Rendering ----------
  function noticeHtml(text) { return '<div class="w">' + KIT.notice(text, 'expense') + '</div>'; }
  function loadingHtml() {
    return '<div class="w" aria-busy="true"><div class="skeleton" style="width:40%"></div><div class="card">' +
      '<div class="skeleton" style="width:70%;margin:6px 0"></div><div class="skeleton" style="width:55%;margin:12px 0 6px"></div></div></div>';
  }
  function draw(view, data) {
    var fn = VIEWS[view];
    if (!fn) throw new Error('Unknown view');
    return fn(data === null || data === undefined ? EMPTY : data, KIT);
  }
  function render() {
    hideTip();
    if (state.error && state.data === undefined) { root.innerHTML = noticeHtml(state.error); reportSize(); return; }
    if (state.data === undefined) { root.innerHTML = loadingHtml(); reportSize(); return; }
    try { root.innerHTML = draw(state.view, state.data); }
    catch (error) { root.innerHTML = noticeHtml('Could not display this result. The full details are in the chat.'); }
    reportSize();
  }

  // ---------- Tooltips ----------
  function hideTip() { if (window.__faHideTip) window.__faHideTip(); }
  /*__WIDGET_TOOLTIP__*/

  // ---------- Actions ----------
  function flash(from, text, tone) {
    var scope = from.closest('.w') || root;
    var area = from.parentNode && from.parentNode.nextElementSibling && from.parentNode.nextElementSibling.hasAttribute('data-flash')
      ? from.parentNode.nextElementSibling : scope.querySelector('[data-flash]');
    if (!area) { area = document.createElement('div'); area.setAttribute('data-flash', ''); scope.appendChild(area); }
    area.innerHTML = KIT.notice(text, tone === 'error' ? 'expense' : 'income');
    reportSize();
  }
  function digits(currency) {
    try { return new Intl.NumberFormat('en', { style: 'currency', currency: currency }).resolvedOptions().maximumFractionDigits; }
    catch (e) { return 2; }
  }
  function toMinor(text, currency) {
    var d = digits(currency);
    var clean = String(text).replace(/[,\s]/g, '');
    if (!/^\d+(\.\d+)?$/.test(clean)) return null;
    var parts = clean.split('.');
    var frac = parts[1] || '';
    if (frac.length > d) return null;
    while (frac.length < d) frac += '0';
    var joined = (parts[0] + frac).replace(/^0+(?=\d)/, '');
    return joined === '0' || joined === '' ? null : joined;
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return ((Math.random() * 16) | 0).toString(16); });
  }
  function parse(text, fallback) { try { return text ? JSON.parse(text) : fallback; } catch (e) { return fallback; } }
  function fieldValue(form, name) {
    var el = form.querySelector('[name="' + name + '"]:checked') || form.querySelector('[name="' + name + '"]');
    if (!el) return '';
    if (el.type === 'radio' && !el.checked) return '';
    return el.value;
  }
  function interpolate(template, values) {
    return String(template).replace(/\{(\w+)\}/g, function (_, key) { return values[key] === undefined ? '' : String(values[key]); });
  }
  function collect(button) {
    var args = parse(button.getAttribute('data-args'), {});
    var raw = {};
    Object.keys(args).forEach(function (key) { raw[key] = args[key]; });
    var spec = button.getAttribute('data-fields');
    var form = button.closest('form') || button.closest('.w') || root;
    var currency = button.getAttribute('data-currency') || args.currency;
    if (spec) spec.split(',').forEach(function (part) {
      var bits = part.trim().split(':');
      var name = bits[0], kind = bits[1] || '';
      var optional = /\?$/.test(name);
      name = name.replace(/\?$/, '');
      var value = String(fieldValue(form, name) || '').trim();
      if (!value) { if (optional) return; throw new Error('Please fill in ' + name + '.'); }
      if (kind === 'json') {
        var obj = parse(value, null);
        if (!obj) throw new Error('Choose an option.');
        Object.keys(obj).forEach(function (key) { if (key.charAt(0) === '_') raw[key.slice(1)] = obj[key]; else { args[key] = obj[key]; raw[key] = obj[key]; } });
        return;
      }
      raw[name] = value;
      if (kind === 'minor') {
        var minor = toMinor(value, currency);
        if (!minor) throw new Error('Enter a positive amount with at most ' + digits(currency) + ' decimals.');
        args[name] = minor;
      } else args[name] = value;
    });
    if (button.hasAttribute('data-mutation')) args.clientMutationId = uuid();
    return { args: args, raw: raw };
  }
  function okText(button, result, raw) {
    var spec = button.getAttribute('data-ok');
    if (!spec) return null;
    var map = spec.charAt(0) === '{' ? parse(spec, null) : null;
    var template = map ? (result && map[result.status]) || map['*'] : spec;
    return template ? interpolate(template, raw) : null;
  }
  root.addEventListener('click', function (event) {
    var button = event.target && event.target.closest ? event.target.closest('button') : null;
    if (!button || button.disabled || button.closest('[data-widget-preview]')) return;
    var prompt = button.getAttribute('data-prompt');
    if (prompt) { sendMessage(prompt).catch(function (error) { flash(button, error.message, 'error'); }); return; }
    var tool = button.getAttribute('data-call');
    if (!tool) return;
    var input;
    try { input = collect(button); } catch (error) { flash(button, error.message, 'error'); return; }
    button.disabled = true;
    callTool(tool, input.args).then(function (result) {
      var view = button.getAttribute('data-view');
      var into = button.getAttribute('data-into');
      if (view && into) {
        var target = document.getElementById(into);
        if (target) target.innerHTML = draw(view, result);
      } else if (view) { state.data = result; state.view = view; render(); return; }
      var text = okText(button, result, input.raw);
      if (text) flash(button, text, 'ok');
      var say = button.getAttribute('data-say');
      if (say) sendMessage(interpolate(say, input.raw)).catch(function () {});
      if (button.hasAttribute('data-mutation')) button.setAttribute('data-done', '');
      else button.disabled = false;
      reportSize();
    }).catch(function (error) { button.disabled = false; flash(button, error.message || String(error), 'error'); });
  });
  root.addEventListener('submit', function (event) { event.preventDefault(); });
  root.addEventListener('change', function (event) {
    var input = event.target;
    if (!input || !input.getAttribute) return;
    var fill = parse(input.getAttribute('data-fill'), null);
    if (!fill || !input.checked) return;
    var form = input.closest('form') || root;
    Object.keys(fill).forEach(function (name) {
      var el = form.querySelector('[name="' + name + '"]');
      if (el) el.value = fill[name];
    });
  });

  // ---------- Boot ----------
  var openaiResult, openaiOutput, openaiMetadata;
  function receiveOpenAI(globals) {
    if (!bridgeReady) applyTheme(globals.theme);
    if (hostResult) return;
    if (globals.toolResponseMetadata !== undefined) openaiMetadata = globals.toolResponseMetadata;
    if (globals.toolOutput !== undefined) openaiOutput = globals.toolOutput;
    var meta = openaiMetadata;
    var result = meta && (meta.mcp_tool_result || meta.call_tool_result);
    var hasNewResult = result && result !== openaiResult;
    if (hasNewResult) openaiResult = result;
    if (hasNewResult || globals.toolOutput !== undefined || globals.toolResponseMetadata !== undefined) {
      receive(result || { structuredContent: openaiOutput ?? undefined }, meta);
    }
  }
  var theme = document.documentElement.getAttribute('data-theme');
  if (theme !== 'light' && theme !== 'dark') {
    applyTheme(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }
  if (window.__FINAPP_SAMPLE__ !== undefined) state.data = window.__FINAPP_SAMPLE__;
  render();
  if (window.openai) receiveOpenAI(window.openai);
  window.addEventListener('openai:set_globals', function (event) {
    receiveOpenAI((event.detail && event.detail.globals) || {});
  });
  if (parent === window) return;
  request('ui/initialize', {
    protocolVersion: protocolVersion,
    appInfo: { name: 'finapp-' + WIDGET.id, version: '1.0.0' },
    appCapabilities: { availableDisplayModes: ['inline'] }
  }).then(function (result) {
    if (!result || result.protocolVersion !== protocolVersion) return;
    bridgeReady = true;
    applyContext(result.hostContext);
    notify('ui/notifications/initialized', {});
    reportSize();
  }).catch(function () { /* Not an MCP Apps host; the openai globals path (if any) is used. */ });
})();
`.replace('/*__WIDGET_TOOLTIP__*/', () => widgetTooltipScript);
