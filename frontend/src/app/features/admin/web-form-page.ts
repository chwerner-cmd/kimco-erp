import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IntegrationsApi, WebFormInfo } from '../../core/api';
import { errorMessage } from '../../core/auth';
import { timeAgo } from '../../core/format';
import { ToastService } from '../../core/toast';
import { Icon } from '../../shared/icon';

type Snippet = 'connector' | 'js' | 'html' | 'server';

/** Everything the web developer needs to connect the Kimco website form to the CRM, plus a live test. */
@Component({
  selector: 'app-web-form-page',
  imports: [FormsModule, RouterLink, Icon],
  template: `
    <div class="page narrow">
      <div class="page-header">
        <div>
          <h1>Formulario web</h1>
          <p class="subtitle">Conecta el formulario de contacto del sitio de Kimco: cada envío llega como contacto nuevo a la bandeja del CRM.</p>
        </div>
      </div>

      @if (info(); as i) {
        <div class="status card">
          <span class="status-icon" [class.ok]="i.configured"><app-icon [name]="i.configured ? 'check-circle' : 'alert'" [size]="22" /></span>
          <div class="grow">
            <strong>{{ i.configured ? 'Integración activa' : 'Falta configurar la clave del sitio' }}</strong>
            <div class="muted small">
              @if (i.configured) {
                {{ i.leadsLast30Days }} contacto{{ i.leadsLast30Days === 1 ? '' : 's' }} desde la web en los últimos 30 días
                · último {{ i.lastLeadAt ? timeAgo(i.lastLeadAt) : 'nunca' }}
              } @else {
                Define WebLeads:ApiKey en la configuración del servidor.
              }
            </div>
          </div>
          <a class="btn btn-sm" routerLink="/crm/leads">Ver contactos</a>
        </div>

        <!-- 1. Connection data -->
        <section class="card step">
          <div class="step-head"><span class="num">1</span><div><h2>Datos de conexión</h2>
            <p class="muted small">Entrégaselos a quien administra el sitio web.</p></div></div>
          <div class="card-body stack">
            <div class="field">
              <span class="label">URL del servicio (endpoint)</span>
              <div class="copy-row"><code>POST {{ i.endpoint }}</code>
                <button class="btn btn-sm" (click)="copy(i.endpoint, 'URL')"><app-icon name="note" /> Copiar</button></div>
            </div>
            <div class="field">
              <span class="label">Clave del sitio</span>
              <div class="copy-row"><code>{{ showKey() ? i.apiKey : mask(i.apiKey) }}</code>
                <button class="btn btn-sm btn-ghost" (click)="showKey.set(!showKey())">{{ showKey() ? 'Ocultar' : 'Mostrar' }}</button>
                <button class="btn btn-sm" (click)="copy(i.apiKey, 'Clave')"><app-icon name="note" /> Copiar</button></div>
              <span class="hint">Se envía en la cabecera <code class="inline">X-Api-Key</code> (o en el campo oculto <code class="inline">_key</code>). Queda visible en el código de la página, por eso además se limita a los sitios autorizados.</span>
            </div>
            <div class="field">
              <span class="label">Sitios autorizados</span>
              <div class="origins">
                @for (o of i.allowedOrigins; track o) { <span class="badge badge-brand"><app-icon name="globe" [size]="12" /> {{ o }}</span> }
                @empty { <span class="badge badge-warning">Cualquier sitio (solo recomendado en desarrollo)</span> }
              </div>
              <span class="hint">Se configuran en el servidor (WebLeads:AllowedOrigins). Agrega aquí el dominio real, por ejemplo https://www.kimco.cl.</span>
            </div>
          </div>
        </section>

        <!-- 2. Code -->
        <section class="card step">
          <div class="step-head"><span class="num">2</span><div><h2>Código para el sitio</h2>
            <p class="muted small">Elige la opción según cómo esté hecho el sitio.</p></div></div>
          <div class="tabs">
            <button [class.active]="snippet() === 'connector'" (click)="snippet.set('connector')">Formulario existente (recomendado)</button>
            <button [class.active]="snippet() === 'js'" (click)="snippet.set('js')">Formulario nuevo (JavaScript)</button>
            <button [class.active]="snippet() === 'html'" (click)="snippet.set('html')">Solo HTML</button>
            <button [class.active]="snippet() === 'server'" (click)="snippet.set('server')">Desde el servidor (PHP)</button>
          </div>
          <div class="card-body">
            <p class="small muted">{{ snippetHelp() }}</p>
            <div class="code">
              <button class="btn btn-sm copy" (click)="copy(code(), 'Código')"><app-icon name="note" /> Copiar código</button>
              <pre>{{ code() }}</pre>
            </div>
            <p class="small muted mt-3">
              <app-icon name="info" [size]="14" /> En el proyecto hay un formulario completo, con diseño y validaciones, listo para usar:
              <code class="inline">integracion-web/formulario-kimco.html</code>
            </p>
          </div>
        </section>

        <!-- 3. Fields -->
        <section class="card step">
          <div class="step-head"><span class="num">3</span><div><h2>Campos que acepta</h2>
            <p class="muted small">Nombre y (correo o teléfono) son obligatorios. El resto es opcional.</p></div></div>
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Campo</th><th>Descripción</th><th>Se guarda como</th></tr></thead>
              <tbody>
                @for (f of fields; track f.name) {
                  <tr><td><code class="inline">{{ f.name }}</code> @if (f.req) { <span class="text-danger">*</span> }</td><td>{{ f.desc }}</td><td class="muted">{{ f.crm }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <!-- 4. Test -->
        <section class="card step">
          <div class="step-head"><span class="num">4</span><div><h2>Probar la conexión</h2>
            <p class="muted small">Envía un contacto de prueba igual que lo haría el sitio web.</p></div></div>
          <div class="card-body grid-2">
            <div class="field"><label for="t-name">Nombre</label><input id="t-name" class="input" [(ngModel)]="test.name" /></div>
            <div class="field"><label for="t-email">Correo</label><input id="t-email" class="input" [(ngModel)]="test.email" /></div>
            <div class="field span-2"><label for="t-msg">Mensaje</label><textarea id="t-msg" class="textarea" rows="2" [(ngModel)]="test.message"></textarea></div>
            <div class="span-2 row test-actions">
              <button class="btn btn-primary" (click)="sendTest(i)" [disabled]="sending() || !i.configured"><app-icon name="send" /> Enviar prueba</button>
              @if (testResult(); as r) {
                <span [class.text-success]="r.ok" [class.text-danger]="!r.ok" class="small row">
                  <app-icon [name]="r.ok ? 'check-circle' : 'alert'" [size]="14" /> {{ r.text }}
                  @if (r.ok) { <a routerLink="/crm/leads">Ver en la bandeja</a> }
                </span>
              }
            </div>
          </div>
        </section>
      } @else {
        <div class="card card-body"><div class="skeleton" style="width: 40%"></div><div class="skeleton mt-3" style="width: 70%"></div></div>
      }
    </div>
  `,
  styles: `
    .narrow { max-width: 920px; }
    .status { display: flex; align-items: center; gap: 14px; padding: 16px 18px; margin-bottom: 16px; }
    .status-icon { width: 42px; height: 42px; border-radius: 10px; display: grid; place-items: center; background: var(--warning-bg); color: var(--warning); }
    .status-icon.ok { background: var(--success-bg); color: var(--success); }
    .grow { flex: 1; min-width: 0; }
    .test-actions { flex-wrap: wrap; }
    .card { min-width: 0; }
    .step { margin-bottom: 16px; }
    .step-head { display: flex; align-items: center; gap: 14px; padding: 16px 18px 12px; }
    .step-head h2 { font-size: 16px; }
    .num { width: 28px; height: 28px; border-radius: 50%; background: var(--brand-600); color: #fff; display: grid; place-items: center; font-weight: 600; flex-shrink: 0; }
    .copy-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .copy-row code { flex: 1; min-width: 0; padding: 8px 12px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 6px;
      font-size: 13px; overflow-x: auto; white-space: nowrap; }
    code.inline { background: var(--neutral-bg); padding: 1px 6px; border-radius: 4px; font-size: 12px; }
    .origins { display: flex; gap: 6px; flex-wrap: wrap; }
    .code { position: relative; }
    .code pre { margin: 0; background: #0f172a; color: #e2e8f0; padding: 16px; border-radius: var(--radius); font-size: 12.5px; line-height: 1.55; overflow-x: auto; max-height: 420px; }
    .code .copy { position: absolute; top: 10px; right: 10px; background: rgba(255,255,255,.1); border-color: rgba(255,255,255,.2); color: #fff; }
    .code .copy:hover { background: rgba(255,255,255,.2); }
  `,
})
export class WebFormPage {
  private api = inject(IntegrationsApi);
  private toast = inject(ToastService);
  protected timeAgo = timeAgo;

