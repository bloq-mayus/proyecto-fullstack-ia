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
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'test',
  ssl: {
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true
  },
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

function calcularNivel(xp) {
  return Math.max(1, Math.floor(xp / 100) + 1);
}

function cuerpoValido(body) {
  return body !== null && typeof body === 'object' && !Array.isArray(body);
}

function idValido(id) {
  return Number.isSafeInteger(id) && id > 0;
}

function camposProyectoValidos(body) {
  return cuerpoValido(body) && ['titulo', 'modo', 'tema', 'codigo_html', 'codigo_css', 'codigo_js']
    .every(campo => body[campo] === undefined || body[campo] === null || typeof body[campo] === 'string');
}

function autenticarToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const bearer = authHeader && /^Bearer\s+(\S+)$/i.exec(authHeader);
  const cookie = (req.headers.cookie || '').split(';').map(item => item.trim()).find(item => item.startsWith('devacademy_session='));
  const token = authHeader ? bearer && bearer[1] : cookie && cookie.slice('devacademy_session='.length);
  if (!token) {
    return res.status(401).json({ error: 'Token requerido' });
  }
  jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }, (err, payload) => {
    if (err || !payload || typeof payload !== 'object' || !idValido(payload.id)) {
      return res.status(403).json({ error: 'Token inválido o expirado' });
    }
    req.usuario = payload;
    next();
  });
}

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, mensaje: 'Servidor y MySQL conectados' });
  } catch (error) {
    console.error('Error MySQL health:', error);
    res.status(500).json({ ok: false, error: 'Error al conectar con MySQL' });
  }
});

