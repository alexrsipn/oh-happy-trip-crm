import type { Routes } from '@angular/router';
import { adminGuard } from './auth/admin.guard';
import { authGuard } from './auth/auth.guard';
import { ClientsPage } from './clients/clients.page';
import { LeadDetailPage } from './clients/lead-detail.page';
import { FieldsPage } from './fields/fields.page';
import { LoginPage } from './pages/login.page';
import { OfflinePage } from './pages/offline.page';
import { RegisterPage } from './pages/register.page';
import { Shell } from './shell/shell';
import { TemplatesPage, templatesGuard } from './templates/templates.page';
import { TodayPage } from './today/today.page';

export const routes: Routes = [
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: '', component: TodayPage, title: 'Oh Happy Trip' },
      {
        path: 'clientes',
        component: ClientsPage,
        title: 'Clientes · Oh Happy Trip',
        // El detalle es una ruta hija: se pone encima y la lista no se destruye.
        children: [{ path: ':id', component: LeadDetailPage, title: 'Cliente · Oh Happy Trip' }],
      },
      // Se abre desde la cuenta; para los dos roles.
      {
        path: 'plantillas',
        component: TemplatesPage,
        canDeactivate: [templatesGuard],
        title: 'Plantillas · Oh Happy Trip',
      },
      // Solo admin (docs/diseno.md): se abre desde la cuenta.
      {
        path: 'campos',
        component: FieldsPage,
        canActivate: [adminGuard],
        title: 'Campos · Oh Happy Trip',
      },
    ],
  },
  { path: 'entrar', component: LoginPage, title: 'Entrar · Oh Happy Trip' },
  // Abrir sin red (docs/diseno.md, App instalada): no se sabe si hay sesión.
  { path: 'sin-conexion', component: OfflinePage, title: 'Sin conexión · Oh Happy Trip' },
  {
    path: 'invitacion',
    component: RegisterPage,
    data: { kind: 'invite' },
    title: 'Invitación · Oh Happy Trip',
  },
  {
    path: 'recuperar',
    component: RegisterPage,
    data: { kind: 'recovery' },
    title: 'Recuperar acceso · Oh Happy Trip',
  },
  { path: '**', redirectTo: '' },
];
