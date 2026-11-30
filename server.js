require('dotenv').config();
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const { crearNotificador } = require('./correo');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || !JWT_SECRET.trim()) {
  console.error('Error: JWT_SECRET es obligatorio');
  process.exit(1);
}

const { notificarInicioSesion } = crearNotificador();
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
app.use(express.static(path.join(__dirname, 'public')));

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'plataforma_dev_db',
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
    const [filas] = await pool.query(
      'SELECT id, nombre, email, password_hash, xp, nivel FROM usuarios WHERE email = ?',
      [email.trim().toLowerCase()]
    );
    if (filas.length === 0) {
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    const userRow = filas[0];
    const valida = await bcrypt.compare(password, userRow.password_hash);
    if (!valida) {
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    const token = jwt.sign({ id: userRow.id, email: userRow.email }, JWT_SECRET, { expiresIn: '24h' });
    res.cookie('devacademy_session', token, { ...cookieOptions, maxAge: 24 * 60 * 60 * 1000 });
    res.json({
      token,
      usuario: {
        id: userRow.id,
        nombre: userRow.nombre,
        email: userRow.email,
        xp: userRow.xp,
        nivel: userRow.nivel
      }
    });
    notificarInicioSesion(userRow.email);
  } catch (error) {
    res.status(500).json({ error: 'Error al iniciar sesión' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('devacademy_session', cookieOptions);
  res.json({ cerrado: true });
});

app.get('/api/usuario/perfil', autenticarToken, async (req, res) => {
  try {
    const [filas] = await pool.query(
      'SELECT id, nombre, email, xp, nivel FROM usuarios WHERE id = ?',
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
  let conexion;
  try {
    const valor = cuerpoValido(req.body) ? req.body.puntos : undefined;
    const puntos = (typeof valor === 'number' || (typeof valor === 'string' && valor.trim())) ? Number(valor) : NaN;
    if (!Number.isFinite(puntos) || puntos < 1 || puntos > 500) {
      return res.status(400).json({ error: 'Cantidad de XP inválida' });
    }
    conexion = await pool.getConnection();
    await conexion.beginTransaction();
    const [filas] = await conexion.query('SELECT xp FROM usuarios WHERE id = ? FOR UPDATE', [req.usuario.id]);
    if (filas.length === 0) {
      await conexion.rollback();
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const nuevoXp = Number(filas[0].xp) + Math.floor(puntos);
    const nuevoNivel = calcularNivel(nuevoXp);
    await conexion.query('UPDATE usuarios SET xp = ?, nivel = ? WHERE id = ?', [nuevoXp, nuevoNivel, req.usuario.id]);
    await conexion.commit();
    res.json({ xp: nuevoXp, nivel: nuevoNivel });
  } catch (error) {
    if (conexion) {
      try {
        await conexion.rollback();
      } catch (rollbackError) {
      }
    }
    res.status(500).json({ error: 'Error al actualizar XP' });
  } finally {
    if (conexion) conexion.release();
  }
});

app.get('/api/proyectos', autenticarToken, async (req, res) => {
  try {
    const [filas] = await pool.query(
      'SELECT id, titulo, modo, tema, codigo_html, codigo_css, codigo_js, actualizado_en FROM proyectos WHERE usuario_id = ? ORDER BY actualizado_en DESC',
      [req.usuario.id]
    );
    res.json({ proyectos: filas });
  } catch (error) {
    res.status(500).json({ error: 'Error al consultar proyectos' });
  }
});

app.post('/api/proyectos', autenticarToken, async (req, res) => {
  try {
    if (!camposProyectoValidos(req.body) || !req.body.titulo || !req.body.titulo.trim() ||
        !req.body.modo || !req.body.modo.trim()) {
      return res.status(400).json({ error: 'Título y modo son obligatorios' });
    }
    const { titulo, modo, tema, codigo_html, codigo_css, codigo_js } = req.body;
    const [resultado] = await pool.query(
      'INSERT INTO proyectos (usuario_id, titulo, modo, tema, codigo_html, codigo_css, codigo_js) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.usuario.id, titulo.trim(), modo.trim(), (tema || 'General').trim(), codigo_html || '', codigo_css || '', codigo_js || '']
    );
    const [creado] = await pool.query(
      'SELECT id, titulo, modo, tema, codigo_html, codigo_css, codigo_js, actualizado_en FROM proyectos WHERE id = ? AND usuario_id = ?',
      [resultado.insertId, req.usuario.id]
    );
    if (creado.length === 0) {
      return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    res.status(201).json({ proyecto: creado[0] });
  } catch (error) {
    res.status(500).json({ error: 'Error al guardar proyecto' });
  }
});

app.put('/api/proyectos/:id', autenticarToken, async (req, res) => {
  try {
    const proyectoId = Number(req.params.id);
    if (!idValido(proyectoId)) {
      return res.status(400).json({ error: 'Proyecto inválido' });
    }
    if (!camposProyectoValidos(req.body) ||
        (typeof req.body.titulo === 'string' && !req.body.titulo.trim()) ||
        (typeof req.body.modo === 'string' && !req.body.modo.trim())) {
      return res.status(400).json({ error: 'Datos de proyecto inválidos' });
    }
    const { titulo, modo, tema, codigo_html, codigo_css, codigo_js } = req.body;
    const [existentes] = await pool.query(
      'SELECT id FROM proyectos WHERE id = ? AND usuario_id = ?',
      [proyectoId, req.usuario.id]
    );
    if (existentes.length === 0) {
      return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    const [resultado] = await pool.query(
      'UPDATE proyectos SET titulo = ?, modo = ?, tema = ?, codigo_html = ?, codigo_css = ?, codigo_js = ? WHERE id = ? AND usuario_id = ?',
      [(titulo || 'Proyecto sin título').trim(), (modo || 'practica').trim(), (tema || 'General').trim(),
        codigo_html || '', codigo_css || '', codigo_js || '', proyectoId, req.usuario.id]
    );
    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    const [actualizado] = await pool.query(
      'SELECT id, titulo, modo, tema, codigo_html, codigo_css, codigo_js, actualizado_en FROM proyectos WHERE id = ? AND usuario_id = ?',
      [proyectoId, req.usuario.id]
    );
    if (actualizado.length === 0) {
      return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    res.json({ proyecto: actualizado[0] });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar proyecto' });
  }
});

app.delete('/api/proyectos/:id', autenticarToken, async (req, res) => {
  try {
    const proyectoId = Number(req.params.id);
    if (!idValido(proyectoId)) {
      return res.status(400).json({ error: 'Proyecto inválido' });
    }
    const [resultado] = await pool.query(
      'DELETE FROM proyectos WHERE id = ? AND usuario_id = ?',
      [proyectoId, req.usuario.id]
    );
    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'Proyecto no encontrado' });
    }
    res.json({ eliminado: true, id: proyectoId });
  } catch (error) {
    res.status(500).json({ error: 'Error al eliminar proyecto' });
  }
});

app.use((error, req, res, next) => {
  if (error && error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido' });
  }
  if (error && error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Solicitud demasiado grande' });
  }
  res.status(500).json({ error: 'Error interno del servidor' });
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});