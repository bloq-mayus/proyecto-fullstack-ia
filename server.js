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
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024; // 4 MB (seguro para TiDB Cloud)
const MAX_DOCUMENTOS_POR_USUARIO = 20;

const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/'
};

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de acceso. Intenta de nuevo en unos minutos.' }
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  skip: req => req.path === '/chat/eventos',
  message: { error: 'Demasiadas solicitudes. Espera un momento e intenta de nuevo.' }
});

app.use(cors());
app.use(express.json({ limit: '7mb' }));

const carpetaPublic = path.join(__dirname, 'public');
if (fs.existsSync(carpetaPublic)) {
  app.use(express.static(carpetaPublic));
}

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/registro', authLimiter);
app.use('/api', apiLimiter);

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

const clientesChat = new Map();
let esquemaPromesa = null;

const CATEGORIAS_DOCUMENTO = new Set([
  'curriculum',
  'titulo',
  'identificacion',
  'certificado',
  'portafolio',
  'especificacion_trabajo',
  'otro'
]);

const MIME_PERMITIDOS = {
  'application/pdf': { ext: '.pdf', inline: true },
  'image/png': { ext: '.png', inline: true },
  'image/jpeg': { ext: '.jpg', inline: true },
  'image/webp': { ext: '.webp', inline: true },
  'application/msword': { ext: '.doc', inline: false },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: '.docx', inline: false }
};

function calcularNivel(xp) {
  return Math.max(1, Math.floor(xp / 100) + 1);
}

function cuerpoValido(body) {
  return body !== null && typeof body === 'object' && !Array.isArray(body);
}

function idValido(id) {
  return Number.isSafeInteger(id) && id > 0;
}

function rolValido(rol) {
  return rol === 'solicitante' || rol === 'contratista' || rol === 'trabajador';
}

function esSolicitante(rol) {
  return rol === 'solicitante' || rol === 'contratista';
}

function normalizarRol(rol) {
  return esSolicitante(rol) ? 'solicitante' : 'trabajador';
}

function textoLimpio(valor, maxLen) {
  if (typeof valor !== 'string') return '';
  return valor.trim().slice(0, maxLen);
}

function camposVacanteValidos(body) {
  if (!cuerpoValido(body)) return false;
  const campos = [
    'titulo', 'modo', 'tema', 'descripcion', 'codigo_html',
    'codigo_css', 'codigo_js', 'ubicacion', 'tipo_contrato',
    'salario', 'requisitos', 'especificaciones', 'estado'
  ];
  return campos.every(campo => body[campo] === undefined || body[campo] === null || typeof body[campo] === 'string');
}

