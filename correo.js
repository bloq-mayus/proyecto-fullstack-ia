'use strict';

const nodemailer = require('nodemailer');

function crearNotificador({ env = process.env, transporte, avisar = console.warn } = {}) {
  const host = typeof env.SMTP_HOST === 'string' ? env.SMTP_HOST.trim() : '';
  const puertoTexto = typeof env.SMTP_PORT === 'string' ? env.SMTP_PORT.trim() : '';
  const seguroTexto = typeof env.SMTP_SECURE === 'string' ? env.SMTP_SECURE.trim() : '';
  const usuario = typeof env.SMTP_USER === 'string' ? env.SMTP_USER.trim() : '';
  const clave = typeof env.SMTP_PASS === 'string' ? env.SMTP_PASS.trim() : '';
  const remitente = typeof env.SMTP_FROM === 'string' ? env.SMTP_FROM.trim() : usuario;
  const puerto = Number(puertoTexto);

  const configuracionValida =
    Boolean(host) &&
    /^\d+$/.test(puertoTexto) &&
    Number.isInteger(puerto) &&
    puerto > 0 &&
    (seguroTexto === 'true' || seguroTexto === 'false') &&
    Boolean(usuario) &&
    Boolean(clave) &&
    Boolean(remitente);

  if (!configuracionValida) {
    avisar('Aviso: notificaciones de inicio de sesión deshabilitadas');
    return {
      async notificarInicioSession() {}
    };
  }

  const transportador =
    transporte ||
    nodemailer.createTransport({
      host,
      port: puerto,
      secure: seguroTexto === 'true',
      auth: {
        user: usuario,
        pass: clave
      }
    });

  async function notificarInicioSession(datos = {}) {
    const destinatario = datos.correo || datos.email || usuario;
    const nombre = datos.nombre || datos.usuario || destinatario;

    await transportador.sendMail({
      from: remitente,
      to: destinatario,
      subject: 'Nuevo inicio de sesión detectado',
      text: `Hola ${nombre}, se registró un inicio de sesión en tu cuenta.`
    });
  }

  return {
    notificarInicioSession
  };
}

module.exports = {
  crearNotificador,
  notificador: crearNotificador()
};