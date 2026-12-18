require('dotenv').config(); // Cargar variables de entorno desde .env
const usuarioService = require('./services/usuario.service');
const connection = require('./db/connection');

// --- Credenciales por variables de entorno o argumentos ---
//   ADMIN_RUT=<rut> ADMIN_NOMBRE=<nombre> ADMIN_CLAVE=<clave> node createAdmin.js
//   node createAdmin.js <rut> <nombre> <clave>
// Nunca escribir RUT ni claves reales en este archivo.
const [argRut, argNombre, argClave] = process.argv.slice(2);
const adminUser = {
    ID_Usuario: process.env.ADMIN_RUT || argRut,
    Nombre: process.env.ADMIN_NOMBRE || argNombre || 'Administrador',
    Clave: process.env.ADMIN_CLAVE || argClave,
    Rol_ID_Rol: 1 // 1 para Administrador
};
// ---------------------------------------------------------

function enmascararRut(rut) {
    const limpio = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
    return limpio.length > 4 ? `${limpio.slice(0, 2)}***${limpio.slice(-1)}` : '***';
}

async function createAdmin() {
    if (!adminUser.ID_Usuario || !adminUser.Clave) {
        console.error('❌ Faltan credenciales. Define ADMIN_RUT y ADMIN_CLAVE (y opcionalmente ADMIN_NOMBRE)');
        console.error('   como variables de entorno o argumentos: node createAdmin.js <rut> <nombre> <clave>');
        connection.end();
        process.exit(1);
    }

    console.log('Iniciando la creación del usuario administrador...');
    console.log(`   Usuario/RUT: ${enmascararRut(adminUser.ID_Usuario)}`);
    try {
        // Usamos el servicio existente que ya hashea la clave
        await usuarioService.crearUsuario(
            adminUser.ID_Usuario,
            adminUser.Nombre,
            adminUser.Clave,
            adminUser.Rol_ID_Rol
        );
        console.log(`✅ Usuario administrador "${adminUser.Nombre}" creado exitosamente.`);
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            console.error(`❌ Error: El usuario con RUT ${enmascararRut(adminUser.ID_Usuario)} ya existe en la base de datos.`);
        } else {
            console.error('❌ Ocurrió un error al crear el usuario administrador:', error);
        }
    } finally {
        // Cerramos la conexión a la BD para que el script termine
        connection.end();
        console.log('Conexión a la base de datos cerrada.');
    }
}

createAdmin();