function verificarFirmaArchivo(mime, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  if (mime === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (mime === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/webp') {
    return buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (mime === 'application/msword') {
    return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  }
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return buffer[0] === 0x50 && buffer[1] === 0x4b;
  }
  return false;
}

function sanitizarNombreArchivo(nombre) {
  const base = path.basename(String(nombre || 'documento')).replace(/[\r\n"\\/:*?<>|]+/g, '_').trim();
  return (base || 'documento').slice(0, 200);
}

async function asegurarColumna(tabla, columna, definicion) {
  const [filas] = await pool.query(
    'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [tabla, columna]
  );
  if (filas.length === 0) {
    await pool.query(`ALTER TABLE \`${tabla}\` ADD COLUMN \`${columna}\` ${definicion}`);
  }
}

async function asegurarEnumRol() {
  const [filas] = await pool.query(
    'SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    ['usuarios', 'rol']
  );
  if (filas.length > 0) {
    const tipo = String(filas[0].COLUMN_TYPE || '').toLowerCase();
    if (!tipo.includes("'solicitante'")) {
      await pool.query(
        "ALTER TABLE usuarios MODIFY COLUMN rol ENUM('contratista', 'trabajador', 'solicitante') NOT NULL DEFAULT 'trabajador'"
      );
    }
  }
}

async function inicializarEsquema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      nombre VARCHAR(100) NULL,
      email VARCHAR(254) NULL,
      password_hash VARCHAR(255) NULL,
      rol ENUM('contratista', 'trabajador', 'solicitante') NOT NULL DEFAULT 'trabajador',
      profesion VARCHAR(120) NULL,
      ubicacion VARCHAR(120) NULL,
      disponibilidad VARCHAR(100) NULL,
      biografia TEXT NULL,
      xp INT NOT NULL DEFAULT 0,
      nivel INT NOT NULL DEFAULT 1,
      creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_usuarios_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await asegurarColumna('usuarios', 'nombre', 'VARCHAR(100) NULL');
  await asegurarColumna('usuarios', 'email', 'VARCHAR(254) NULL');
  await asegurarColumna('usuarios', 'password_hash', 'VARCHAR(255) NULL');
  await asegurarColumna('usuarios', 'rol', "ENUM('contratista', 'trabajador', 'solicitante') NOT NULL DEFAULT 'trabajador'");
  await asegurarEnumRol();
  await asegurarColumna('usuarios', 'profesion', 'VARCHAR(120) NULL');
  await asegurarColumna('usuarios', 'ubicacion', 'VARCHAR(120) NULL');
  await asegurarColumna('usuarios', 'disponibilidad', 'VARCHAR(100) NULL');
  await asegurarColumna('usuarios', 'biografia', 'TEXT NULL');
  await asegurarColumna('usuarios', 'xp', 'INT NOT NULL DEFAULT 0');
  await asegurarColumna('usuarios', 'nivel', 'INT NOT NULL DEFAULT 1');
  await asegurarColumna('usuarios', 'creado_en', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS proyectos (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      usuario_id BIGINT UNSIGNED NOT NULL,
      titulo VARCHAR(255) NOT NULL DEFAULT '',
      modo VARCHAR(50) NOT NULL DEFAULT 'Presencial',
      tema VARCHAR(100) NOT NULL DEFAULT 'General',
      ubicacion VARCHAR(150) NOT NULL DEFAULT '',
      tipo_contrato VARCHAR(80) NOT NULL DEFAULT 'Tiempo completo',
      salario VARCHAR(120) NOT NULL DEFAULT '',
      codigo_html LONGTEXT NULL,
      requisitos TEXT NULL,
      especificaciones TEXT NULL,
      estado ENUM('activa', 'cerrada') NOT NULL DEFAULT 'activa',
      codigo_css LONGTEXT NULL,
      codigo_js LONGTEXT NULL,
      actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_proyectos_usuario (usuario_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await asegurarColumna('proyectos', 'usuario_id', 'BIGINT UNSIGNED NOT NULL DEFAULT 0');
  await asegurarColumna('proyectos', 'titulo', "VARCHAR(255) NOT NULL DEFAULT ''");
  await asegurarColumna('proyectos', 'modo', "VARCHAR(50) NOT NULL DEFAULT 'Presencial'");
  await asegurarColumna('proyectos', 'tema', "VARCHAR(100) NOT NULL DEFAULT 'General'");
  await asegurarColumna('proyectos', 'ubicacion', "VARCHAR(150) NOT NULL DEFAULT ''");
  await asegurarColumna('proyectos', 'tipo_contrato', "VARCHAR(80) NOT NULL DEFAULT 'Tiempo completo'");
  await asegurarColumna('proyectos', 'salario', "VARCHAR(120) NOT NULL DEFAULT ''");
  await asegurarColumna('proyectos', 'codigo_html', 'LONGTEXT NULL');
  await asegurarColumna('proyectos', 'requisitos', 'TEXT NULL');
  await asegurarColumna('proyectos', 'especificaciones', 'TEXT NULL');
  await asegurarColumna('proyectos', 'estado', "ENUM('activa', 'cerrada') NOT NULL DEFAULT 'activa'");
  await asegurarColumna('proyectos', 'codigo_css', 'LONGTEXT NULL');
  await asegurarColumna('proyectos', 'codigo_js', 'LONGTEXT NULL');
  await asegurarColumna('proyectos', 'actualizado_en', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS documentos (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      usuario_id BIGINT UNSIGNED NOT NULL,
      categoria VARCHAR(50) NOT NULL DEFAULT 'otro',
      titulo VARCHAR(200) NOT NULL,
      descripcion VARCHAR(500) NULL,
      nombre_archivo VARCHAR(255) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      tamano INT UNSIGNED NOT NULL,
      visibilidad ENUM('publico', 'privado') NOT NULL DEFAULT 'publico',
      contenido MEDIUMBLOB NOT NULL,
      creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_documentos_usuario (usuario_id, creado_en),
      KEY idx_documentos_visibilidad (visibilidad, categoria)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mensajes (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      usuario1_id BIGINT UNSIGNED NOT NULL,
      usuario2_id BIGINT UNSIGNED NOT NULL,
      emisor_id BIGINT UNSIGNED NOT NULL,
      contenido VARCHAR(2000) NOT NULL,
      documento_id BIGINT UNSIGNED NULL DEFAULT NULL,
      creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      leido_en TIMESTAMP NULL DEFAULT NULL,
      KEY idx_mensajes_conversacion (usuario1_id, usuario2_id, id),
      KEY idx_mensajes_receptor (usuario2_id, leido_en)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await asegurarColumna('mensajes', 'documento_id', 'BIGINT UNSIGNED NULL DEFAULT NULL');
}

function asegurarEsquema() {
  if (!esquemaPromesa) {
    esquemaPromesa = inicializarEsquema().catch(error => {
      esquemaPromesa = null;
      throw error;
    });
  }
  return esquemaPromesa;
}

function extraerToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const bearer = /^Bearer\s+(\S+)$/i.exec(authHeader);
    return bearer ? bearer[1] : null;
  }
  const cookie = (req.headers.cookie || '')
    .split(';')
    .map(item => item.trim())
    .find(item => item.startsWith('devacademy_session='));
  return cookie ? cookie.slice('devacademy_session='.length) : null;
}

function autenticarToken(req, res, next) {
  const token = extraerToken(req);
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

function autenticarOpcional(req, res, next) {
  const token = extraerToken(req);
  if (!token) {
    req.usuario = null;
    return next();
  }
  jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }, (err, payload) => {
    if (err || !payload || typeof payload !== 'object' || !idValido(payload.id)) {
      req.usuario = null;
    } else {
      req.usuario = payload;
    }
    next();
  });
}

async function obtenerRolUsuario(usuarioId) {
  const [filas] = await pool.query('SELECT rol FROM usuarios WHERE id = ?', [usuarioId]);
  return filas.length > 0 ? normalizarRol(filas[0].rol) : null;
}

function formatearUsuarioPublico(fila) {
  return {
    id: Number(fila.id),
    nombre: fila.nombre,
    email: fila.email,
    rol: normalizarRol(fila.rol),
    profesion: fila.profesion || '',
    ubicacion: fila.ubicacion || '',
    disponibilidad: fila.disponibilidad || '',
    biografia: fila.biografia || '',
    xp: Number(fila.xp) || 0,
    nivel: Number(fila.nivel) || 1,
    creado_en: fila.creado_en
  };
}

function formatearVacante(fila) {
  return {
    id: Number(fila.id),
    usuario_id: Number(fila.usuario_id),
    titulo: fila.titulo,
    modo: fila.modo || 'Presencial',
    tema: fila.tema || 'General',
    ubicacion: fila.ubicacion || '',
    tipo_contrato: fila.tipo_contrato || 'Tiempo completo',
    salario: fila.salario || '',
    descripcion: fila.codigo_html || '',
    codigo_html: fila.codigo_html || '',
    requisitos: fila.requisitos || '',
    especificaciones: fila.especificaciones || '',
    estado: fila.estado === 'cerrada' ? 'cerrada' : 'activa',
    actualizado_en: fila.actualizado_en,
    autor_nombre: fila.autor_nombre || 'Solicitante',
    autor_rol: normalizarRol(fila.autor_rol || 'solicitante'),
    autor_profesion: fila.autor_profesion || ''
  };
}

function formatearMensaje(fila) {
  const base = {
    id: Number(fila.id),
    usuario1_id: Number(fila.usuario1_id),
    usuario2_id: Number(fila.usuario2_id),
    emisor_id: Number(fila.emisor_id),
    contenido: fila.contenido,
    documento_id: fila.documento_id ? Number(fila.documento_id) : null,
    creado_en: fila.creado_en,
    leido_en: fila.leido_en,
    emisor_nombre: fila.emisor_nombre || 'Usuario',
    emisor_rol: normalizarRol(fila.emisor_rol || 'trabajador')
  };
  if (fila.documento_id && fila.doc_titulo) {
    base.documento = {
      id: Number(fila.documento_id),
      titulo: fila.doc_titulo,
      categoria: fila.doc_categoria || 'otro',
      nombre_archivo: fila.doc_nombre_archivo || 'documento',
      mime_type: fila.doc_mime_type || 'application/octet-stream',
      tamano: Number(fila.doc_tamano) || 0
    };
  }
  return base;
}

function parConversacion(usuarioA, usuarioB) {
  return {
    usuario1: Math.min(usuarioA, usuarioB),
    usuario2: Math.max(usuarioA, usuarioB)
  };
}

async function validarParejaChat(usuarioId, otroUsuarioId) {
  if (!idValido(otroUsuarioId) || usuarioId === otroUsuarioId) {
    return { status: 400, error: 'Selecciona otra persona para iniciar el chat' };
  }
  const [filas] = await pool.query(
    'SELECT id, nombre, rol, profesion, ubicacion FROM usuarios WHERE id IN (?, ?)',
    [usuarioId, otroUsuarioId]
  );
  if (filas.length !== 2) {
    return { status: 404, error: 'Uno de los usuarios no existe' };
  }
  const actual = filas.find(fila => Number(fila.id) === usuarioId);
  const otro = filas.find(fila => Number(fila.id) === otroUsuarioId);
  if (!actual || !otro) {
    return { status: 404, error: 'Uno de los usuarios no existe' };
  }
  return {
    actual: { ...actual, rol: normalizarRol(actual.rol) },
    otro: { ...otro, rol: normalizarRol(otro.rol) }
  };
}

function enviarEventoChat(cliente, evento, datos) {
  if (!cliente || !cliente.activo) return;
  try {
    cliente.res.write(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`);
  } catch (error) {
    cliente.activo = false;
  }
}

function publicarEventoUsuario(usuarioId, evento, datos) {
  const clientes = clientesChat.get(Number(usuarioId));
  if (!clientes) return;
  for (const cliente of clientes) {
    enviarEventoChat(cliente, evento, datos);
  }
}

function publicarMensajeChat(mensaje) {
  for (const usuarioId of [mensaje.usuario1_id, mensaje.usuario2_id]) {
    const clientes = clientesChat.get(Number(usuarioId));
    if (!clientes) continue;
    for (const cliente of clientes) {
      if (Number(mensaje.id) > cliente.ultimoId) {
        cliente.ultimoId = Number(mensaje.id);
        enviarEventoChat(cliente, 'mensaje', mensaje);
      }
    }
  }
}

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, mensaje: 'Servidor y MySQL conectados' });
  } catch (error) {
    res.status(500).json({ ok: false, error: 'Error al conectar con MySQL' });
  }
});

// Resumen público para visitantes sin cuenta
app.get('/api/public/resumen', async (req, res) => {
  try {
    await asegurarEsquema();
    const [[vacantesRow]] = await pool.query(
      "SELECT COUNT(*) AS total FROM proyectos WHERE COALESCE(estado, 'activa') = 'activa'"
    );
    const [[trabajadoresRow]] = await pool.query(
      "SELECT COUNT(*) AS total FROM usuarios WHERE COALESCE(rol, 'trabajador') = 'trabajador'"
    );
    const [[solicitantesRow]] = await pool.query(
      "SELECT COUNT(*) AS total FROM usuarios WHERE COALESCE(rol, 'trabajador') IN ('solicitante', 'contratista')"
    );
    const [[docsRow]] = await pool.query(
      "SELECT COUNT(*) AS total FROM documentos WHERE visibilidad = 'publico'"
    );
    res.json({
      vacantes: Number(vacantesRow.total) || 0,
      trabajadores: Number(trabajadoresRow.total) || 0,
      solicitantes: Number(solicitantesRow.total) || 0,
      documentos: Number(docsRow.total) || 0
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener resumen' });
  }
});

// Directorio público de trabajadores y sus documentos públicos
app.get('/api/talento', async (req, res) => {
  try {
    await asegurarEsquema();
    const q = textoLimpio(req.query.q, 100);
    let where = "COALESCE(u.rol, 'trabajador') = 'trabajador'";
    const params = [];
    if (q) {
      where += ' AND (u.nombre LIKE ? OR COALESCE(u.profesion, \'\') LIKE ? OR COALESCE(u.ubicacion, \'\') LIKE ? OR COALESCE(u.biografia, \'\') LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    const [trabajadores] = await pool.query(
      `SELECT u.id, u.nombre, u.rol, u.profesion, u.ubicacion, u.disponibilidad, u.biografia, u.creado_en
       FROM usuarios u
       WHERE ${where}
       ORDER BY u.id DESC
       LIMIT 100`,
      params
    );

    if (trabajadores.length === 0) {
      return res.json({ talento: [] });
    }

    const ids = trabajadores.map(t => Number(t.id));
    const placeholders = ids.map(() => '?').join(',');
    const [docs] = await pool.query(
      `SELECT id, usuario_id, categoria, titulo, descripcion, nombre_archivo, mime_type, tamano, visibilidad, creado_en
       FROM documentos
       WHERE usuario_id IN (${placeholders}) AND visibilidad = 'publico'
       ORDER BY creado_en DESC`,
      ids
    );

    const docsPorUsuario = new Map();
    for (const doc of docs) {
      const uid = Number(doc.usuario_id);
      if (!docsPorUsuario.has(uid)) docsPorUsuario.set(uid, []);
      docsPorUsuario.get(uid).push({
        id: Number(doc.id),
        categoria: doc.categoria,
        titulo: doc.titulo,
        descripcion: doc.descripcion || '',
        nombre_archivo: doc.nombre_archivo,
        mime_type: doc.mime_type,
        tamano: Number(doc.tamano),
        creado_en: doc.creado_en
      });
    }

    const resultado = trabajadores.map(t => ({
      id: Number(t.id),
      nombre: t.nombre || 'Trabajador',
      rol: 'trabajador',
      profesion: t.profesion || '',
      ubicacion: t.ubicacion || '',
      disponibilidad: t.disponibilidad || '',
      biografia: t.biografia || '',
      creado_en: t.creado_en,
      documentos: docsPorUsuario.get(Number(t.id)) || []
    }));

    res.json({ talento: resultado });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener perfiles de trabajadores' });
  }
});

// Registro e inicio de sesión
app.post('/api/auth/registro', async (req, res) => {
  try {
    if (!cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }
    const { nombre, email, password, rol, profesion, ubicacion } = req.body;
    if (typeof nombre !== 'string' || !nombre.trim() || typeof email !== 'string' || !email.trim() ||
        typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Datos inválidos o contraseña menor a 6 caracteres' });
    }
    if (!rolValido(rol)) {
      return res.status(400).json({ error: 'Debes elegir un perfil de trabajador o solicitante' });
    }
    const nombreNormalizado = nombre.trim().replace(/\s+/g, ' ');
    const emailNormalizado = email.trim().toLowerCase();
    const rolGuardado = normalizarRol(rol);
    const profesionLimpia = textoLimpio(profesion, 120) || null;
    const ubicacionLimpia = textoLimpio(ubicacion, 120) || null;

    if (nombreNormalizado.length > 100 || emailNormalizado.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado) || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Revisa el nombre, el correo y la longitud de la contraseña' });
    }
    await asegurarEsquema();
    const [existentes] = await pool.query('SELECT id FROM usuarios WHERE email = ?', [emailNormalizado]);
    if (existentes.length > 0) {
      return res.status(409).json({ error: 'El correo ya está registrado' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const [resultado] = await pool.query(
      'INSERT INTO usuarios (nombre, email, password_hash, rol, profesion, ubicacion, xp, nivel) VALUES (?, ?, ?, ?, ?, ?, 0, 1)',
      [nombreNormalizado, emailNormalizado, passwordHash, rolGuardado, profesionLimpia, ubicacionLimpia]
    );
    const usuario = {
      id: resultado.insertId,
      nombre: nombreNormalizado,
      email: emailNormalizado,
      rol: rolGuardado,
      profesion: profesionLimpia || '',
      ubicacion: ubicacionLimpia || '',
      disponibilidad: '',
      biografia: '',
      xp: 0,
      nivel: 1
    };
    const token = jwt.sign({ id: usuario.id, email: usuario.email, rol: usuario.rol }, JWT_SECRET, { expiresIn: '7d' });
    res.cookie('devacademy_session', token, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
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
    await asegurarEsquema();
    const [filas] = await pool.query(
      'SELECT id, nombre, email, password_hash, rol, profesion, ubicacion, disponibilidad, biografia, xp, nivel, creado_en FROM usuarios WHERE email = ?',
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
    const usuario = formatearUsuarioPublico(fila);
    const token = jwt.sign({ id: usuario.id, email: usuario.email, rol: usuario.rol }, JWT_SECRET, { expiresIn: '7d' });
    res.cookie('devacademy_session', token, { ...cookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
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
    await asegurarEsquema();
    const [filas] = await pool.query(
      'SELECT id, nombre, email, rol, profesion, ubicacion, disponibilidad, biografia, xp, nivel, creado_en FROM usuarios WHERE id = ?',
      [req.usuario.id]
    );
    if (filas.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    res.json({ usuario: formatearUsuarioPublico(filas[0]) });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener perfil' });
  }
});

app.put('/api/usuario/perfil', autenticarToken, async (req, res) => {
  try {
    if (!cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }
    await asegurarEsquema();
    const [actuales] = await pool.query(
      'SELECT id, nombre, email, rol, profesion, ubicacion, disponibilidad, biografia, xp, nivel, creado_en FROM usuarios WHERE id = ?',
      [req.usuario.id]
    );
    if (actuales.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const actual = actuales[0];
    const nombre = req.body.nombre !== undefined
      ? (textoLimpio(req.body.nombre, 100).replace(/\s+/g, ' ') || actual.nombre)
      : actual.nombre;
    const profesion = req.body.profesion !== undefined ? textoLimpio(req.body.profesion, 120) : (actual.profesion || '');
    const ubicacion = req.body.ubicacion !== undefined ? textoLimpio(req.body.ubicacion, 120) : (actual.ubicacion || '');
    const disponibilidad = req.body.disponibilidad !== undefined ? textoLimpio(req.body.disponibilidad, 100) : (actual.disponibilidad || '');
    const biografia = req.body.biografia !== undefined ? textoLimpio(req.body.biografia, 2000) : (actual.biografia || '');

    await pool.query(
      'UPDATE usuarios SET nombre = ?, profesion = ?, ubicacion = ?, disponibilidad = ?, biografia = ? WHERE id = ?',
      [nombre, profesion || null, ubicacion || null, disponibilidad || null, biografia || null, req.usuario.id]
    );

    const [filas] = await pool.query(
      'SELECT id, nombre, email, rol, profesion, ubicacion, disponibilidad, biografia, xp, nivel, creado_en FROM usuarios WHERE id = ?',
      [req.usuario.id]
    );
    res.json({ usuario: formatearUsuarioPublico(filas[0]) });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar el perfil' });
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
    await asegurarEsquema();
    const [filas] = await pool.query('SELECT xp, nivel FROM usuarios WHERE id = ?', [req.usuario.id]);
    if (filas.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const nuevoXp = (Number(filas[0].xp) || 0) + cantidad;
    const nuevoNivel = calcularNivel(nuevoXp);
    await pool.query('UPDATE usuarios SET xp = ?, nivel = ? WHERE id = ?', [nuevoXp, nuevoNivel, req.usuario.id]);
    res.json({ xp: nuevoXp, nivel: nuevoNivel });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar XP' });
  }
});

// ==================== VACANTES (Público para lectura, Solicitantes para publicar/editar) ====================

async function listarVacantesHandler(req, res) {
  try {
    await asegurarEsquema();
    const q = textoLimpio(req.query.q, 100);
    const modo = textoLimpio(req.query.modo, 50);
    const contrato = textoLimpio(req.query.contrato, 80);
    const soloMias = req.query.mias === '1' && req.usuario;
    const incluirCerradas = soloMias || req.query.todas === '1';

    const condiciones = [];
    const params = [];

    if (!incluirCerradas) {
      condiciones.push("COALESCE(p.estado, 'activa') = 'activa'");
    }
    if (soloMias) {
      condiciones.push('p.usuario_id = ?');
      params.push(req.usuario.id);
    }
    if (modo) {
      condiciones.push('p.modo = ?');
      params.push(modo);
    }
    if (contrato) {
      condiciones.push('COALESCE(p.tipo_contrato, \'Tiempo completo\') = ?');
      params.push(contrato);
    }
    if (q) {
      condiciones.push(
        '(p.titulo LIKE ? OR p.tema LIKE ? OR COALESCE(p.ubicacion, \'\') LIKE ? OR COALESCE(p.codigo_html, \'\') LIKE ? OR COALESCE(p.requisitos, \'\') LIKE ? OR u.nombre LIKE ?)'
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
    }

    const where = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';
    const [filas] = await pool.query(
      `SELECT p.id, p.usuario_id, p.titulo, p.modo, p.tema, p.ubicacion, p.tipo_contrato, p.salario,
              p.codigo_html, p.requisitos, p.especificaciones, p.estado, p.actualizado_en,
              u.nombre AS autor_nombre, u.rol AS autor_rol, u.profesion AS autor_profesion
       FROM proyectos p
       INNER JOIN usuarios u ON u.id = p.usuario_id
       ${where}
       ORDER BY p.actualizado_en DESC
       LIMIT 200`,
      params
    );

    const vacantes = filas.map(formatearVacante);
    res.json({ vacantes, proyectos: vacantes });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener vacantes' });
  }
}

app.get('/api/vacantes', autenticarOpcional, listarVacantesHandler);
app.get('/api/proyectos', autenticarOpcional, listarVacantesHandler);

async function crearVacanteHandler(req, res) {
  try {
    if (!camposVacanteValidos(req.body)) {
      return res.status(400).json({ error: 'Datos de la vacante inválidos' });
    }
    await asegurarEsquema();
    const rol = await obtenerRolUsuario(req.usuario.id);
    if (!rol) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    if (!esSolicitante(rol)) {
      return res.status(403).json({ error: 'Solo los solicitantes pueden publicar vacantes' });
    }
    const titulo = textoLimpio(req.body.titulo, 255) || 'Vacante sin título';
    const modo = textoLimpio(req.body.modo, 50) || 'Presencial';
    const tema = textoLimpio(req.body.tema, 100) || 'General';
    const ubicacion = textoLimpio(req.body.ubicacion, 150);
    const tipoContrato = textoLimpio(req.body.tipo_contrato, 80) || 'Tiempo completo';
    const salario = textoLimpio(req.body.salario, 120);
    const descripcion = (req.body.descripcion ?? req.body.codigo_html ?? '').trim().slice(0, 10000);
    const requisitos = (req.body.requisitos ?? '').trim().slice(0, 10000);
    const especificaciones = (req.body.especificaciones ?? '').trim().slice(0, 10000);
    const codigoCss = (req.body.codigo_css || '').slice(0, 10000);
    const codigoJs = (req.body.codigo_js || '').slice(0, 10000);

    const [resultado] = await pool.query(
      `INSERT INTO proyectos
       (usuario_id, titulo, modo, tema, ubicacion, tipo_contrato, salario, codigo_html, requisitos, especificaciones, estado, codigo_css, codigo_js)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'activa', ?, ?)`,
      [req.usuario.id, titulo, modo, tema, ubicacion, tipoContrato, salario, descripcion, requisitos, especificaciones, codigoCss, codigoJs]
    );
    const [filas] = await pool.query(
      `SELECT p.id, p.usuario_id, p.titulo, p.modo, p.tema, p.ubicacion, p.tipo_contrato, p.salario,
              p.codigo_html, p.requisitos, p.especificaciones, p.estado, p.actualizado_en,
              u.nombre AS autor_nombre, u.rol AS autor_rol, u.profesion AS autor_profesion
       FROM proyectos p INNER JOIN usuarios u ON u.id = p.usuario_id WHERE p.id = ?`,
      [resultado.insertId]
    );
    const vacante = formatearVacante(filas[0]);
    res.status(201).json({ vacante, proyecto: vacante });
  } catch (error) {
    res.status(500).json({ error: 'Error al crear vacante' });
  }
}

app.post('/api/vacantes', autenticarToken, crearVacanteHandler);
app.post('/api/proyectos', autenticarToken, crearVacanteHandler);

async function actualizarVacanteHandler(req, res) {
  try {
    const id = Number(req.params.id);
    if (!idValido(id) || !camposVacanteValidos(req.body)) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }
    await asegurarEsquema();
    const rol = await obtenerRolUsuario(req.usuario.id);
    if (!esSolicitante(rol)) {
      return res.status(403).json({ error: 'Solo los solicitantes pueden editar vacantes' });
    }
    const [actuales] = await pool.query(
      `SELECT id, titulo, modo, tema, ubicacion, tipo_contrato, salario, codigo_html, requisitos, especificaciones, estado, codigo_css, codigo_js
       FROM proyectos WHERE id = ? AND usuario_id = ?`,
      [id, req.usuario.id]
    );
    if (actuales.length === 0) {
      return res.status(404).json({ error: 'Vacante no encontrada' });
    }
    const actual = actuales[0];
    const titulo = req.body.titulo !== undefined ? (textoLimpio(req.body.titulo, 255) || actual.titulo) : actual.titulo;
    const modo = req.body.modo !== undefined ? (textoLimpio(req.body.modo, 50) || actual.modo) : actual.modo;
    const tema = req.body.tema !== undefined ? (textoLimpio(req.body.tema, 100) || actual.tema) : actual.tema;
    const ubicacion = req.body.ubicacion !== undefined ? textoLimpio(req.body.ubicacion, 150) : (actual.ubicacion || '');
    const tipoContrato = req.body.tipo_contrato !== undefined ? (textoLimpio(req.body.tipo_contrato, 80) || actual.tipo_contrato) : (actual.tipo_contrato || 'Tiempo completo');
    const salario = req.body.salario !== undefined ? textoLimpio(req.body.salario, 120) : (actual.salario || '');
    const descEntrada = req.body.descripcion !== undefined ? req.body.descripcion : req.body.codigo_html;
    const descripcion = descEntrada !== undefined ? (descEntrada || '').trim().slice(0, 10000) : (actual.codigo_html || '');
    const requisitos = req.body.requisitos !== undefined ? (req.body.requisitos || '').trim().slice(0, 10000) : (actual.requisitos || '');
    const especificaciones = req.body.especificaciones !== undefined ? (req.body.especificaciones || '').trim().slice(0, 10000) : (actual.especificaciones || '');
    const estado = req.body.estado === 'cerrada' ? 'cerrada' : (req.body.estado === 'activa' ? 'activa' : (actual.estado || 'activa'));
    const codigoCss = req.body.codigo_css !== undefined ? (req.body.codigo_css || '').slice(0, 10000) : actual.codigo_css;
    const codigoJs = req.body.codigo_js !== undefined ? (req.body.codigo_js || '').slice(0, 10000) : actual.codigo_js;

    await pool.query(
      `UPDATE proyectos
       SET titulo = ?, modo = ?, tema = ?, ubicacion = ?, tipo_contrato = ?, salario = ?,
           codigo_html = ?, requisitos = ?, especificaciones = ?, estado = ?, codigo_css = ?, codigo_js = ?
       WHERE id = ? AND usuario_id = ?`,
      [titulo, modo, tema, ubicacion, tipoContrato, salario, descripcion, requisitos, especificaciones, estado, codigoCss, codigoJs, id, req.usuario.id]
    );
    const [filas] = await pool.query(
      `SELECT p.id, p.usuario_id, p.titulo, p.modo, p.tema, p.ubicacion, p.tipo_contrato, p.salario,
              p.codigo_html, p.requisitos, p.especificaciones, p.estado, p.actualizado_en,
              u.nombre AS autor_nombre, u.rol AS autor_rol, u.profesion AS autor_profesion
       FROM proyectos p INNER JOIN usuarios u ON u.id = p.usuario_id WHERE p.id = ?`,
      [id]
    );
    const vacante = formatearVacante(filas[0]);
    res.json({ vacante, proyecto: vacante });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar vacante' });
  }
}

app.put('/api/vacantes/:id', autenticarToken, actualizarVacanteHandler);
app.put('/api/proyectos/:id', autenticarToken, actualizarVacanteHandler);

async function eliminarVacanteHandler(req, res) {
  try {
    const id = Number(req.params.id);
    if (!idValido(id)) {
      return res.status(400).json({ error: 'ID inválido' });
    }
    await asegurarEsquema();
    const [resultado] = await pool.query(
      'DELETE FROM proyectos WHERE id = ? AND usuario_id = ?',
      [id, req.usuario.id]
    );
    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'Vacante no encontrada' });
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Error al eliminar vacante' });
  }
}

app.delete('/api/vacantes/:id', autenticarToken, eliminarVacanteHandler);
app.delete('/api/proyectos/:id', autenticarToken, eliminarVacanteHandler);

// ==================== DOCUMENTOS (Títulos, Currículums, Identificaciones, Especificaciones) ====================

app.get('/api/documentos/mios', autenticarToken, async (req, res) => {
  try {
    await asegurarEsquema();
    const [filas] = await pool.query(
      `SELECT id, usuario_id, categoria, titulo, descripcion, nombre_archivo, mime_type, tamano, visibilidad, creado_en
       FROM documentos
       WHERE usuario_id = ?
       ORDER BY creado_en DESC`,
      [req.usuario.id]
    );
    res.json({
      documentos: filas.map(doc => ({
        ...doc,
        id: Number(doc.id),
        usuario_id: Number(doc.usuario_id),
        tamano: Number(doc.tamano)
      }))
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener tus documentos' });
  }
});

app.post('/api/documentos', autenticarToken, async (req, res) => {
  try {
    if (!cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Datos de documento inválidos' });
    }
    const categoria = CATEGORIAS_DOCUMENTO.has(req.body.categoria) ? req.body.categoria : 'otro';
    const titulo = textoLimpio(req.body.titulo, 200);
    const descripcion = textoLimpio(req.body.descripcion, 500);
    const nombreArchivo = sanitizarNombreArchivo(req.body.nombre_archivo);
    const mimeType = textoLimpio(req.body.mime_type, 120).toLowerCase();
    const visibilidad = req.body.visibilidad === 'privado' ? 'privado' : 'publico';
    const contenidoBase64 = typeof req.body.contenido_base64 === 'string' ? req.body.contenido_base64.trim() : '';

    if (!titulo) {
      return res.status(400).json({ error: 'Escribe un título para el documento' });
    }
    if (!MIME_PERMITIDOS[mimeType]) {
      return res.status(400).json({ error: 'Formato no permitido. Usa PDF, JPG, PNG, WEBP, DOC o DOCX.' });
    }
    if (!contenidoBase64) {
      return res.status(400).json({ error: 'Selecciona un archivo válido para subir' });
    }

    const base64Limpio = contenidoBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Limpio, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_DOCUMENT_BYTES) {
      return res.status(400).json({ error: 'El archivo debe pesar máximo 4 MB' });
    }
    if (!verificarFirmaArchivo(mimeType, buffer)) {
      return res.status(400).json({ error: 'El contenido del archivo no coincide con el formato seleccionado' });
    }

    await asegurarEsquema();
    const [[conteo]] = await pool.query(
      'SELECT COUNT(*) AS total FROM documentos WHERE usuario_id = ?',
      [req.usuario.id]
    );
    if (Number(conteo.total) >= MAX_DOCUMENTOS_POR_USUARIO) {
      return res.status(400).json({ error: `Has alcanzado el límite de ${MAX_DOCUMENTOS_POR_USUARIO} documentos. Elimina alguno para subir uno nuevo.` });
    }

    const [resultado] = await pool.query(
      `INSERT INTO documentos (usuario_id, categoria, titulo, descripcion, nombre_archivo, mime_type, tamano, visibilidad, contenido)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.usuario.id, categoria, titulo, descripcion || null, nombreArchivo, mimeType, buffer.length, visibilidad, buffer]
    );

    const [filas] = await pool.query(
      `SELECT id, usuario_id, categoria, titulo, descripcion, nombre_archivo, mime_type, tamano, visibilidad, creado_en
       FROM documentos WHERE id = ?`,
      [resultado.insertId]
    );
    res.status(201).json({
      documento: {
        ...filas[0],
        id: Number(filas[0].id),
        usuario_id: Number(filas[0].usuario_id),
        tamano: Number(filas[0].tamano)
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al guardar el documento' });
  }
});

app.patch('/api/documentos/:id', autenticarToken, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!idValido(id) || !cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Datos inválidos' });
    }
    await asegurarEsquema();
    const [actuales] = await pool.query(
      'SELECT id, titulo, descripcion, visibilidad FROM documentos WHERE id = ? AND usuario_id = ?',
      [id, req.usuario.id]
    );
    if (actuales.length === 0) {
      return res.status(404).json({ error: 'Documento no encontrado' });
    }
    const actual = actuales[0];
    const titulo = req.body.titulo !== undefined ? (textoLimpio(req.body.titulo, 200) || actual.titulo) : actual.titulo;
    const descripcion = req.body.descripcion !== undefined ? textoLimpio(req.body.descripcion, 500) : actual.descripcion;
    const visibilidad = req.body.visibilidad === 'privado'
      ? 'privado'
      : (req.body.visibilidad === 'publico' ? 'publico' : actual.visibilidad);

    await pool.query(
      'UPDATE documentos SET titulo = ?, descripcion = ?, visibilidad = ? WHERE id = ? AND usuario_id = ?',
      [titulo, descripcion || null, visibilidad, id, req.usuario.id]
    );
    const [filas] = await pool.query(
      'SELECT id, usuario_id, categoria, titulo, descripcion, nombre_archivo, mime_type, tamano, visibilidad, creado_en FROM documentos WHERE id = ?',
      [id]
    );
    res.json({ documento: filas[0] });
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar documento' });
  }
});

app.delete('/api/documentos/:id', autenticarToken, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!idValido(id)) {
      return res.status(400).json({ error: 'ID inválido' });
    }
    await asegurarEsquema();
    const [resultado] = await pool.query(
      'DELETE FROM documentos WHERE id = ? AND usuario_id = ?',
      [id, req.usuario.id]
    );
    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'Documento no encontrado' });
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Error al eliminar documento' });
  }
});