app.post('/api/auth/registro', async (req, res) => {
  try {
    if (!cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Datos inválidos o contraseña menor a 6 caracteres' });
    }
    const { nombre, email, password } = req.body;
    if (typeof nombre !== 'string' || !nombre.trim() || typeof email !== 'string' || !email.trim() ||
        typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Datos inválidos o contraseña menor a 6 caracteres' });
    }
    const nombreNormalizado = nombre.trim();
    const emailNormalizado = email.trim().toLowerCase();
    if (nombreNormalizado.length > 100 || emailNormalizado.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado) || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Revisa el nombre, el correo y la longitud de la contraseña' });
    }
    const [existentes] = await pool.query('SELECT id FROM usuarios WHERE email = ?', [emailNormalizado]);
    if (existentes.length > 0) {
      return res.status(409).json({ error: 'El correo ya está registrado' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const [resultado] = await pool.query(
      'INSERT INTO usuarios (nombre, email, password_hash, xp, nivel) VALUES (?, ?, ?, 0, 1)',
      [nombreNormalizado, emailNormalizado, passwordHash]
    );
    const usuario = {
      id: resultado.insertId,
      nombre: nombreNormalizado,
      email: emailNormalizado,
      xp: 0,
      nivel: 1
    };
    const token = jwt.sign({ id: usuario.id, email: usuario.email }, JWT_SECRET, { expiresIn: '24h' });
    res.cookie('devacademy_session', token, { ...cookieOptions, maxAge: 24 * 60 * 60 * 1000 });
    res.status(201).json({ token, usuario });
  } catch (error) {
    if (error && (error.code === 'ER_DUP_ENTRY' || error.errno === 1062)) {
      return res.status(409).json({ error: 'El correo ya está registrado' });
    }
    res.status(500).json({ error: 'Error al registrar usuario' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    if (!cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Correo y contraseña requeridos' });
    }
    const { email, password } = req.body;
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Correo y contraseña requeridos' });
    }
    const emailNormalizado = email.trim().toLowerCase();
    const [filas] = await pool.query(
      'SELECT id, nombre, email, password_hash, xp, nivel FROM usuarios WHERE email = ?',
      [emailNormalizado]
    );
    if (filas.length === 0) {
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    const fila = filas[0];
    const coincide = await bcrypt.compare(password, fila.password_hash);
    if (!coincide) {
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    const usuario = {
      id: fila.id,
      nombre: fila.nombre,
      email: fila.email,
      xp: fila.xp,
      nivel: fila.nivel
    };
    const token = jwt.sign({ id: usuario.id, email: usuario.email }, JWT_SECRET, { expiresIn: '24h' });
    res.cookie('devacademy_session', token, { ...cookieOptions, maxAge: 24 * 60 * 60 * 1000 });
    Promise.resolve(notificarInicioSesion(usuario)).catch(() => {});
    res.json({ token, usuario });
  } catch (error) {
    res.status(500).json({ error: 'Error al iniciar sesión' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('devacademy_session', cookieOptions);
  res.json({ ok: true });
});

app.get('/api/usuario/perfil', autenticarToken, async (req, res) => {
  try {
    const [filas] = await pool.query(
      'SELECT id, nombre, email, xp, nivel, creado_en FROM usuarios WHERE id = ?',
      [req.usuario.id]
    );
    if (filas.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json({ usuario: filas[0] });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener perfil' });
  }
});

app.post('/api/usuario/xp', autenticarToken, async (req, res) => {
  try {
    if (!cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Cantidad de XP inválida' });
    }
    const cantidad = Number(req.body.cantidad);
    if (!Number.isSafeInteger(cantidad) || cantidad <= 0 || cantidad > 10000) {
      return res.status(400).json({ error: 'Cantidad de XP inválida' });
    }
    const [filas] = await pool.query('SELECT xp, nivel FROM usuarios WHERE id = ?', [req.usuario.id]);
    if (filas.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const nuevoXp = filas[0].xp + cantidad;
    const nuevoNivel = calcularNivel(nuevoXp);
    await pool.query('UPDATE usuarios SET xp = ?, nivel = ? WHERE id = ?', [nuevoXp, nuevoNivel, req.usuario.id]);
    res.json({ xp: nuevoXp, nivel: nuevoNivel });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar XP' });
  }
});

app.get('/api/proyectos', autenticarToken, async (req, res) => {
  try {
    const [filas] = await pool.query(
      'SELECT id, usuario_id, titulo, modo, tema, codigo_html, codigo_css, codigo_js, actualizado_en FROM proyectos WHERE usuario_id = ? ORDER BY actualizado_en DESC',
      [req.usuario.id]
    );
    res.json({ proyectos: filas });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener proyectos' });
  }
});

app.post('/api/proyectos', autenticarToken, async (req, res) => {
  try {
    if (!camposProyectoValidos(req.body)) {
      return res.status(400).json({ error: 'Datos del proyecto inválidos' });
    }
    const titulo = (req.body.titulo || 'Proyecto sin título').trim().slice(0, 255) || 'Proyecto sin título';
    const modo = (req.body.modo || 'web').trim().slice(0, 50) || 'web';
    const tema = (req.body.tema || 'General').trim().slice(0, 100) || 'General';
    const codigoHtml = req.body.codigo_html || '';
    const codigoCss = req.body.codigo_css || '';
    const codigoJs = req.body.codigo_js || '';
    const [resultado] = await pool.query(
      'INSERT INTO proyectos (usuario_id, titulo, modo, tema, codigo_html, codigo_css, codigo_js) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.usuario.id, titulo, modo, tema, codigoHtml, codigoCss, codigoJs]
    );
    const [filas] = await pool.query(
      'SELECT id, usuario_id, titulo, modo, tema, codigo_html, codigo_css, codigo_js, actualizado_en FROM proyectos WHERE id = ?',
      [resultado.insertId]
    );
    res.status(201).json({ proyecto: filas[0] });
  } catch (error) {
    res.status(500).json({ error: 'Error al crear proyecto' });
  }
});

app.put('/api/proyectos/:id', autenticarToken, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!idValido(id) || !camposProyectoValidos(req.body)) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }
    const [actuales] = await pool.query(
      'SELECT id, titulo, modo, tema, codigo_html, codigo_css, codigo_js FROM proyectos WHERE id = ? AND usuario_id = ?',
      [id, req.usuario.id]
    );
    if (actuales.length === 0) {
      return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    const actual = actuales[0];
    const titulo = req.body.titulo !== undefined ? (req.body.titulo || '').trim().slice(0, 255) || actual.titulo : actual.titulo;
    const modo = req.body.modo !== undefined ? (req.body.modo || '').trim().slice(0, 50) || actual.modo : actual.modo;
    const tema = req.body.tema !== undefined ? (req.body.tema || '').trim().slice(0, 100) || actual.tema : actual.tema;
    const codigoHtml = req.body.codigo_html !== undefined ? (req.body.codigo_html || '') : actual.codigo_html;
    const codigoCss = req.body.codigo_css !== undefined ? (req.body.codigo_css || '') : actual.codigo_css;
    const codigoJs = req.body.codigo_js !== undefined ? (req.body.codigo_js || '') : actual.codigo_js;
    await pool.query(
      'UPDATE proyectos SET titulo = ?, modo = ?, tema = ?, codigo_html = ?, codigo_css = ?, codigo_js = ? WHERE id = ? AND usuario_id = ?',
      [titulo, modo, tema, codigoHtml, codigoCss, codigoJs, id, req.usuario.id]
    );
    const [filas] = await pool.query(
      'SELECT id, usuario_id, titulo, modo, tema, codigo_html, codigo_css, codigo_js, actualizado_en FROM proyectos WHERE id = ?',
      [id]
    );
    res.json({ proyecto: filas[0] });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar proyecto' });
  }
});

app.delete('/api/proyectos/:id', autenticarToken, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!idValido(id)) {
      return res.status(400).json({ error: 'ID inválido' });
    }
    const [resultado] = await pool.query(
      'DELETE FROM proyectos WHERE id = ? AND usuario_id = ?',
      [id, req.usuario.id]
    );
    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Error al eliminar proyecto' });
  }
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
