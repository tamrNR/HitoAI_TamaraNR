// Sidebar: el Decano ve "Análisis Competencias" (no "Inicio"); el Profesor no tiene Inicio.
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { SidebarComponent } from './sidebar.component';
import { ThemeService } from '../../../services/theme.service';
import { AnaliticaService } from '../../../modules/analitica/services/analitica.service';

describe('SidebarComponent — menú por rol', () => {
  let fixture: ComponentFixture<SidebarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SidebarComponent, RouterTestingModule],
      providers: [
        { provide: ThemeService, useValue: { isDarkMode: () => false, toggleDarkMode: () => {} } },
        { provide: AnaliticaService, useValue: { limpiarTodo: () => {} } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(SidebarComponent);
  });

  function texto(): string {
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent || '';
  }

  it('Decano ve "Análisis Competencias" y no "Inicio"', () => {
    fixture.componentInstance.rol = 'Decano';
    const t = texto();
    expect(t).toContain('Análisis Competencias');
    expect(t).not.toContain('Inicio');
  });

  it('Profesor no tiene entrada "Inicio" y sí "Asignaturas Hito"', () => {
    fixture.componentInstance.rol = 'Profesor';
    const t = texto();
    expect(t).not.toContain('Inicio');
    expect(t).toContain('Asignaturas Hito');
  });

  it('Decano enlaza a /decano', () => {
    fixture.componentInstance.rol = 'Decano';
    fixture.detectChanges();
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('a[routerLink="/decano"]');
    expect(link).toBeTruthy();
    expect(link.textContent).toContain('Análisis Competencias');
  });

  it('Administrador no tiene "Inicio" y sí "Usuarios"', () => {
    fixture.componentInstance.rol = 'Administrador';
    const t = texto();
    expect(t).not.toContain('Inicio');
    expect(t).toContain('Usuarios');
    expect(t).toContain('Carreras');
  });

  it('Jefe de Carrera no tiene "Inicio" y sí "Gestión de Asignaturas"', () => {
    fixture.componentInstance.rol = 'Jefe de Carrera';
    const t = texto();
    expect(t).not.toContain('Inicio');
    expect(t).toContain('Gestión de Asignaturas');
  });

  it('Comité Curricular conserva su "Inicio" (panel con contenido)', () => {
    fixture.componentInstance.rol = 'Comité Curricular';
    const t = texto();
    expect(t).toContain('Inicio');
  });
});
