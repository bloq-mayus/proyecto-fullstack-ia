require('dotenv').config();
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');

let notificarInicioSesion = () => {};
const rutaCorreo = path.join(__dirname, 'correo.js');
if (fs.existsSync(rutaCorreo)) {
  const { crearNotificador } = require('./correo');
  const notificador = crearNotificador();
  if (notificador && typeof notificador.notificarInicioSesion === 'function') {
    notificarInicioSesion = notificador.notificarInicioSesion;
  }
}

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || !JWT_SECRET.trim()) {
  console.error('Error: JWT_SECRET es obligatorio');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;
const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/'
};

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false
});

app.use(limiter);
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const carpetaPublic = path.join(__dirname, 'public');
if (fs.existsSync(carpetaPublic)) {
  app.use(express.static(carpetaPublic));
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 4000,
       FROM mensajes m INNER JOIN usuarios u ON u.id = m.emisor_id WHERE m.id = ?`,
      [resultado.insertId]
    );
    const mensaje = filas[0];
    publicarMensajeChat(mensaje);
    res.status(201).json({ mensaje });
  } catch (error) {
    res.status(500).json({ error: 'Error al enviar mensaje' });
  }
});

app.get('/api/chat/eventos', autenticarToken, async (req, res) => {
  try {
    await asegurarEsquema();
  } catch (error) {
    return res.status(500).json({ error: 'Chat no disponible' });
  }

  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();

  let ultimoId = 0;
  try {
    const [filas] = await pool.query(
      'SELECT COALESCE(MAX(id), 0) AS ultimo FROM mensajes WHERE usuario1_id = ? OR usuario2_id = ?',
      [req.usuario.id, req.usuario.id]
    );
    ultimoId = Number(filas[0].ultimo) || 0;
  } catch (error) {
    res.write('event: error\ndata: {"error":"No se pudo iniciar el chat"}\n\n');
    return res.end();
  }

  const cliente = { res, ultimoId, activo: true };
  const clientes = clientesChat.get(Number(req.usuario.id)) || new Set();
  clientes.add(cliente);
  clientesChat.set(Number(req.usuario.id), clientes);

  let sondeando = false;
  const latido = setInterval(() => {
    if (cliente.activo) res.write(': latido\n\n');
  }, 20000);

  const sondeo = setInterval(async () => {
    if (!cliente.activo || sondeando) return;
    sondeando = true;
    try {
      const [filas] = await pool.query(
        `SELECT m.id, m.usuario1_id, m.usuario2_id, m.emisor_id, m.contenido, m.creado_en, m.leido_en,
                u.nombre AS emisor_nombre, u.rol AS emisor_rol
         FROM mensajes m INNER JOIN usuarios u ON u.id = m.emisor_id
         WHERE (m.usuario1_id = ? OR m.usuario2_id = ?) AND m.id > ?
         ORDER BY m.id ASC LIMIT 100`,
        [req.usuario.id, req.usuario.id, cliente.ultimoId]
      );
      for (const mensaje of filas) {
        if (Number(mensaje.id) > cliente.ultimoId) {
          cliente.ultimoId = Number(mensaje.id);
          enviarEventoChat(cliente, 'mensaje', mensaje);
        }
      }
    } catch (error) {
      if (cliente.activo) enviarEventoChat(cliente, 'error', { error: 'Reconectando chat' });
    } finally {
      sondeando = false;
    }
  }, 4000);

  const limpiar = () => {
    if (!cliente.activo) return;
    cliente.activo = false;
    clearInterval(latido);
    clearInterval(sondeo);
    clientes.delete(cliente);
    if (clientes.size === 0) clientesChat.delete(Number(req.usuario.id));
  };

  req.on('close', limpiar);
  enviarEventoChat(cliente, 'conectado', { ok: true });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido' });
  }
  res.status(500).json({ error: 'Error interno del servidor' });
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});

asegurarEsquema().catch(error => {
  console.error('No se pudo preparar el esquema de la base de datos:', error.message);
});
