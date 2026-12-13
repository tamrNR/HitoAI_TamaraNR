import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from '../../guards/auth.guard';

import { HomeComponent as HomeProfesorComponent } from './home/home.component';
import { MainAsignaturasProfesorComponent } from '../rubricas/main-asignaturas-profesor/main-asignaturas-profesor.component';

const routes: Routes = [
  {
    path: '',
    component: HomeProfesorComponent,
    canActivate: [AuthGuard],
    data: { role: ['Profesor'] },
    children: [
      {
        // El profesor no tiene página de inicio: entra directo a Asignaturas Hito
        path: '',
        redirectTo: 'asignaturas',
        pathMatch: 'full'
      },
      {
        path: 'asignaturas',
        component: MainAsignaturasProfesorComponent,
        canActivate: [AuthGuard],
        data: { role: ['Administrador', 'Profesor'] }
      }
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class ProfesorRoutingModule {}
