/*!
 * kimco-crm.js — conecta un formulario existente del sitio de Kimco con el CRM.
 *
 * Uso (sin modificar el formulario actual, solo agregar atributos y el script):
 *
 *   <form data-kimco-crm data-kimco-key="CLAVE_DEL_SITIO"> ...campos actuales... </form>
 *   <script src="https://api.kimco.cl/web/kimco-crm.js" defer></script>
 *
 * Atributos opcionales del <form>:
 *   data-kimco-api="https://api.kimco.cl/api/public/leads"  URL del CRM (por defecto, el mismo servidor del script)
 *   data-kimco-redirect="/gracias.html"                      página a la que ir después de enviar
 *   data-kimco-subject="Cotización"                          asunto fijo (p. ej. formularios por producto)
 *
 * Reconoce los nombres de campo habituales en español e inglés (nombre/name, correo/email,
 * telefono/phone, empresa/company, asunto/subject, mensaje/message). Cualquier otro campo con
 * valor (producto, región, cantidad…) se agrega al mensaje para no perder información.
 *
 * Eventos para personalizar: el formulario emite "kimco:sent" y "kimco:error" (detail = respuesta).
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var defaultApi = script && script.src ? new URL('/api/public/leads', script.src).href : '/api/public/leads';

  var ALIASES = {
    name: ['name', 'nombre', 'nombres', 'fullname', 'full_name', 'nombre_completo', 'your-name'],
    email: ['email', 'correo', 'mail', 'e-mail', 'correo_electronico', 'your-email'],
    phone: ['phone', 'telefono', 'teléfono', 'fono', 'celular', 'movil', 'móvil', 'tel', 'whatsapp', 'your-phone'],
    company: ['company', 'empresa', 'razon_social', 'razón_social', 'compania', 'compañia', 'organizacion'],
    subject: ['subject', 'asunto', 'motivo', 'tema', 'your-subject'],
    message: ['message', 'mensaje', 'comentario', 'comentarios', 'consulta', 'detalle', 'your-message'],
  };
  var LAST_NAME = ['apellido', 'apellidos', 'lastname', 'last_name'];
  var HONEYPOT = 'kimco_hp';
  var IGNORE = /^(_|g-recaptcha|cf-turnstile|csrf|token|submit)/i;

  var STYLE =
    '.kimco-crm-msg{margin-top:12px;padding:10px 14px;border-radius:8px;font:14px/1.4 system-ui,sans-serif;display:none}' +
    '.kimco-crm-msg.ok{display:block;background:#dcfce7;color:#15803d}' +
    '.kimco-crm-msg.err{display:block;background:#fee2e2;color:#b91c1c}' +
    '.kimco-crm-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}';

  function norm(s) {
    return String(s || '').trim().toLowerCase().replace(/\[\]$/, '');
  }

  function canonical(fieldName) {
    var n = norm(fieldName);
    for (var key in ALIASES) if (ALIASES[key].indexOf(n) !== -1) return key;
    if (LAST_NAME.indexOf(n) !== -1) return 'lastName';
    return null;
  }

  function label(form, name) {
    var el = form.querySelector('[name="' + name.replace(/"/g, '\\"') + '"]');
    var lab = el && el.id ? form.querySelector('label[for="' + el.id + '"]') : null;
    var text = (lab && lab.textContent) || (el && el.getAttribute('placeholder')) || name;
    return text.replace(/\s*\*\s*$/, '').trim();
  }

  function collect(form) {
    var data = { name: '', email: '', phone: '', company: '', subject: '', message: '' };
    var lastName = '';
    var extras = [];
    var fd = new FormData(form);

    fd.forEach(function (value, key) {
      if (typeof value !== 'string') return; // archivos: no se envían al CRM
      var v = value.trim();
      if (key === HONEYPOT) { data.website = v; return; }
      if (!v || IGNORE.test(key)) return;
      var c = canonical(key);
      if (c === 'lastName') lastName = v;
      else if (c) data[c] = data[c] ? data[c] + ', ' + v : v;
      else extras.push(label(form, key) + ': ' + v);
    });

    if (lastName) data.name = (data.name + ' ' + lastName).trim();
    if (form.dataset.kimcoSubject && !data.subject) data.subject = form.dataset.kimcoSubject;
    if (extras.length) data.message = (data.message ? data.message + '\n\n' : '') + extras.join('\n');

    var qs = new URLSearchParams(location.search);
    data.page = location.pathname + (form.id ? '#' + form.id : '');
    data.utmSource = qs.get('utm_source') || '';
    data.utmMedium = qs.get('utm_medium') || '';
    data.utmCampaign = qs.get('utm_campaign') || '';
    return data;
  }

  function messageBox(form) {
    var box = form.querySelector('.kimco-crm-msg');
    if (!box) {
      box = document.createElement('div');
      box.className = 'kimco-crm-msg';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      form.appendChild(box);
    }
    return box;
  }

  function show(form, kind, text) {
    var box = messageBox(form);
    box.className = 'kimco-crm-msg ' + kind;
    box.textContent = text;
  }

  function emit(form, name, detail) {
    form.dispatchEvent(new CustomEvent(name, { detail: detail, bubbles: true }));
  }

  function attach(form) {
    if (form.__kimcoCrm) return;
    form.__kimcoCrm = true;

    // Trampa anti-spam: invisible para personas, los bots la completan.
    if (!form.querySelector('[name="' + HONEYPOT + '"]')) {
      var hp = document.createElement('div');
      hp.className = 'kimco-crm-hp';
      hp.setAttribute('aria-hidden', 'true');
      hp.innerHTML = '<label>No completar <input name="' + HONEYPOT + '" tabindex="-1" autocomplete="off"></label>';
      form.appendChild(hp);
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (form.reportValidity && !form.reportValidity()) return;

      var data = collect(form);
      if (!data.name) return show(form, 'err', 'Ingresa tu nombre.');
      if (!data.email && !data.phone) return show(form, 'err', 'Indica un correo o un teléfono para contactarte.');

      var buttons = form.querySelectorAll('button[type=submit], button:not([type]), input[type=submit]');
      buttons.forEach(function (b) { b.disabled = true; });

      fetch(form.dataset.kimcoApi || defaultApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': form.dataset.kimcoKey || '' },
        body: JSON.stringify(data),
      })
        .then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (body) {
            if (r.ok) {
              form.reset();
              emit(form, 'kimco:sent', body);
              if (form.dataset.kimcoRedirect) { location.href = form.dataset.kimcoRedirect; return; }
              show(form, 'ok', body.message || '¡Gracias! Recibimos tu mensaje.');
              return;
            }
            var first = body.errors && Object.keys(body.errors).length ? body.errors[Object.keys(body.errors)[0]][0] : null;
            var text =
              r.status === 429 ? 'Recibimos muchos envíos. Intenta nuevamente en unos minutos.'
              : first || 'No pudimos enviar tu mensaje. Intenta nuevamente más tarde.';
            emit(form, 'kimco:error', { status: r.status, body: body });
            show(form, 'err', text);
          });
        })
        .catch(function (err) {
          emit(form, 'kimco:error', { status: 0, error: String(err) });
          show(form, 'err', 'Sin conexión. Revisa tu internet e intenta nuevamente.');
        })
        .finally(function () {
          buttons.forEach(function (b) { b.disabled = false; });
        });
    });
  }

  function init() {
    if (!document.getElementById('kimco-crm-style')) {
      var st = document.createElement('style');
      st.id = 'kimco-crm-style';
      st.textContent = STYLE;
      document.head.appendChild(st);
    }
    document.querySelectorAll('form[data-kimco-crm]').forEach(attach);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // Para formularios que se agregan después (modales, páginas dinámicas).
  window.KimcoCRM = { attach: attach, init: init };
})();
