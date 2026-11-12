import { Observable } from 'rxjs';
import { Component, inject, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { LeadsApi, UsersApi } from '../../core/api';
import { errorMessage } from '../../core/auth';
import { LEAD_SOURCE, options } from '../../core/format';
import { LeadDetail, LeadSource } from '../../core/models';
import { ToastService } from '../../core/toast';
import { Dialog } from '../../shared/ui';

/** Create/edit dialog for a lead (e.g. someone who called or wrote an email). */
@Component({
  selector: 'app-lead-form',
  imports: [ReactiveFormsModule, Dialog],
  template: `
    <app-dialog [open]="open()" (closed)="open.set(false)" [title]="editingId ? 'Editar contacto' : 'Nuevo contacto'" [width]="600"
      subtitle="Registra a alguien que se comunicó por teléfono, correo u otro canal.">
      <form [formGroup]="form" (ngSubmit)="save()" id="lead-form" class="stack">
        @if (error()) { <div class="alert alert-danger">{{ error() }}</div> }
        <div class="grid-2">
          <div class="field">
            <label for="lf-name" class="required">Nombre</label>
            <input id="lf-name" class="input" formControlName="fullName" />
          </div>
          <div class="field">
            <label for="lf-company">Empresa</label>
            <input id="lf-company" class="input" formControlName="company" />
          </div>
          <div class="field">
            <label for="lf-email">Correo</label>
            <input id="lf-email" type="email" class="input" formControlName="email" />
          </div>
          <div class="field">
            <label for="lf-phone">Teléfono</label>
            <input id="lf-phone" class="input" formControlName="phone" placeholder="+56 9 …" />
          </div>
          <div class="field">
            <label for="lf-source">¿Cómo llegó?</label>
            <select id="lf-source" class="select" formControlName="source">
              @for (s of sources; track s.value) { <option [value]="s.value">{{ s.label }}</option> }
            </select>
          </div>
          <div class="field">
            <label for="lf-assigned">Asignar a</label>
            <select id="lf-assigned" class="select" formControlName="assignedToId">
              <option [ngValue]="null">Sin asignar</option>
              @for (u of users(); track u.id) { <option [ngValue]="u.id">{{ u.fullName }}</option> }
            </select>
          </div>
          <div class="field span-2">
            <label for="lf-subject">Asunto</label>
            <input id="lf-subject" class="input" formControlName="subject" placeholder="Ej: Cotización, información de productos…" />
          </div>
          <div class="field span-2">
            <label for="lf-message">Mensaje / necesidad</label>
            <textarea id="lf-message" class="textarea" formControlName="message"></textarea>
          </div>
        </div>
      </form>
      <div dialog-footer>
        <button class="btn" type="button" (click)="open.set(false)">Cancelar</button>
        <button class="btn btn-primary" type="submit" form="lead-form" [disabled]="saving()">{{ editingId ? 'Guardar' : 'Crear contacto' }}</button>
      </div>
    </app-dialog>
  `,
})
export class LeadForm {
  readonly saved = output<string>();
  private api = inject(LeadsApi);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder).nonNullable;
  protected users = toSignal(inject(UsersApi).lookup(), { initialValue: [] });
  protected sources = options(LEAD_SOURCE);

  protected open = signal(false);
  protected saving = signal(false);
  protected error = signal('');
  protected editingId: string | null = null;
  protected form = this.fb.group({
    fullName: ['', [Validators.required, Validators.maxLength(120)]],
    company: [''],
    email: ['', Validators.email],
    phone: [''],
    source: ['Phone' as LeadSource],
    assignedToId: this.fb.control<string | null>(null),
    subject: [''],
    message: [''],
  });

  create() {
    this.editingId = null;
    this.form.reset({ source: 'Phone', assignedToId: null });
    this.error.set('');
    this.open.set(true);
  }

  edit(l: LeadDetail) {
    this.editingId = l.id;
    this.form.reset({
      fullName: l.fullName, company: l.company ?? '', email: l.email ?? '', phone: l.phone ?? '', source: l.source,
      assignedToId: l.assignedTo?.id ?? null, subject: l.subject ?? '', message: l.message ?? '',
    });
    this.error.set('');
    this.open.set(true);
  }

  protected save() {
    this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    if (this.form.invalid) {
      this.error.set('Revisa los campos marcados.');
      return;
    }
    if (!v.email && !v.phone) {
      this.error.set('Indica al menos un correo o un teléfono para poder contactarlo.');
      return;
    }
    const body = {
      ...v,
      company: v.company || null, email: v.email || null, phone: v.phone || null, subject: v.subject || null,
      message: v.message || null, sourceDetail: null,
    };
    this.saving.set(true);
    const id = this.editingId;
    const req: Observable<unknown> = id ? this.api.update(id, body) : this.api.create(body);
    req.subscribe({
      next: (res) => {
        this.saving.set(false);
        this.open.set(false);
        this.toast.success(id ? 'Contacto actualizado.' : 'Contacto creado.');
        this.saved.emit(id ?? (res as LeadDetail).id);
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
