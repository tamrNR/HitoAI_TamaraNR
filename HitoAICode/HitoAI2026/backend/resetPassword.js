require('dotenv').config();
const usuarioService = require('./services/usuario.service');
const connection = require('./db/connection');

// --- Credenciales por variables de entorno o argumentos ---
//   ADMIN_RUT=<rut> ADMIN_NUEVA_CLAVE=<clave> node resetPassword.js
//   node resetPassword.js <rut> <clave>
// Nunca escribir RUT ni claves reales en este archivo.
const [argRut, argClave] = process.argv.slice(2);
const config = {
    ID_Usuario: process.env.ADMIN_RUT || argRut,
    NuevaClave: process.env.ADMIN_NUEVA_CLAVE || argClave
};

function enmascararRut(rut) {
    const limpio = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
    return limpio.length > 4 ? `${limpio.slice(0, 2)}***${limpio.slice(-1)}` : '***';
}

async function resetPassword() {
    if (!config.ID_Usuario || !config.NuevaClave) {
        console.error('❌ Faltan credenciales. Define ADMIN_RUT y ADMIN_NUEVA_CLAVE');
        console.error('   como variables de entorno o argumentos: node resetPassword.js <rut> <clave>');
        connection.end();
        process.exit(1);
    }

    console.log('🔄 Iniciando reseteo de contraseña...');
    console.log(`📋 Usuario: ${enmascararRut(config.ID_Usuario)}`);

    try {
        // Verificar si el usuario existe
        const existe = await usuarioService.existe(config.ID_Usuario);

        if (!existe) {
            console.log('❌ Error: El usuario no existe en la base de datos.');
            console.log('💡 Ejecuta: node createAdmin.js para crear el usuario.');
            connection.end();
            return;
        }

        console.log('✅ Usuario encontrado');
        console.log('🔐 Actualizando contraseña...');

        // Actualizar la contraseña (ya viene con hash en el servicio)
        await usuarioService.actualizarClave(config.ID_Usuario, config.NuevaClave);

        console.log('✅ ¡Contraseña actualizada exitosamente!');
        console.log('');
        console.log('📝 Credenciales actualizadas:');
        console.log(`   Usuario/RUT: ${enmascararRut(config.ID_Usuario)}`);
        console.log('   (la clave no se muestra por seguridad)');
        console.log('');
        console.log('🌐 Ahora puedes iniciar sesión en http://localhost:4200');

    } catch (error) {
        console.error('❌ Error al resetear la contraseña:', error);
    } finally {
        connection.end();
        console.log('🔌 Conexión a la base de datos cerrada.');
    }
}

resetPassword();
