// Login: el profesor entra directo a Asignaturas Hito; el decano no cambia.
import { LoginComponent } from './login.component';

function makeLogin(rolRespuesta: string) {
  const navegaciones: string[] = [];
  const usuarioService: any = {
    login: () => ({
      subscribe: ({ next }: any) => next({
        token: 't', Rol: rolRespuesta, ID_Usuario: '11111111-1', Nombre: 'Test'
      })
    })
  };
  const router: any = { navigate: (cmd: any[]) => navegaciones.push(cmd[0]) };
  const themeService: any = { isDarkMode: () => false, toggleDarkMode: () => {} };
  const comp = new LoginComponent(usuarioService, router, themeService);
  comp.usuario = { ID_Usuario: '11111111-1', Clave: 'clave' };
  return { comp, navegaciones };
}

describe('LoginComponent — redirección por rol', () => {
  it('Profesor entra a /profesor/asignaturas', () => {
    const { comp, navegaciones } = makeLogin('Profesor');
    comp.login();
    expect(navegaciones).toEqual(['/profesor/asignaturas']);
  });

  it('Decano mantiene /decano', () => {
    const { comp, navegaciones } = makeLogin('Decano');
    comp.login();
    expect(navegaciones).toEqual(['/decano']);
  });

  it('Administrador entra a /admin/carreras', () => {
    const { comp, navegaciones } = makeLogin('Administrador');
    comp.login();
    expect(navegaciones).toEqual(['/admin/carreras']);
  });

  it('Jefe de Carrera entra a /admin/asignaturas (Gestión de Asignaturas)', () => {
    const { comp, navegaciones } = makeLogin('Jefe de Carrera');
    comp.login();
    expect(navegaciones).toEqual(['/admin/asignaturas']);
  });

  it('Comité Curricular mantiene /comite', () => {
    const { comp, navegaciones } = makeLogin('Comité Curricular');
    comp.login();
    expect(navegaciones).toEqual(['/comite']);
  });
});
