import type { Routes } from '@angular/router';
import { authGuard } from './auth/auth.guard';
import { HomePage } from './pages/home.page';
import { LoginPage } from './pages/login.page';
import { RegisterPage } from './pages/register.page';

export const routes: Routes = [
  { path: '', component: HomePage, canActivate: [authGuard], title: 'Oh Happy Trip' },
  { path: 'entrar', component: LoginPage, title: 'Entrar · Oh Happy Trip' },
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