  protected info = signal<WebFormInfo | null>(null);
  protected showKey = signal(false);
  protected snippet = signal<Snippet>('connector');
  protected sending = signal(false);
  protected testResult = signal<{ ok: boolean; text: string } | null>(null);
  protected test = { name: 'Prueba integración', email: 'prueba@kimco.cl', message: 'Mensaje de prueba enviado desde Configuración › Formulario web.' };

  protected fields = [
    { name: 'name', req: true, desc: 'Nombre de la persona', crm: 'Nombre' },
    { name: 'email', req: false, desc: 'Correo (obligatorio si no hay teléfono)', crm: 'Correo' },
    { name: 'phone', req: false, desc: 'Teléfono (obligatorio si no hay correo)', crm: 'Teléfono' },
    { name: 'company', req: false, desc: 'Empresa', crm: 'Empresa' },
    { name: 'subject', req: false, desc: 'Asunto o motivo', crm: 'Asunto' },
    { name: 'message', req: false, desc: 'Mensaje (máx. 4000 caracteres)', crm: 'Mensaje' },
    { name: 'page', req: false, desc: 'Página desde donde se envió', crm: 'Detalle de origen' },
    { name: 'utmSource / utmMedium / utmCampaign', req: false, desc: 'Campaña de marketing', crm: 'Detalle de origen' },
    { name: 'website', req: false, desc: 'Trampa anti-spam: campo oculto que debe ir vacío', crm: '— (descarta el envío si viene lleno)' },
  ];

