import { Component, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { UsersApi } from '../../core/api';
import { CHILE_REGIONS, CLIENT_STATUS, LEAD_SOURCE, formatRut, isValidRut, options } from '../../core/format';
import { ClientDetail, ClientStatus, LeadSource, SaveClient } from '../../core/models';

export function rutValidator(c: AbstractControl): ValidationErrors | null {
  return isValidRut(c.value) ? null : { rut: true };
}

/** Builds the reactive form for a client; used by the client edit dialog and the visit form. */
export function buildClientForm(fb: FormBuilder, c?: ClientDetail) {
  const nn = fb.nonNullable;
  return nn.group({
    name: [c?.name ?? '', [Validators.required, Validators.maxLength(160)]],
    tradeName: [c?.tradeName ?? ''],
    taxId: [c?.taxId ?? '', rutValidator],
    industry: [c?.industry ?? ''],
    email: [c?.email ?? '', Validators.email],
    phone: [c?.phone ?? ''],
    website: [c?.website ?? ''],
    address: [c?.address ?? ''],
    city: [c?.city ?? ''],
    region: [c?.region ?? ''],
    notes: [c?.notes ?? ''],
    status: [(c?.status ?? 'Prospect') as ClientStatus],
    origin: [(c?.origin ?? 'Visit') as LeadSource],
    ownerId: nn.control<string | null>(c?.owner?.id ?? null),
  });
}

export type ClientFormGroup = ReturnType<typeof buildClientForm>;

export function clientPayload(form: ClientFormGroup): SaveClient {
  const v = form.getRawValue();
  const n = (s: string) => s.trim() || null;
  return {
    name: v.name.trim(), tradeName: n(v.tradeName), taxId: n(v.taxId), industry: n(v.industry), email: n(v.email),
    phone: n(v.phone), website: n(v.website), address: n(v.address), city: n(v.city), region: n(v.region), notes: n(v.notes),
    status: v.status, origin: v.origin, ownerId: v.ownerId,
  };
}

/** The client fields block. `compact` hides secondary fields (used in the quick visit form). */
@Component({
  selector: 'app-client-fields',
  imports: [ReactiveFormsModule],
  template: `
    <div class="grid-2" [formGroup]="form()">
      <div class="field">
        <label for="cf-name" class="required">Razón social / nombre</label>
        <input id="cf-name" class="input" formControlName="name" placeholder="Ej: Constructora Andes SpA" />
      </div>
      <div class="field">
        <label for="cf-trade">Nombre de fantasía</label>
        <input id="cf-trade" class="input" formControlName="tradeName" />
      </div>
      <div class="field">
        <label for="cf-rut">RUT</label>
        <input id="cf-rut" class="input" formControlName="taxId" placeholder="76.543.210-K" (blur)="fmtRut()" />
        @if (form().controls.taxId.touched && form().controls.taxId.hasError('rut')) { <span class="error">El RUT no es válido.</span> }
      </div>
      <div class="field">
        <label for="cf-industry">Rubro</label>
        <input id="cf-industry" class="input" formControlName="industry" list="industries" placeholder="Ej: Construcción" />
        <datalist id="industries">@for (i of industries; track i) { <option [value]="i"></option> }</datalist>
      </div>
      <div class="field">
        <label for="cf-phone">Teléfono</label>
        <input id="cf-phone" class="input" formControlName="phone" />
      </div>
      <div class="field">
        <label for="cf-email">Correo</label>
        <input id="cf-email" type="email" class="input" formControlName="email" />
      </div>
      <div class="field span-2">
        <label for="cf-address">Dirección</label>
        <input id="cf-address" class="input" formControlName="address" />
      </div>
      <div class="field">
        <label for="cf-city">Comuna / ciudad</label>
        <input id="cf-city" class="input" formControlName="city" />
      </div>
      <div class="field">
        <label for="cf-region">Región</label>
        <select id="cf-region" class="select" formControlName="region">
          <option value="">—</option>
          @for (r of regions; track r) { <option [value]="r">{{ r }}</option> }
        </select>
      </div>
      @if (!compact()) {
        <div class="field">
          <label for="cf-web">Sitio web</label>
          <input id="cf-web" class="input" formControlName="website" />
        </div>
        <div class="field">
          <label for="cf-origin">Origen</label>
          <select id="cf-origin" class="select" formControlName="origin">
            @for (s of sources; track s.value) { <option [value]="s.value">{{ s.label }}</option> }
          </select>
        </div>
      }
      <div class="field">
        <label for="cf-status">Estado</label>
        <select id="cf-status" class="select" formControlName="status">
          @for (s of statuses; track s.value) { <option [value]="s.value">{{ s.label }}</option> }
        </select>
      </div>
      <div class="field">
        <label for="cf-owner">Ejecutivo responsable</label>
        <select id="cf-owner" class="select" formControlName="ownerId">
          <option [ngValue]="null">Yo</option>
          @for (u of users(); track u.id) { <option [ngValue]="u.id">{{ u.fullName }}</option> }
        </select>
      </div>
      @if (!compact()) {
        <div class="field span-2">
          <label for="cf-notes">Notas generales</label>
          <textarea id="cf-notes" class="textarea" formControlName="notes" placeholder="Condiciones comerciales, horarios de recepción, particularidades…"></textarea>
        </div>
      }
    </div>
  `,
})
export class ClientFields {
  readonly form = input.required<ClientFormGroup>();
  readonly compact = input(false);
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });
  protected regions = CHILE_REGIONS;
  protected sources = options(LEAD_SOURCE);
  protected statuses = options(CLIENT_STATUS);
  protected industries = ['Construcción', 'Manufactura', 'Minería', 'Agrícola', 'Retail', 'Transporte', 'Servicios', 'Salud', 'Educación', 'Gobierno'];

  protected fmtRut() {
    const c = this.form().controls.taxId;
    if (c.value) c.setValue(formatRut(c.value));
  }
}