app.get('/api/documentos/:id/archivo', autenticarOpcional, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!idValido(id)) {
      return res.status(400).json({ error: 'ID inválido' });
    }
    await asegurarEsquema();
    const [filas] = await pool.query(
      'SELECT id, usuario_id, nombre_archivo, mime_type, tamano, visibilidad, contenido FROM documentos WHERE id = ?',
      [id]
    );
    if (filas.length === 0) {
      return res.status(404).json({ error: 'Documento no encontrado' });
    }
    const doc = filas[0];

    if (doc.visibilidad === 'privado') {
      if (!req.usuario) {
        return res.status(401).json({ error: 'Inicia sesión para ver este documento privado' });
      }
      if (Number(doc.usuario_id) !== Number(req.usuario.id)) {
        const [compartido] = await pool.query(
          'SELECT id FROM mensajes WHERE documento_id = ? AND (usuario1_id = ? OR usuario2_id = ?) LIMIT 1',
          [id, req.usuario.id, req.usuario.id]
        );
        if (compartido.length === 0) {
          return res.status(403).json({ error: 'No tienes permiso para acceder a este documento privado' });
        }
      }
    }

    const configMime = MIME_PERMITIDOS[doc.mime_type] || { inline: false };
    const forzarDescarga = req.query.download === '1' || !configMime.inline;
    const disposicion = forzarDescarga ? 'attachment' : 'inline';
    const nombreSeguro = sanitizarNombreArchivo(doc.nombre_archivo);

    res.set({
      'Content-Type': doc.mime_type,
      'Content-Length': doc.contenido.length,
      'Content-Disposition': `${disposicion}; filename="${nombreSeguro}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': doc.visibilidad === 'privado' ? 'no-store' : 'private, max-age=300'
    });
    res.send(doc.contenido);
  } catch (error) {
    res.status(500).json({ error: 'Error al descargar el documento' });
  }
});

// ==================== CHAT REAL PERSISTENTE (SSE + MySQL) ====================

app.get('/api/chat/usuarios', autenticarToken, async (req, res) => {
  try {
    await asegurarEsquema();
    const [usuarios] = await pool.query(
      `SELECT id, nombre, rol, profesion, ubicacion
       FROM usuarios
       WHERE id <> ?
       ORDER BY nombre ASC, id ASC
       LIMIT 200`,
      [req.usuario.id]
    );

    const [resumenMensajes] = await pool.query(
      `SELECT
         CASE WHEN usuario1_id = ? THEN usuario2_id ELSE usuario1_id END AS otro_id,
         MAX(id) AS ultimo_id,
         SUM(CASE WHEN emisor_id <> ? AND leido_en IS NULL THEN 1 ELSE 0 END) AS no_leidos
       FROM mensajes
       WHERE usuario1_id = ? OR usuario2_id = ?
       GROUP BY otro_id`,
      [req.usuario.id, req.usuario.id, req.usuario.id, req.usuario.id]
    );

    const ultimoIds = resumenMensajes.map(r => Number(r.ultimo_id)).filter(Boolean);
    const ultimosPorId = new Map();
    if (ultimoIds.length > 0) {
      const placeholders = ultimoIds.map(() => '?').join(',');
      const [ultimos] = await pool.query(
        `SELECT id, contenido, emisor_id, creado_en, documento_id FROM mensajes WHERE id IN (${placeholders})`,
        ultimoIds
      );
      for (const m of ultimos) {
        ultimosPorId.set(Number(m.id), m);
      }
    }

    const statsPorUsuario = new Map();
    for (const r of resumenMensajes) {
      const ultimoMsg = ultimosPorId.get(Number(r.ultimo_id));
      statsPorUsuario.set(Number(r.otro_id), {
        no_leidos: Number(r.no_leidos) || 0,
        ultimo_id: Number(r.ultimo_id) || 0,
        ultimo_mensaje: ultimoMsg
          ? (ultimoMsg.contenido || (ultimoMsg.documento_id ? 'Documento adjunto' : ''))
          : '',
        ultimo_en: ultimoMsg ? ultimoMsg.creado_en : null
      });
    }

    const miRol = await obtenerRolUsuario(req.usuario.id);
    const lista = usuarios.map(u => {
      const rolNormalizado = normalizarRol(u.rol);
      const stats = statsPorUsuario.get(Number(u.id)) || {
        no_leidos: 0,
        ultimo_id: 0,
        ultimo_mensaje: '',
        ultimo_en: null
      };
      return {
        id: Number(u.id),
        nombre: u.nombre || 'Usuario',
        rol: rolNormalizado,
        profesion: u.profesion || '',
        ubicacion: u.ubicacion || '',
        es_perfil_opuesto: rolNormalizado !== miRol,
        ...stats
      };
    });

    lista.sort((a, b) => {
      if (b.no_leidos !== a.no_leidos) return b.no_leidos - a.no_leidos;
      if (b.ultimo_id !== a.ultimo_id) return b.ultimo_id - a.ultimo_id;
      if (a.es_perfil_opuesto !== b.es_perfil_opuesto) return a.es_perfil_opuesto ? -1 : 1;
      return a.nombre.localeCompare(b.nombre, 'es');
    });

    res.json({ usuarios: lista });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener contactos del chat' });
  }
});

app.get('/api/chat/mensajes/:usuarioId', autenticarToken, async (req, res) => {
  try {
    const otroUsuarioId = Number(req.params.usuarioId);
    await asegurarEsquema();
    const pareja = await validarParejaChat(req.usuario.id, otroUsuarioId);
    if (pareja.error) {
      return res.status(pareja.status).json({ error: pareja.error });
    }
    const { usuario1, usuario2 } = parConversacion(req.usuario.id, otroUsuarioId);
    const [actualizados] = await pool.query(
      'UPDATE mensajes SET leido_en = CURRENT_TIMESTAMP WHERE usuario1_id = ? AND usuario2_id = ? AND emisor_id <> ? AND leido_en IS NULL',
      [usuario1, usuario2, req.usuario.id]
    );

    if (actualizados.affectedRows > 0) {
      publicarEventoUsuario(otroUsuarioId, 'leido', {
        lector_id: Number(req.usuario.id),
        conversacion_con: Number(req.usuario.id)
      });
    }

    const [filas] = await pool.query(
      `SELECT m.id, m.usuario1_id, m.usuario2_id, m.emisor_id, m.contenido, m.documento_id, m.creado_en, m.leido_en,
              u.nombre AS emisor_nombre, u.rol AS emisor_rol,
              d.titulo AS doc_titulo, d.categoria AS doc_categoria, d.nombre_archivo AS doc_nombre_archivo,
              d.mime_type AS doc_mime_type, d.tamano AS doc_tamano
       FROM mensajes m
       INNER JOIN usuarios u ON u.id = m.emisor_id
       LEFT JOIN documentos d ON d.id = m.documento_id
       WHERE m.usuario1_id = ? AND m.usuario2_id = ?
       ORDER BY m.id DESC LIMIT 150`,
      [usuario1, usuario2]
    );
    res.json({ mensajes: filas.reverse().map(formatearMensaje), usuario: pareja.otro });
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener mensajes' });
  }
});

app.post('/api/chat/mensajes', autenticarToken, async (req, res) => {
  try {
    if (!cuerpoValido(req.body)) {
      return res.status(400).json({ error: 'Mensaje inválido' });
    }
    const receptorId = Number(req.body.receptor_id);
    const documentoId = req.body.documento_id ? Number(req.body.documento_id) : null;
    let contenido = typeof req.body.contenido === 'string' ? req.body.contenido.trim() : '';

    if (documentoId !== null && !idValido(documentoId)) {
      return res.status(400).json({ error: 'Documento adjunto inválido' });
    }
    if (!contenido && !documentoId) {
      return res.status(400).json({ error: 'Escribe un mensaje o adjunta un documento' });
    }
    if (contenido.length > 2000) {
      return res.status(400).json({ error: 'El mensaje debe tener máximo 2000 caracteres' });
    }

    await asegurarEsquema();
    const pareja = await validarParejaChat(req.usuario.id, receptorId);
    if (pareja.error) {
      return res.status(pareja.status).json({ error: pareja.error });
    }

    if (documentoId) {
      const [docs] = await pool.query(
        'SELECT id, titulo FROM documentos WHERE id = ? AND usuario_id = ?',
        [documentoId, req.usuario.id]
      );
      if (docs.length === 0) {
        return res.status(404).json({ error: 'No puedes adjuntar un documento que no es tuyo' });
      }
      if (!contenido) {
        contenido = `Te comparto el documento: ${docs[0].titulo}`;
      }
    }

    const { usuario1, usuario2 } = parConversacion(req.usuario.id, receptorId);
    const [resultado] = await pool.query(
      'INSERT INTO mensajes (usuario1_id, usuario2_id, emisor_id, contenido, documento_id) VALUES (?, ?, ?, ?, ?)',
      [usuario1, usuario2, req.usuario.id, contenido, documentoId]
    );
    const [filas] = await pool.query(
      `SELECT m.id, m.usuario1_id, m.usuario2_id, m.emisor_id, m.contenido, m.documento_id, m.creado_en, m.leido_en,
              u.nombre AS emisor_nombre, u.rol AS emisor_rol,
              d.titulo AS doc_titulo, d.categoria AS doc_categoria, d.nombre_archivo AS doc_nombre_archivo,
              d.mime_type AS doc_mime_type, d.tamano AS doc_tamano
       FROM mensajes m
       INNER JOIN usuarios u ON u.id = m.emisor_id
       LEFT JOIN documentos d ON d.id = m.documento_id
       WHERE m.id = ?`,
      [resultado.insertId]
    );
    const mensaje = formatearMensaje(filas[0]);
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

  let ultimoId = Number(req.query.desde_id) || 0;
  try {
    if (!ultimoId) {
      const [filas] = await pool.query(
        'SELECT COALESCE(MAX(id), 0) AS ultimo FROM mensajes WHERE usuario1_id = ? OR usuario2_id = ?',
        [req.usuario.id, req.usuario.id]
      );
      ultimoId = Number(filas[0].ultimo) || 0;
    }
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
        `SELECT m.id, m.usuario1_id, m.usuario2_id, m.emisor_id, m.contenido, m.documento_id, m.creado_en, m.leido_en,
                u.nombre AS emisor_nombre, u.rol AS emisor_rol,
                d.titulo AS doc_titulo, d.categoria AS doc_categoria, d.nombre_archivo AS doc_nombre_archivo,
                d.mime_type AS doc_mime_type, d.tamano AS doc_tamano
         FROM mensajes m
         INNER JOIN usuarios u ON u.id = m.emisor_id
         LEFT JOIN documentos d ON d.id = m.documento_id
         WHERE (m.usuario1_id = ? OR m.usuario2_id = ?) AND m.id > ?
         ORDER BY m.id ASC LIMIT 100`,
        [req.usuario.id, req.usuario.id, cliente.ultimoId]
      );
      for (const fila of filas) {
        if (Number(fila.id) > cliente.ultimoId) {
          cliente.ultimoId = Number(fila.id);
          enviarEventoChat(cliente, 'mensaje', formatearMensaje(fila));
        }
      }
    } catch (error) {
      if (cliente.activo) enviarEventoChat(cliente, 'error', { error: 'Reconectando chat' });
    } finally {
      sondeando = false;
    }
  }, 3000);

  const limpiar = () => {
    if (!cliente.activo) return;
    cliente.activo = false;
    clearInterval(latido);
    clearInterval(sondeo);
    clientes.delete(cliente);
    if (clientes.size === 0) clientesChat.delete(Number(req.usuario.id));
  };

  req.on('close', limpiar);
  enviarEventoChat(cliente, 'conectado', { ok: true, ultimo_id: ultimoId });
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'El archivo excede el tamaño máximo permitido (4 MB)' });
  }
  res.status(500).json({ error: 'Error interno del servidor' });
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});

asegurarEsquema().catch(error => {
  console.error('No se pudo preparar el esquema de la base de datos:', error.message);
});
