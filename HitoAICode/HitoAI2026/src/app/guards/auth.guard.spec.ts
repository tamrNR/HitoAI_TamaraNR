// Redirección por rol en AuthGuard: profesor -> Asignaturas Hito, decano intacto.
import { AuthGuard } from './auth.guard';

function tokenValido() {
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `h.${payload}.s`;
}

function fakeRoute(data: any = {}) {
  return { data } as any;
}
function fakeState(url: string) {
  return { url } as any;
}

function makeGuard() {
  const urls: string[] = [];
  const router: any = { parseUrl: (u: string) => { urls.push(u); return { toString: () => u }; } };
  return { guard: new AuthGuard(router), urls };
}

function setSession(rol: string) {
  localStorage.setItem('token', tokenValido());
  localStorage.setItem('rol', rol);
}

describe('AuthGuard — redirección por rol', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('Profesor sin acceso a ruta admin redirige a /profesor/asignaturas', () => {
    setSession('Profesor');
    const { guard, urls } = makeGuard();
    const res: any = guard.canActivate(fakeRoute({ role: ['Administrador'] }), fakeState('/admin'));
    expect(urls).toEqual(['/profesor/asignaturas']);
    expect(res.toString()).toBe('/profesor/asignaturas');
  });

  it('Profesor sí accede a /profesor/asignaturas', () => {
    setSession('Profesor');
    const { guard } = makeGuard();
    const res = guard.canActivate(
      fakeRoute({ role: ['Administrador', 'Profesor'] }),
      fakeState('/profesor/asignaturas')
    );
    expect(res).toBe(true);
  });

  it('Decano sin acceso a ruta admin redirige a /decano (sin cambios)', () => {
    setSession('Decano');
    const { guard, urls } = makeGuard();
    guard.canActivate(fakeRoute({ role: ['Administrador'] }), fakeState('/admin'));
    expect(urls).toEqual(['/decano']);
  });

  it('Decano accede a ruta de analítica', () => {
    setSession('Decano');
    const { guard } = makeGuard();
    const res = guard.canActivate(
      fakeRoute({ role: ['Administrador', 'Jefe de Carrera', 'Comité Curricular', 'Decano'] }),
      fakeState('/decano')
    );
    expect(res).toBe(true);
  });

  it('Administrador sin acceso redirige a /admin/usuarios', () => {
    setSession('Administrador');
    const { guard, urls } = makeGuard();
    guard.canActivate(fakeRoute({ role: ['Comité Curricular'] }), fakeState('/comite'));
    expect(urls).toEqual(['/admin/usuarios']);
  });

  it('Jefe de Carrera sin acceso redirige a /admin/asignaturas', () => {
    setSession('Jefe de Carrera');
    const { guard, urls } = makeGuard();
    guard.canActivate(fakeRoute({ role: ['Administrador'] }), fakeState('/admin/usuarios'));
    expect(urls).toEqual(['/admin/asignaturas']);
  });

  it('Sin token redirige a /login', () => {
    const { guard, urls } = makeGuard();
    guard.canActivate(fakeRoute({}), fakeState('/profesor/asignaturas'));
    expect(urls).toEqual(['/login']);
  });
});
