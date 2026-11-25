'use strict';

function crearNotificador({ env = process.env, cliente, transporte, avisar = mensaje => console.warn(mensaje) } = {}) {
  const advertir = mensaje => {
    try {
      avisar(mensaje);
    } catch (_) {
    }
  };
  const host = typeof env.SMTP_HOST === 'string' ? env.SMTP_HOST.trim() : '';
  const puertoTexto = typeof env.SMTP_PORT === 'string' ? env.SMTP_PORT.trim() : '';
  const seguroTexto = typeof env.SMTP_SECURE === 'string' ? env.SMTP_SECURE.trim().toLowerCase() : '';
  const usuario = typeof env.SMTP_USER === 'string' ? env.SMTP_USER.trim() : '';
  const clave = typeof env.SMTP_PASS === 'string' ? env.SMTP_PASS : '';
  const remitente = typeof env.SMTP_FROM === 'string' ? env.SMTP_FROM.trim() : '';
  const puerto = Number(puertoTexto);
  const configuracionValida = host && !/[\s\x00-\x1f\x7f]/.test(host) &&
    /^\d+$/.test(puertoTexto) && Number.isInteger(puerto) && puerto >= 1 && puerto <= 65535 &&
    (seguroTexto === 'true' || seguroTexto === 'false') && usuario && clave.trim() && remitente &&
    !/[\r\n\x00]/.test(usuario) && !/[\r\n\x00]/.test(remitente);

  if (!configuracionValida) {
    advertir('Aviso: notificaciones de inicio de sesión deshabilitadas por configuración SMTP ausente o inválida.');
    return { notificarInicioSesion() {} };
  }

  const seguro = seguroTexto === 'true';
  try {
    const smtp = transporte || (cliente || require('nodemailer')).createTransport({
      host,
      port: puerto,
      secure: seguro,
      requireTLS: !seguro,
      auth: { user: usuario, pass: clave }
    });
    if (!smtp || typeof smtp.sendMail !== 'function') throw new Error();

    return {
      notificarInicioSesion(destinatario) {
        try {
          const fecha = new Date().toISOString();
          setImmediate(() => {
            Promise.resolve().then(() => smtp.sendMail({
              from: remitente,
              to: destinatario,
              subject: 'Inicio de sesión exitoso',
              text: `Se ha iniciado sesión correctamente en tu cuenta.\nFecha y hora (UTC): ${fecha}\nSi no reconoces este acceso, cambia tu contraseña y contacta con soporte.`
            })).catch(() => {
              advertir('Aviso: no se pudo enviar una notificación de inicio de sesión.');
            });
          });
        } catch (_) {
          advertir('Aviso: no se pudo preparar una notificación de inicio de sesión.');
        }
      }
    };
  } catch (_) {
    advertir('Aviso: notificaciones de inicio de sesión deshabilitadas; no se pudo inicializar el transporte SMTP.');
    return { notificarInicioSesion() {} };
  }
}

module.exports = { crearNotificador };