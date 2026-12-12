/*
 * Nexzo Reservas: booking button for restaurant websites.
 * Any link with data-nexzo-booking="<embed url>" opens the booking form in a pop-up.
 * Links that also have data-nexzo-auto take their text and style from the restaurant's
 * dashboard, so changes there show up on the website without editing its code.
 * Without this script (or with Ctrl/Cmd-click) the link just opens the booking page.
 */
(function () {
  if (window.__nexzoBooking) return;
  window.__nexzoBooking = true;

  var overlay = null;
  var lastFocus = null;
  var configs = {}; // embed url -> promise of { label, css, popup }

  function configFor(embedUrl) {
    if (!configs[embedUrl]) {
      var api = embedUrl.replace(/\/embed\/([^/?#]+).*$/, '/api/widget/$1');
      configs[embedUrl] = window.fetch ? fetch(api).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }) : Promise.resolve(null);
    }
    return configs[embedUrl];
  }

  // Fetch each button's saved look up front, so the first click already shows it.
  // Only buttons marked data-nexzo-auto take the saved text and style; others keep the site's own design.
  function applySaved() {
    var links = document.querySelectorAll('[data-nexzo-booking]');
    Array.prototype.forEach.call(links, function (link) {
      configFor(link.getAttribute('data-nexzo-booking')).then(function (cfg) {
        if (!cfg || !link.hasAttribute('data-nexzo-auto')) return;
        link.style.cssText = cfg.css;
        link.textContent = cfg.label;
      });
    });
  }

  function onKey(event) {
    if (event.key === 'Escape') close();
  }

  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.documentElement.style.overflow = '';
    document.removeEventListener('keydown', onKey);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function open(url, label, popup) {
    if (overlay) return;
    popup = popup || { background: '#ffffff', radius: '14px', ink: '#202127', close: '#f1f2f6' };
    lastFocus = document.activeElement;
    var small = window.matchMedia('(max-width: 600px)').matches;

    overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', label || 'Reservar mesa');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(5,5,5,.62);padding:' + (small ? '0' : '24px') + ';overscroll-behavior:contain';

    var box = document.createElement('div');
    box.style.cssText = 'position:relative;width:100%;background:' + popup.background + ';overflow:hidden;' +
      (small ? 'height:100%;' : 'max-width:560px;height:min(760px,100%);border-radius:' + popup.radius + ';box-shadow:0 24px 70px rgba(0,0,0,.35);');

    var frame = document.createElement('iframe');
    frame.src = url;
    frame.title = label || 'Reservar mesa';
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0';

    var button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', 'Fechar');
    button.textContent = '×';
    button.style.cssText = 'position:absolute;top:10px;right:10px;width:40px;height:40px;border:0;border-radius:50%;' +
      'background:' + popup.close + ';color:' + popup.ink + ';font:400 26px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation';
    button.addEventListener('click', close);

    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) close();
    });

    box.appendChild(frame);
    box.appendChild(button);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    document.documentElement.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    button.focus();
  }

  document.addEventListener('click', function (event) {
    var link = event.target && event.target.closest ? event.target.closest('[data-nexzo-booking]') : null;
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    var embedUrl = link.getAttribute('data-nexzo-booking');
    var label = (link.textContent || '').trim();
    // Open straight away; use the saved pop-up look if it has already arrived.
    var settled = false, saved = null;
    configFor(embedUrl).then(function (cfg) { settled = true; saved = cfg && cfg.popup; });
    setTimeout(function () { open(embedUrl, label, settled ? saved : null); }, 0);
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applySaved);
  else applySaved();
})();