  protected snippetHelp = computed(() => ({
    connector: 'Conecta el formulario que el sitio ya tiene, sin rehacerlo: se agregan dos atributos al <form> y una línea de script. Reconoce campos como nombre, apellido, correo, telefono, empresa, asunto y mensaje; cualquier otro campo (producto, región…) se agrega al mensaje.',
    js: 'Para cualquier sitio (HTML, WordPress con bloque HTML, Wix con código personalizado…). Envía sin recargar la página y muestra el resultado.',
    html: 'Si no se puede usar JavaScript. El navegador envía el formulario y el CRM redirige a la página de gracias configurada (WebLeads:ThankYouUrl).',
    server: 'Si el sitio ya procesa el formulario en su servidor (por ejemplo PHP): se reenvía al CRM desde ahí y la clave no queda expuesta en el navegador.',
  })[this.snippet()]);

  protected code = computed(() => {
    const i = this.info();
    if (!i) return '';
    const scriptUrl = i.endpoint.replace(/\/api\/public\/leads$/, '/web/kimco-crm.js');
    switch (this.snippet()) {
      case 'connector':
        return `<!-- 1. En el formulario actual, agrega estos dos atributos: -->
<form ... data-kimco-crm data-kimco-key="${i.apiKey}">
  ...los campos que ya tiene el formulario...
</form>

<!-- 2. Antes de </body>, agrega esta línea: -->
<script src="${scriptUrl}" defer></script>

<!-- Opcional, en el <form>:
     data-kimco-redirect="/gracias.html"   ir a una página de gracias al enviar
     data-kimco-subject="Cotización"       asunto fijo para ese formulario -->`;
      case 'js':
        return `<form id="kimco-form">
  <input name="name" placeholder="Nombre" required>
  <input name="email" type="email" placeholder="Correo">
  <input name="phone" placeholder="Teléfono">
  <input name="company" placeholder="Empresa">
  <textarea name="message" placeholder="Mensaje"></textarea>
  <input name="website" style="display:none" tabindex="-1" autocomplete="off">
  <button type="submit">Enviar</button>
  <p id="kimco-form-msg"></p>
</form>

<script>
document.getElementById('kimco-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form));
  data.page = location.pathname;
  const res = await fetch('${i.endpoint}', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': '${i.apiKey}' },
    body: JSON.stringify(data)
  });
  const body = await res.json().catch(() => ({}));
  const msg = document.getElementById('kimco-form-msg');
  if (res.ok) { form.reset(); msg.textContent = body.message; }
  else { msg.textContent = body.errors ? Object.values(body.errors)[0][0] : 'No se pudo enviar.'; }
});
</script>`;
      case 'html':
        return `<form method="post" action="${i.endpoint}">
  <input type="hidden" name="_key" value="${i.apiKey}">
  <input name="name" placeholder="Nombre" required>
  <input name="email" type="email" placeholder="Correo">
  <input name="phone" placeholder="Teléfono">
  <input name="company" placeholder="Empresa">
  <textarea name="message" placeholder="Mensaje"></textarea>
  <input name="website" style="display:none" tabindex="-1" autocomplete="off">
  <button type="submit">Enviar</button>
</form>`;
      case 'server':
        return `<?php
// Reenvía el formulario del sitio al CRM de Kimco.
$payload = [
  'name'    => $_POST['name'] ?? '',
  'email'   => $_POST['email'] ?? '',
  'phone'   => $_POST['phone'] ?? '',
  'company' => $_POST['company'] ?? '',
  'subject' => $_POST['subject'] ?? '',
  'message' => $_POST['message'] ?? '',
  'page'    => $_SERVER['HTTP_REFERER'] ?? '',
  'website' => $_POST['website'] ?? '',
];
$ch = curl_init('${i.endpoint}');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Api-Key: ${i.apiKey}'],
  CURLOPT_POSTFIELDS => json_encode($payload),
]);
$response = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);  // 202 = recibido
curl_close($ch);`;
    }
  });

  constructor() {
    this.api.webForm().subscribe({
      next: (i) => this.info.set(i),
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected mask(key: string) {
    return key ? key.slice(0, 4) + '•'.repeat(Math.max(4, key.length - 4)) : '(sin clave)';
  }

  protected copy(text: string, what: string) {
    navigator.clipboard.writeText(text).then(
      () => this.toast.success(`${what} copiado al portapapeles.`),
      () => this.toast.error('No se pudo copiar. Selecciona el texto manualmente.'),
    );
  }

  protected sendTest(i: WebFormInfo) {
    this.sending.set(true);
    this.testResult.set(null);
    this.api.sendTest(i.apiKey, { ...this.test, page: '/configuracion/formulario-web (prueba)' }).subscribe({
      next: (r) => {
        this.sending.set(false);
        this.testResult.set({ ok: true, text: r.message });
        this.api.webForm().subscribe((x) => this.info.set(x));
      },
      error: (e) => {
        this.sending.set(false);
        this.testResult.set({ ok: false, text: errorMessage(e) });
      },
    });
  }
}
