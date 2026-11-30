let token = localStorage.getItem('empleo_token') || '';
let usuarioActual = null;
let vistaActual = 'vacantes';
let pendingAction = null;

let vacantesPublicas = [];
let talentoPublico = [];
let misDocumentos = [];
let misVacantes = [];

let chatContactos = [];
let chatUsuarioSeleccionado = 0;
let chatDocumentoAdjunto = null;
let chatAbortController = null;
let chatReintento = null;
let chatSyncInterval = null;
let ultimoMensajeIdGlobal = 0;
const mensajesRenderizados = new Set();

const MAX_BYTES_DOC = 4 * 1024 * 1024;
const CATEGORIA_LABELS = {
  curriculum: 'Currículum (CV)',
  titulo: 'Título / Diploma',
  identificacion: 'Identificación',
  certificado: 'Certificado',
  portafolio: 'Portafolio',
  especificacion_trabajo: 'Especificación de trabajo',
  otro: 'Documento'
};

const EXTENSION_MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

// Elementos generales y navegación
const heroBanner = document.getElementById('hero-banner');
const navPills = document.querySelectorAll('.nav-pill');
const chatUnreadBadge = document.getElementById('chat-unread-badge');
const guestActions = document.getElementById('guest-actions');
const userActions = document.getElementById('user-actions');
const userBadge = document.getElementById('user-badge');
const btnLogout = document.getElementById('btn-logout');

const vistas = {
  vacantes: document.getElementById('vista-vacantes'),
  talento: document.getElementById('vista-talento'),
  panel: document.getElementById('vista-panel'),
  chat: document.getElementById('vista-chat')
};

// Estadísticas públicas
const statVacantes = document.getElementById('stat-vacantes');
const statTrabajadores = document.getElementById('stat-trabajadores');
const statDocumentos = document.getElementById('stat-documentos');
const statSolicitantes = document.getElementById('stat-solicitantes');

// Vacantes públicas
const vacBuscar = document.getElementById('vac-buscar');
const vacFiltroModo = document.getElementById('vac-filtro-modo');
const vacFiltroContrato = document.getElementById('vac-filtro-contrato');
const vacantesPublicCount = document.getElementById('vacantes-public-count');
const vacantesPublicLista = document.getElementById('vacantes-public-lista');

// Talento público
const talentoBuscar = document.getElementById('talento-buscar');
const talentoCount = document.getElementById('talento-count');
const talentoLista = document.getElementById('talento-lista');

// Panel personal, perfil y documentos
const welcomeEyebrow = document.getElementById('welcome-eyebrow');
const welcomeTitle = document.getElementById('welcome-title');
const welcomeSubtitle = document.getElementById('welcome-subtitle');
const perfilRolPill = document.getElementById('perfil-rol-pill');
const labelPerfilProfesion = document.getElementById('label-perfil-profesion');
const formPerfil = document.getElementById('form-perfil');
const perfilMsg = document.getElementById('perfil-msg');

const formDocumento = document.getElementById('form-documento');
const docCategoria = document.getElementById('doc-categoria');
const docVisibilidad = document.getElementById('doc-visibilidad');
const docPrivacyHint = document.getElementById('doc-privacy-hint');
const docArchivo = document.getElementById('doc-archivo');
const docArchivoLabel = document.getElementById('doc-archivo-label');
const docDropzone = document.querySelector('.file-dropzone');
const docMsg = document.getElementById('doc-msg');
const misDocsCount = document.getElementById('mis-docs-count');
const misDocumentosLista = document.getElementById('mis-documentos-lista');

// Vacantes del solicitante
const seccionVacantesSolicitante = document.getElementById('seccion-vacantes-solicitante');
const formVacante = document.getElementById('form-vacante');
const formVacanteHeading = document.getElementById('form-vacante-heading');
const btnCancelarEdicionVacante = document.getElementById('btn-cancelar-edicion-vacante');
const btnGuardarVacante = document.getElementById('btn-guardar-vacante');
const vacanteFormMsg = document.getElementById('vacante-form-msg');
const misVacantesCount = document.getElementById('mis-vacantes-count');
const misVacantesLista = document.getElementById('mis-vacantes-lista');

// Chat real
const chatEstado = document.getElementById('chat-estado');
const chatBuscarContacto = document.getElementById('chat-buscar-contacto');
const chatContactosLista = document.getElementById('chat-contactos-lista');
const chatActivoNombre = document.getElementById('chat-activo-nombre');
const chatActivoMeta = document.getElementById('chat-activo-meta');
const btnVerPerfilChat = document.getElementById('btn-ver-perfil-chat');
const chatMensajes = document.getElementById('chat-mensajes');
const chatDocPicker = document.getElementById('chat-doc-picker');
const chatAdjuntoBar = document.getElementById('chat-adjunto-bar');
const chatAdjuntoNombre = document.getElementById('chat-adjunto-nombre');
const btnQuitarAdjunto = document.getElementById('btn-quitar-adjunto');
const formChat = document.getElementById('form-chat');
const chatInput = document.getElementById('chat-input');
const btnEnviarChat = document.getElementById('btn-enviar-chat');

// Modales
const modalAuth = document.getElementById('modal-auth');
const authContextMsg = document.getElementById('auth-context-msg');
const tabLogin = document.getElementById('tab-login');
const tabRegistro = document.getElementById('tab-registro');
const formLogin = document.getElementById('form-login');
const formRegistro = document.getElementById('form-registro');
const authMsg = document.getElementById('auth-msg');

const modalDetalle = document.getElementById('modal-detalle');
const modalDetalleBody = document.getElementById('modal-detalle-body');

// ==================== UTILIDADES ====================

function headersAuth(conJson = true) {
  const headers = {};
  if (conJson) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function esSolicitante(rol) {
  return rol === 'solicitante' || rol === 'contratista';
}

function etiquetaRol(rol) {
  return esSolicitante(rol) ? 'Solicitante' : 'Trabajador';
}

function etiquetaCategoria(cat) {
  return CATEGORIA_LABELS[cat] || 'Documento';
}

function formatearTamano(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function formatearFecha(fechaStr) {
  if (!fechaStr) return '';
  const fecha = new Date(fechaStr);
  if (Number.isNaN(fecha.getTime())) return '';
  return fecha.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatearHora(fechaStr) {
  if (!fechaStr) return '';
  const fecha = new Date(fechaStr);
  if (Number.isNaN(fecha.getTime())) return '';
  return fecha.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

function inicializarTextos(nombre) {
  const partes = String(nombre || 'U').trim().split(/\s+/);
  return partes.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || 'U';
}

function ponerMsgInline(el, texto, tipo = '') {
  if (!el) return;
  el.textContent = texto;
  el.className = `inline-msg ${tipo}`.trim();
}

function ponerMsgAuth(texto, tipo = '') {
  authMsg.textContent = texto;
  authMsg.className = `msg ${tipo}`.trim();
}

function abrirModal(modal) {
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function cerrarModal(modal) {
  modal.classList.add('hidden');
  if (modalAuth.classList.contains('hidden') && modalDetalle.classList.contains('hidden')) {
    document.body.style.overflow = '';
  }
}

function crearBoton(texto, clase, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `btn ${clase}`;
  btn.textContent = texto;
  btn.addEventListener('click', onClick);
  return btn;
}

function crearTag(texto, claseExtra = '') {
  const span = document.createElement('span');
  span.className = `tag ${claseExtra}`.trim();
  span.textContent = texto;
  return span;
}

async function abrirDocumento(docId, nombreArchivo = 'documento') {
  try {
    const res = await fetch(`/api/documentos/${docId}/archivo`, {
      headers: headersAuth(false)
    });
    if (!res.ok) {
      let errMsg = 'No se pudo abrir el documento';
      try {
        const data = await res.json();
        if (data.error) errMsg = data.error;
      } catch (_) {}
      alert(errMsg);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const puedePrevisualizar = blob.type === 'application/pdf' || blob.type.startsWith('image/');
    if (puedePrevisualizar) {
      const win = window.open(url, '_blank', 'noopener');
      if (!win) {
        const a = document.createElement('a');
        a.href = url;
        a.download = nombreArchivo;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.download = nombreArchivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    alert('Error al descargar el documento');
  }
}

// ==================== NAVEGACIÓN Y AUTH GATE ====================

function mostrarTabAuth(tab) {
  const esLogin = tab === 'login';
  tabLogin.classList.toggle('active', esLogin);
  tabRegistro.classList.toggle('active', !esLogin);
  tabLogin.setAttribute('aria-selected', String(esLogin));
  tabRegistro.setAttribute('aria-selected', String(!esLogin));
  formLogin.classList.toggle('hidden', !esLogin);
  formRegistro.classList.toggle('hidden', esLogin);
  ponerMsgAuth('');
}

function solicitarAuth({
  tab = 'registro',
  rolSugerido = '',
  mensaje = 'Inicia sesión o regístrate para subir documentos, publicar vacantes o enviar mensajes reales.',
  onSuccess = null
} = {}) {
  pendingAction = typeof onSuccess === 'function' ? onSuccess : null;
  authContextMsg.textContent = mensaje;
  mostrarTabAuth(tab);
  if (rolSugerido) {
    const radio = formRegistro.querySelector(`input[name="rol"][value="${rolSugerido}"]`);
    if (radio) radio.checked = true;
  }
  abrirModal(modalAuth);
}

function cambiarVista(nombre) {
  if ((nombre === 'panel' || nombre === 'chat') && !usuarioActual) {
    const msg = nombre === 'chat'
      ? 'Regístrate o inicia sesión para enviar mensajes reales a otra persona.'
      : 'Regístrate o inicia sesión para acceder a tu panel y subir documentos.';
    solicitarAuth({
      tab: 'registro',
      mensaje: msg,
      onSuccess: () => cambiarVista(nombre)
    });
    return;
  }

  vistaActual = nombre;
  for (const [clave, seccion] of Object.entries(vistas)) {
    seccion.classList.toggle('hidden', clave !== nombre);
  }
  navPills.forEach(pill => {
    pill.classList.toggle('active', pill.dataset.view === nombre);
  });

  if (nombre === 'vacantes') cargarVacantesPublicas();
  if (nombre === 'talento') cargarTalentoPublico();
  if (nombre === 'panel' && usuarioActual) {
    cargarMisDocumentos();
    if (esSolicitante(usuarioActual.rol)) cargarMisVacantes();
  }
  if (nombre === 'chat' && usuarioActual) {
    cargarChatUsuarios();
    if (chatUsuarioSeleccionado) cargarMensajesChat();
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ==================== CARGA PÚBLICA (SIN REGISTRO) ====================

async function cargarResumenPublico() {
  try {
    const res = await fetch('/api/public/resumen');
    if (!res.ok) return;
    const data = await res.json();
    statVacantes.textContent = String(data.vacantes ?? 0);
    statTrabajadores.textContent = String(data.trabajadores ?? 0);
    statDocumentos.textContent = String(data.documentos ?? 0);
    statSolicitantes.textContent = String(data.solicitantes ?? 0);
  } catch (_) {}
}

function renderizarTarjetaVacante(v) {
  const card = document.createElement('article');
  card.className = 'listing-card';

  const body = document.createElement('div');
  const top = document.createElement('div');
  top.className = 'listing-top';

  const titleWrap = document.createElement('div');
  const tags = document.createElement('div');
  tags.className = 'tag-row';
  tags.appendChild(crearTag(v.modo || 'Presencial'));
  tags.appendChild(crearTag(v.tipo_contrato || 'Tiempo completo', 'tag-muted'));
  if (v.salario) tags.appendChild(crearTag(v.salario, 'tag-success'));

  const h3 = document.createElement('h3');
  h3.textContent = v.titulo;

  const sub = document.createElement('p');
  sub.className = 'listing-subtitle';
  sub.textContent = `${v.tema || 'General'} · Publicado por ${v.autor_nombre}`;

  titleWrap.append(tags, h3, sub);
  const avatar = document.createElement('span');
  avatar.className = 'avatar-circle';
  avatar.textContent = inicializarTextos(v.tema || v.autor_nombre);
  top.append(titleWrap, avatar);

  const facts = document.createElement('div');
  facts.className = 'listing-facts';
  if (v.ubicacion) {
    const loc = document.createElement('span');
    loc.className = 'listing-fact';
    loc.textContent = `Ubicación: ${v.ubicacion}`;
    facts.appendChild(loc);
  }
  const fecha = formatearFecha(v.actualizado_en);
  if (fecha) {
    const f = document.createElement('span');
    f.className = 'listing-fact';
    f.textContent = `Actualizado: ${fecha}`;
    facts.appendChild(f);
  }

  const desc = document.createElement('p');
  desc.className = 'listing-desc';
  desc.textContent = v.descripcion || v.especificaciones || v.requisitos || 'Sin descripción adicional.';

  body.append(top, facts, desc);

  const footer = document.createElement('div');
  footer.className = 'listing-footer';
  footer.appendChild(crearBoton('Ver especificaciones', 'btn-secondary btn-sm', () => abrirDetalleVacante(v)));

  const esPropia = usuarioActual && Number(usuarioActual.id) === Number(v.usuario_id);
  if (!esPropia) {
    footer.appendChild(crearBoton('Contactar', 'btn-primary btn-sm', () => iniciarContactoCon(v.usuario_id, v.autor_nombre)));
  } else {
    footer.appendChild(crearBoton('Editar en Mi Panel', 'btn-primary btn-sm', () => {
      cambiarVista('panel');
      cargarVacanteEnFormulario(v);
    }));
  }

  card.append(body, footer);
  return card;
}

async function cargarVacantesPublicas() {
  try {
    const params = new URLSearchParams();
    if (vacBuscar.value.trim()) params.set('q', vacBuscar.value.trim());
    if (vacFiltroModo.value) params.set('modo', vacFiltroModo.value);
    if (vacFiltroContrato.value) params.set('contrato', vacFiltroContrato.value);

    const res = await fetch(`/api/vacantes?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las vacantes');

    vacantesPublicas = data.vacantes || [];
    vacantesPublicLista.innerHTML = '';
    vacantesPublicCount.textContent = `${vacantesPublicas.length} ${vacantesPublicas.length === 1 ? 'vacante disponible' : 'vacantes disponibles'}`;

    if (vacantesPublicas.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No hay vacantes que coincidan con tu búsqueda todavía.';
      vacantesPublicLista.appendChild(empty);
      return;
    }

    for (const v of vacantesPublicas) {
      vacantesPublicLista.appendChild(renderizarTarjetaVacante(v));
    }
  } catch (error) {
    vacantesPublicLista.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = error.message;
    vacantesPublicLista.appendChild(empty);
  }
}

function renderizarTarjetaTalento(persona) {
  const card = document.createElement('article');
  card.className = 'listing-card';

  const body = document.createElement('div');
  const top = document.createElement('div');
  top.className = 'listing-top';

  const titleWrap = document.createElement('div');
  const tags = document.createElement('div');
  tags.className = 'tag-row';
  tags.appendChild(crearTag('Trabajador'));
  if (persona.disponibilidad) tags.appendChild(crearTag(persona.disponibilidad, 'tag-success'));

  const h3 = document.createElement('h3');
  h3.textContent = persona.nombre;

  const sub = document.createElement('p');
  sub.className = 'listing-subtitle';
  sub.textContent = persona.profesion || 'Perfil profesional en crecimiento';

  titleWrap.append(tags, h3, sub);
  const avatar = document.createElement('span');
  avatar.className = 'avatar-circle';
  avatar.textContent = inicializarTextos(persona.nombre);
  top.append(titleWrap, avatar);

  const facts = document.createElement('div');
  facts.className = 'listing-facts';
  if (persona.ubicacion) {
    const loc = document.createElement('span');
    loc.className = 'listing-fact';
    loc.textContent = `Ubicación: ${persona.ubicacion}`;
    facts.appendChild(loc);
  }
  const docCount = document.createElement('span');
  docCount.className = 'listing-fact';
  docCount.textContent = `${persona.documentos.length} ${persona.documentos.length === 1 ? 'documento público' : 'documentos públicos'}`;
  facts.appendChild(docCount);

  const bio = document.createElement('p');
  bio.className = 'listing-desc';
  bio.textContent = persona.biografia || 'Trabajador registrado disponible para escuchar propuestas laborales.';

  body.append(top, facts, bio);

  if (persona.documentos.length > 0) {
    const docBadges = document.createElement('div');
    docBadges.className = 'docs-badges';
    const vistos = new Set();
    for (const d of persona.documentos) {
      if (vistos.has(d.categoria)) continue;
      vistos.add(d.categoria);
      docBadges.appendChild(crearTag(etiquetaCategoria(d.categoria), 'tag-muted'));
    }
    body.appendChild(docBadges);
  }

  const footer = document.createElement('div');
  footer.className = 'listing-footer';
  footer.appendChild(crearBoton('Ver perfil y documentos', 'btn-secondary btn-sm', () => abrirDetalleTalento(persona)));

  const esPropio = usuarioActual && Number(usuarioActual.id) === Number(persona.id);
  if (!esPropio) {
    footer.appendChild(crearBoton('Contactar', 'btn-primary btn-sm', () => iniciarContactoCon(persona.id, persona.nombre)));
  }

  card.append(body, footer);
  return card;
}

async function cargarTalentoPublico() {
  try {
    const params = new URLSearchParams();
    if (talentoBuscar.value.trim()) params.set('q', talentoBuscar.value.trim());

    const res = await fetch(`/api/talento?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los trabajadores');

    talentoPublico = data.talento || [];
    talentoLista.innerHTML = '';
    talentoCount.textContent = `${talentoPublico.length} ${talentoPublico.length === 1 ? 'trabajador registrado' : 'trabajadores registrados'}`;

    if (talentoPublico.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Aún no hay trabajadores que coincidan con tu búsqueda.';
      talentoLista.appendChild(empty);
      return;
    }

    for (const persona of talentoPublico) {
      talentoLista.appendChild(renderizarTarjetaTalento(persona));
    }
  } catch (error) {
    talentoLista.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = error.message;
    talentoLista.appendChild(empty);
  }
}

// ==================== MODALES DE DETALLE ====================

function crearSeccionDetalle(titulo, contenido) {
  const sec = document.createElement('div');
  sec.className = 'detail-section';
  const h3 = document.createElement('h3');
  h3.textContent = titulo;
  const p = document.createElement('p');
  p.className = 'detail-text';
  p.textContent = contenido;
  sec.append(h3, p);
  return sec;
}

function abrirDetalleVacante(v) {
  modalDetalleBody.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'detail-header';
  const tags = document.createElement('div');
  tags.className = 'tag-row';
  tags.appendChild(crearTag(v.modo || 'Presencial'));
  tags.appendChild(crearTag(v.tipo_contrato || 'Tiempo completo', 'tag-muted'));
  if (v.salario) tags.appendChild(crearTag(v.salario, 'tag-success'));

  const h2 = document.createElement('h2');
  h2.id = 'modal-detalle-title';
  h2.textContent = v.titulo;

  const sub = document.createElement('p');
  sub.className = 'muted';
  sub.textContent = `${v.tema || 'General'}${v.ubicacion ? ` · ${v.ubicacion}` : ''} · Publicado por ${v.autor_nombre}`;
  header.append(tags, h2, sub);
  modalDetalleBody.appendChild(header);

  if (v.descripcion) modalDetalleBody.appendChild(crearSeccionDetalle('Descripción del puesto', v.descripcion));
  if (v.requisitos) modalDetalleBody.appendChild(crearSeccionDetalle('Requisitos', v.requisitos));
  if (v.especificaciones) modalDetalleBody.appendChild(crearSeccionDetalle('Especificaciones normales del trabajo', v.especificaciones));

  const actions = document.createElement('div');
  actions.className = 'detail-actions';
  const esPropia = usuarioActual && Number(usuarioActual.id) === Number(v.usuario_id);
  if (!esPropia) {
    actions.appendChild(crearBoton(`Contactar a ${v.autor_nombre} por chat real`, 'btn-primary', () => {
      cerrarModal(modalDetalle);
      iniciarContactoCon(v.usuario_id, v.autor_nombre);
    }));
  }
  actions.appendChild(crearBoton('Cerrar', 'btn-secondary', () => cerrarModal(modalDetalle)));
  modalDetalleBody.appendChild(actions);

  abrirModal(modalDetalle);
}

function abrirDetalleTalento(persona) {
  modalDetalleBody.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'detail-header';
  const tags = document.createElement('div');
  tags.className = 'tag-row';
  tags.appendChild(crearTag('Trabajador'));
  if (persona.disponibilidad) tags.appendChild(crearTag(persona.disponibilidad, 'tag-success'));

  const h2 = document.createElement('h2');
  h2.id = 'modal-detalle-title';
  h2.textContent = persona.nombre;

  const sub = document.createElement('p');
  sub.className = 'muted';
  sub.textContent = `${persona.profesion || 'Trabajador'}${persona.ubicacion ? ` · ${persona.ubicacion}` : ''}`;
  header.append(tags, h2, sub);
  modalDetalleBody.appendChild(header);

  modalDetalleBody.appendChild(crearSeccionDetalle(
    'Perfil profesional',
    persona.biografia || 'Este trabajador aún no agregó una descripción extensa, pero puedes escribirle directamente.'
  ));

  const docsSec = document.createElement('div');
  docsSec.className = 'detail-section';
  const docsH3 = document.createElement('h3');
  docsH3.textContent = `Documentos públicos (${persona.documentos.length})`;
  docsSec.appendChild(docsH3);

  if (persona.documentos.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted small-text';
    p.textContent = 'No hay documentos públicos cargados todavía. Puedes solicitarle su CV o comprobantes por el chat real.';
    docsSec.appendChild(p);
  } else {
    const list = document.createElement('div');
    list.className = 'docs-list';
    for (const doc of persona.documentos) {
      const item = document.createElement('div');
      item.className = 'doc-item';

      const info = document.createElement('div');
      info.className = 'doc-info';
      const title = document.createElement('h4');
      title.textContent = doc.titulo;
      const meta = document.createElement('p');
      meta.className = 'doc-meta';
      meta.textContent = `${etiquetaCategoria(doc.categoria)} · ${doc.nombre_archivo} · ${formatearTamano(doc.tamano)}`;
      info.append(title, meta);
      if (doc.descripcion) {
        const desc = document.createElement('p');
        desc.className = 'doc-meta';
        desc.textContent = doc.descripcion;
        info.appendChild(desc);
      }

      const actionsDoc = document.createElement('div');
      actionsDoc.className = 'doc-actions';
      actionsDoc.appendChild(crearBoton('Ver / Descargar', 'btn-secondary btn-sm', () => abrirDocumento(doc.id, doc.nombre_archivo)));

      item.append(info, actionsDoc);
      list.appendChild(item);
    }
    docsSec.appendChild(list);
  }
  modalDetalleBody.appendChild(docsSec);

  const actions = document.createElement('div');
  actions.className = 'detail-actions';
  const esPropio = usuarioActual && Number(usuarioActual.id) === Number(persona.id);
  if (!esPropio) {
    actions.appendChild(crearBoton(`Chatear con ${persona.nombre}`, 'btn-primary', () => {
      cerrarModal(modalDetalle);
      iniciarContactoCon(persona.id, persona.nombre);
    }));
  }
  actions.appendChild(crearBoton('Cerrar', 'btn-secondary', () => cerrarModal(modalDetalle)));
  modalDetalleBody.appendChild(actions);

  abrirModal(modalDetalle);
}

// ==================== SESIÓN Y PANEL PERSONAL ====================

function iniciarContactoCon(usuarioId, nombreDestino) {
  const id = Number(usuarioId);
  if (!id) return;
  if (!usuarioActual) {
    solicitarAuth({
      tab: 'registro',
      mensaje: `Regístrate o inicia sesión para enviar mensajes reales a ${nombreDestino || 'esta persona'}.`,
      onSuccess: () => iniciarContactoCon(id, nombreDestino)
    });
    return;
  }
  if (id === Number(usuarioActual.id)) return;
  chatUsuarioSeleccionado = id;
  cambiarVista('chat');
}

function llenarFormularioPerfil(usuario) {
  document.getElementById('perfil-nombre').value = usuario.nombre || '';
  document.getElementById('perfil-profesion').value = usuario.profesion || '';
  document.getElementById('perfil-ubicacion').value = usuario.ubicacion || '';
  document.getElementById('perfil-disponibilidad').value = usuario.disponibilidad || '';
  document.getElementById('perfil-biografia').value = usuario.biografia || '';
}

function mostrarSesion(usuario, { redirigirPanel = false } = {}) {
  usuarioActual = { ...usuario, rol: esSolicitante(usuario.rol) ? 'solicitante' : 'trabajador' };
  const solicitante = esSolicitante(usuarioActual.rol);

  guestActions.classList.add('hidden');
  userActions.classList.remove('hidden');
  heroBanner.classList.add('hidden');

  userBadge.textContent = `${usuarioActual.nombre} · ${etiquetaRol(usuarioActual.rol)}`;
  welcomeEyebrow.textContent = solicitante ? 'Panel del solicitante' : 'Panel del trabajador';
  welcomeTitle.textContent = `Hola, ${usuarioActual.nombre}`;
  welcomeSubtitle.textContent = solicitante
    ? 'Publica trabajos con sus requisitos y especificaciones, sube documentos y chatea con trabajadores.'
    : 'Sube tus títulos, currículum e identificaciones para postularte y chatear en tiempo real con solicitantes.';
  perfilRolPill.textContent = etiquetaRol(usuarioActual.rol);
  labelPerfilProfesion.textContent = solicitante ? 'Empresa o giro principal' : 'Profesión u oficio';

  seccionVacantesSolicitante.classList.toggle('hidden', !solicitante);
  llenarFormularioPerfil(usuarioActual);

  cargarMisDocumentos();
  if (solicitante) cargarMisVacantes();
  cargarChatUsuarios();
  conectarChat();
  iniciarSyncChatPeriodico();

  if (pendingAction) {
    const accion = pendingAction;
    pendingAction = null;
    accion();
  } else if (redirigirPanel) {
    cambiarVista('panel');
  }
}

function mostrarInvitado(mensaje = '') {
  detenerChat();
  usuarioActual = null;
  token = '';
  misDocumentos = [];
  misVacantes = [];
  chatContactos = [];
  chatUsuarioSeleccionado = 0;
  chatDocumentoAdjunto = null;
  ultimoMensajeIdGlobal = 0;
  localStorage.removeItem('empleo_token');

  guestActions.classList.remove('hidden');
  userActions.classList.add('hidden');
  heroBanner.classList.remove('hidden');
  actualizarBadgeNoLeidos(0);

  if (vistaActual === 'panel' || vistaActual === 'chat') {
    cambiarVista('vacantes');
  }
  if (mensaje) {
    solicitarAuth({ tab: 'login', mensaje });
  }
}

// ==================== DOCUMENTOS DEL USUARIO ====================

function actualizarSelectorDocsChat() {
  chatDocPicker.innerHTML = '';
  const def = document.createElement('option');
  def.value = '';
  def.textContent = misDocumentos.length > 0 ? '+ Adjuntar doc' : 'Sin docs subidos';
  chatDocPicker.appendChild(def);
  for (const doc of misDocumentos) {
    const opt = document.createElement('option');
    opt.value = String(doc.id);
    opt.textContent = `${etiquetaCategoria(doc.categoria)}: ${doc.titulo}`;
    chatDocPicker.appendChild(opt);
  }
  chatDocPicker.disabled = !chatUsuarioSeleccionado || misDocumentos.length === 0;
}

function renderizarMiDocumento(doc) {
  const item = document.createElement('div');
  item.className = 'doc-item';

  const info = document.createElement('div');
  info.className = 'doc-info';

  const tags = document.createElement('div');
  tags.className = 'tag-row';
  tags.appendChild(crearTag(etiquetaCategoria(doc.categoria)));
  tags.appendChild(crearTag(
    doc.visibilidad === 'privado' ? 'Privado' : 'Público',
    doc.visibilidad === 'privado' ? 'tag-warning' : 'tag-success'
  ));

  const title = document.createElement('h4');
  title.textContent = doc.titulo;

  const meta = document.createElement('p');
  meta.className = 'doc-meta';
  meta.textContent = `${doc.nombre_archivo} · ${formatearTamano(doc.tamano)} · ${formatearFecha(doc.creado_en)}`;

  info.append(tags, title, meta);
  if (doc.descripcion) {
    const desc = document.createElement('p');
    desc.className = 'doc-meta';
    desc.textContent = doc.descripcion;
    info.appendChild(desc);
  }

  const actions = document.createElement('div');
  actions.className = 'doc-actions';

  actions.appendChild(crearBoton('Ver', 'btn-secondary btn-sm', () => abrirDocumento(doc.id, doc.nombre_archivo)));

  const siguienteVis = doc.visibilidad === 'privado' ? 'publico' : 'privado';
  actions.appendChild(crearBoton(
    doc.visibilidad === 'privado' ? 'Hacer público' : 'Hacer privado',
    'btn-secondary btn-sm',
    async () => {
      const res = await fetch(`/api/documentos/${doc.id}`, {
        method: 'PATCH',
        headers: headersAuth(),
        body: JSON.stringify({ visibilidad: siguienteVis })
      });
      if (res.ok) {
        await cargarMisDocumentos();
        cargarResumenPublico();
        cargarTalentoPublico();
      }
    }
  ));

  actions.appendChild(crearBoton('Eliminar', 'btn-danger', async () => {
    const res = await fetch(`/api/documentos/${doc.id}`, {
      method: 'DELETE',
      headers: headersAuth()
    });
    if (res.ok) {
      await cargarMisDocumentos();
      cargarResumenPublico();
      cargarTalentoPublico();
    }
  }));

  item.append(info, actions);
  return item;
}

async function cargarMisDocumentos() {
  if (!usuarioActual) return;
  try {
    const res = await fetch('/api/documentos/mios', { headers: headersAuth() });
    if (res.status === 401 || res.status === 403) {
      mostrarInvitado('Tu sesión ha expirado. Inicia sesión nuevamente.');
      return;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error al cargar documentos');

    misDocumentos = data.documentos || [];
    misDocsCount.textContent = `${misDocumentos.length} ${misDocumentos.length === 1 ? 'archivo' : 'archivos'}`;
    misDocumentosLista.innerHTML = '';

    if (misDocumentos.length === 0) {
      const vacio = document.createElement('div');
      vacio.className = 'empty-state';
      vacio.textContent = 'Aún no has subido documentos. Sube tu CV, títulos, identificaciones o especificaciones arriba.';
      misDocumentosLista.appendChild(vacio);
    } else {
      for (const doc of misDocumentos) {
        misDocumentosLista.appendChild(renderizarMiDocumento(doc));
      }
    }
    actualizarSelectorDocsChat();
  } catch (error) {
    ponerMsgInline(docMsg, error.message, 'error');
  }
}

function leerArchivoBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado'));
    reader.readAsDataURL(file);
  });
}

// ==================== VACANTES DEL SOLICITANTE ====================

function limpiarFormularioVacante() {
  document.getElementById('vac-edit-id').value = '';
  formVacante.reset();
  formVacanteHeading.textContent = 'Publicar trabajo y especificaciones';
  btnGuardarVacante.textContent = 'Publicar vacante';
  btnCancelarEdicionVacante.classList.add('hidden');
  ponerMsgInline(vacanteFormMsg, '');
}

function cargarVacanteEnFormulario(v) {
  document.getElementById('vac-edit-id').value = String(v.id);
  document.getElementById('vac-titulo').value = v.titulo || '';
  document.getElementById('vac-tema').value = v.tema || '';
  document.getElementById('vac-modo').value = v.modo || 'Presencial';
  document.getElementById('vac-contrato').value = v.tipo_contrato || 'Tiempo completo';
  document.getElementById('vac-salario').value = v.salario || '';
  document.getElementById('vac-ubicacion').value = v.ubicacion || '';
  document.getElementById('vac-desc').value = v.descripcion || '';
  document.getElementById('vac-requisitos').value = v.requisitos || '';
  document.getElementById('vac-especificaciones').value = v.especificaciones || '';
  formVacanteHeading.textContent = 'Editar vacante';
  btnGuardarVacante.textContent = 'Guardar cambios';
  btnCancelarEdicionVacante.classList.remove('hidden');
  seccionVacantesSolicitante.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderizarMiVacante(v) {
  const item = document.createElement('article');
  item.className = 'vacante-item';

  const content = document.createElement('div');
  content.className = 'vacante-content';

  const tags = document.createElement('div');
  tags.className = 'tag-row';
  tags.appendChild(crearTag(
    v.estado === 'cerrada' ? 'Cerrada' : 'Activa',
    v.estado === 'cerrada' ? 'tag-danger' : 'tag-success'
  ));
  tags.appendChild(crearTag(v.modo || 'Presencial'));
  tags.appendChild(crearTag(v.tipo_contrato || 'Tiempo completo', 'tag-muted'));
  if (v.salario) tags.appendChild(crearTag(v.salario, 'tag-muted'));

  const h4 = document.createElement('h4');
  h4.textContent = v.titulo;

  const meta = document.createElement('p');
  meta.className = 'vacante-meta';
  meta.textContent = `${v.tema || 'General'}${v.ubicacion ? ` · ${v.ubicacion}` : ''}`;

  content.append(tags, h4, meta);

  const actions = document.createElement('div');
  actions.className = 'vacante-acciones';
  actions.appendChild(crearBoton('Editar', 'btn-secondary btn-sm', () => cargarVacanteEnFormulario(v)));

  const siguienteEstado = v.estado === 'cerrada' ? 'activa' : 'cerrada';
  actions.appendChild(crearBoton(
    v.estado === 'cerrada' ? 'Reabrir' : 'Cerrar',
    'btn-secondary btn-sm',
    async () => {
      const res = await fetch(`/api/vacantes/${v.id}`, {
        method: 'PUT',
        headers: headersAuth(),
        body: JSON.stringify({ estado: siguienteEstado })
      });
      if (res.ok) {
        await cargarMisVacantes();
        cargarVacantesPublicas();
        cargarResumenPublico();
      }
    }
  ));

  actions.appendChild(crearBoton('Eliminar', 'btn-danger', async () => {
    const res = await fetch(`/api/vacantes/${v.id}`, {
      method: 'DELETE',
      headers: headersAuth()
    });
    if (res.ok) {
      if (document.getElementById('vac-edit-id').value === String(v.id)) {
        limpiarFormularioVacante();
      }
      await cargarMisVacantes();
      cargarVacantesPublicas();
      cargarResumenPublico();
    }
  }));

  item.append(content, actions);
  return item;
}

async function cargarMisVacantes() {
  if (!usuarioActual || !esSolicitante(usuarioActual.rol)) return;
  try {
    const res = await fetch('/api/vacantes?mias=1', { headers: headersAuth() });
    if (!res.ok) return;
    const data = await res.json();
    misVacantes = data.vacantes || [];
    misVacantesCount.textContent = `${misVacantes.length} ${misVacantes.length === 1 ? 'vacante' : 'vacantes'}`;
    misVacantesLista.innerHTML = '';

    if (misVacantes.length === 0) {
      const vacio = document.createElement('div');
      vacio.className = 'empty-state';
      vacio.textContent = 'Todavía no has publicado vacantes. Usa el formulario de arriba para publicar la primera.';
      misVacantesLista.appendChild(vacio);
      return;
    }

    for (const v of misVacantes) {
      misVacantesLista.appendChild(renderizarMiVacante(v));
    }
  } catch (_) {}
}

// ==================== CHAT REAL PERSONA A PERSONA ====================

function actualizarBadgeNoLeidos(total) {
  const n = Number(total) || 0;
  if (n > 0) {
    chatUnreadBadge.textContent = n > 99 ? '99+' : String(n);
    chatUnreadBadge.classList.remove('hidden');
    document.title = `(${n}) Portal de Empleos · Chat Real`;
  } else {
    chatUnreadBadge.classList.add('hidden');
    document.title = 'Portal de Empleos · Vacantes, Documentos y Chat Real';
  }
}

function detenerChat() {
  if (chatReintento) {
    clearTimeout(chatReintento);
    chatReintento = null;
  }
  if (chatSyncInterval) {
    clearInterval(chatSyncInterval);
    chatSyncInterval = null;
  }
  if (chatAbortController) {
    chatAbortController.abort();
    chatAbortController = null;
  }
}

function iniciarSyncChatPeriodico() {
  if (chatSyncInterval) clearInterval(chatSyncInterval);
  chatSyncInterval = setInterval(() => {
    if (usuarioActual) cargarChatUsuarios({ autoSeleccionar: false });
  }, 15000);
}

function actualizarControlesChat() {
  const activo = Boolean(chatUsuarioSeleccionado);
  chatInput.disabled = !activo;
  btnEnviarChat.disabled = !activo;
  actualizarSelectorDocsChat();
}

function limpiarMensajesChat() {
  mensajesRenderizados.clear();
  chatMensajes.innerHTML = '';
}

function mostrarMensajeChatVacio(texto) {
  limpiarMensajesChat();
  const p = document.createElement('p');
  p.className = 'chat-empty';
  p.textContent = texto;
  chatMensajes.appendChild(p);
}

function renderizarMensaje(mensaje) {
  if (!mensaje || !usuarioActual) return;
  const msgId = Number(mensaje.id);
  if (msgId > ultimoMensajeIdGlobal) ultimoMensajeIdGlobal = msgId;
  if (mensajesRenderizados.has(msgId)) return;
  mensajesRenderizados.add(msgId);

  const vacio = chatMensajes.querySelector('.chat-empty');
  if (vacio) vacio.remove();

  const propio = Number(mensaje.emisor_id) === Number(usuarioActual.id);
  const burbuja = document.createElement('div');
  burbuja.className = `mensaje-burbuja${propio ? ' propio' : ''}`;
  burbuja.dataset.msgId = String(msgId);

  const autor = document.createElement('span');
  autor.className = 'mensaje-autor';
  autor.textContent = propio ? 'Tú' : `${mensaje.emisor_nombre || 'Usuario'} (${etiquetaRol(mensaje.emisor_rol)})`;

  const texto = document.createElement('p');
  texto.className = 'mensaje-texto';
  texto.textContent = mensaje.contenido;

  burbuja.append(autor, texto);

  if (mensaje.documento && mensaje.documento.id) {
    const chip = document.createElement('div');
    chip.className = 'mensaje-doc-chip';
    const docInfo = document.createElement('span');
    docInfo.textContent = `${etiquetaCategoria(mensaje.documento.categoria)}: ${mensaje.documento.titulo}`;
    const btnVer = crearBoton('Abrir', 'btn-secondary btn-sm', () => {
      abrirDocumento(mensaje.documento.id, mensaje.documento.nombre_archivo);
    });
    chip.append(docInfo, btnVer);
    burbuja.appendChild(chip);
  }

  const footer = document.createElement('div');
  footer.className = 'mensaje-footer';
  const hora = document.createElement('time');
  hora.textContent = formatearHora(mensaje.creado_en);
  footer.appendChild(hora);

  if (propio) {
    const check = document.createElement('span');
    check.className = 'mensaje-estado-check';
    if (mensaje.leido_en) {
      check.classList.add('mensaje-leido');
      check.textContent = '✓✓ Leído';
    } else {
      check.textContent = '✓ Enviado';
    }
    footer.appendChild(check);
  }

  burbuja.appendChild(footer);
  chatMensajes.appendChild(burbuja);
  chatMensajes.scrollTop = chatMensajes.scrollHeight;
}

function renderizarListaContactos() {
  const filtro = chatBuscarContacto.value.trim().toLowerCase();
  const filtrados = chatContactos.filter(c => {
    if (!filtro) return true;
    return c.nombre.toLowerCase().includes(filtro) ||
      (c.profesion || '').toLowerCase().includes(filtro) ||
      etiquetaRol(c.rol).toLowerCase().includes(filtro);
  });

  chatContactosLista.innerHTML = '';
  if (filtrados.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted small-text';
    p.style.padding = '12px';
    p.textContent = 'No hay otras personas registradas aún con ese criterio.';
    chatContactosLista.appendChild(p);
    return;
  }

  for (const contacto of filtrados) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chat-contact-item${Number(contacto.id) === Number(chatUsuarioSeleccionado) ? ' active' : ''}`;

    const info = document.createElement('div');
    info.className = 'chat-contact-info';

    const nameRow = document.createElement('div');
    nameRow.className = 'chat-contact-name';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = contacto.nombre;
    const roleSpan = document.createElement('span');
    roleSpan.className = 'chat-contact-role';
    roleSpan.textContent = etiquetaRol(contacto.rol);
    nameRow.append(nameSpan, roleSpan);

    const preview = document.createElement('p');
    preview.className = 'chat-contact-preview';
    preview.textContent = contacto.ultimo_mensaje || contacto.profesion || 'Haz clic para iniciar conversación';

    info.append(nameRow, preview);
    btn.appendChild(info);

    if (contacto.no_leidos > 0) {
      const badge = document.createElement('span');
      badge.className = 'badge-count';
      badge.textContent = String(contacto.no_leidos);
      btn.appendChild(badge);
    }

    btn.addEventListener('click', () => seleccionarUsuarioChat(contacto.id));
    chatContactosLista.appendChild(btn);
  }
}

function actualizarHeaderChatActivo() {
  const contacto = chatContactos.find(c => Number(c.id) === Number(chatUsuarioSeleccionado));
  if (!contacto) {
    chatActivoNombre.textContent = 'Selecciona una persona';
    chatActivoMeta.textContent = 'Elige un contacto de la lista para enviar mensajes reales.';
    btnVerPerfilChat.classList.add('hidden');
    return;
  }
  chatActivoNombre.textContent = contacto.nombre;
  chatActivoMeta.textContent = `${etiquetaRol(contacto.rol)}${contacto.profesion ? ` · ${contacto.profesion}` : ''}${contacto.ubicacion ? ` · ${contacto.ubicacion}` : ''}`;

  if (contacto.rol === 'trabajador') {
    btnVerPerfilChat.classList.remove('hidden');
    btnVerPerfilChat.onclick = async () => {
      await cargarTalentoPublico();
      const perfil = talentoPublico.find(t => Number(t.id) === Number(contacto.id));
      if (perfil) abrirDetalleTalento(perfil);
    };
  } else {
    btnVerPerfilChat.classList.add('hidden');
  }
}

function seleccionarUsuarioChat(usuarioId) {
  const id = Number(usuarioId);
  if (!id || !usuarioActual) return;
  chatUsuarioSeleccionado = id;
  const contacto = chatContactos.find(c => Number(c.id) === id);
  if (contacto) contacto.no_leidos = 0;

  const totalNoLeidos = chatContactos.reduce((acc, c) => acc + (Number(c.no_leidos) || 0), 0);
  actualizarBadgeNoLeidos(totalNoLeidos);

  renderizarListaContactos();
  actualizarHeaderChatActivo();
  actualizarControlesChat();
  cargarMensajesChat();
  chatInput.focus();
}

async function cargarChatUsuarios({ autoSeleccionar = true } = {}) {
  if (!usuarioActual) return;
  try {
    const res = await fetch('/api/chat/usuarios', { headers: headersAuth() });
    if (res.status === 401 || res.status === 403) {
      mostrarInvitado('Tu sesión ha expirado. Inicia sesión nuevamente.');
      return;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los contactos');

    chatContactos = data.usuarios || [];
    const totalNoLeidos = chatContactos.reduce((acc, c) => acc + (Number(c.no_leidos) || 0), 0);
    actualizarBadgeNoLeidos(totalNoLeidos);

    const existeSeleccion = chatContactos.some(c => Number(c.id) === Number(chatUsuarioSeleccionado));
    if (!existeSeleccion && autoSeleccionar && chatContactos.length > 0) {
      chatUsuarioSeleccionado = Number(chatContactos[0].id);
    } else if (!existeSeleccion) {
      chatUsuarioSeleccionado = 0;
    }

    renderizarListaContactos();
    actualizarHeaderChatActivo();
    actualizarControlesChat();

    if (chatUsuarioSeleccionado && vistaActual === 'chat') {
      await cargarMensajesChat();
    } else if (chatContactos.length === 0) {
      mostrarMensajeChatVacio('Todavía no hay otras personas registradas. Cuando alguien más se registre podrás chatear en vivo.');
    }
  } catch (error) {
    chatEstado.textContent = 'Sin conexión';
    chatEstado.classList.remove('online');
  }
}

async function cargarMensajesChat() {
  if (!chatUsuarioSeleccionado || !usuarioActual) return;
  const usuarioId = chatUsuarioSeleccionado;
  try {
    const res = await fetch(`/api/chat/mensajes/${usuarioId}`, { headers: headersAuth() });
    if (res.status === 401 || res.status === 403) {
      mostrarInvitado('Tu sesión ha expirado.');
      return;
    }
    const data = await res.json();
    if (chatUsuarioSeleccionado !== usuarioId) return;
    if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los mensajes');

    limpiarMensajesChat();
    if (!data.mensajes || data.mensajes.length === 0) {
      mostrarMensajeChatVacio('Aún no hay mensajes con esta persona. Escribe el primero.');
      return;
    }
    for (const mensaje of data.mensajes) {
      renderizarMensaje(mensaje);
    }
  } catch (error) {
    if (chatUsuarioSeleccionado === usuarioId) {
      mostrarMensajeChatVacio(error.message);
    }
  }
}

function procesarEventoChat(evento) {
  const lineas = evento.split('\n');
  const nombre = lineas.find(l => l.startsWith('event:'))?.slice(6).trim();
  const datos = lineas
    .filter(l => l.startsWith('data:'))
    .map(l => l.slice(5).trim())
    .join('\n');
  if (!datos) return;

  try {
    const contenido = JSON.parse(datos);
    if (nombre === 'conectado') {
      chatEstado.textContent = 'En línea';
      chatEstado.classList.add('online');
      return;
    }
    if (nombre === 'error') {
      chatEstado.textContent = 'Reconectando';
      chatEstado.classList.remove('online');
      return;
    }
    if (nombre === 'leido' && usuarioActual) {
      if (Number(contenido.conversacion_con) === Number(chatUsuarioSeleccionado)) {
        chatMensajes.querySelectorAll('.mensaje-estado-check').forEach(el => {
          el.classList.add('mensaje-leido');
          el.textContent = '✓✓ Leído';
        });
      }
      return;
    }
    if (nombre !== 'mensaje' || !usuarioActual) return;

    const otroUsuarioId = Number(contenido.usuario1_id) === Number(usuarioActual.id)
      ? Number(contenido.usuario2_id)
      : Number(contenido.usuario1_id);
    const esChatAbierto = vistaActual === 'chat' && otroUsuarioId === Number(chatUsuarioSeleccionado);

    if (esChatAbierto) {
      renderizarMensaje(contenido);
      if (Number(contenido.emisor_id) !== Number(usuarioActual.id)) {
        fetch(`/api/chat/mensajes/${otroUsuarioId}`, { headers: headersAuth() }).catch(() => {});
      }
    }
    cargarChatUsuarios({ autoSeleccionar: false });
  } catch (_) {}
}

async function conectarChat() {
  if (!usuarioActual) return;
  detenerChat();
  const controlador = new AbortController();
  chatAbortController = controlador;
  chatEstado.textContent = 'Conectando...';
  chatEstado.classList.remove('online');

  try {
    const url = ultimoMensajeIdGlobal > 0
      ? `/api/chat/eventos?desde_id=${ultimoMensajeIdGlobal}`
      : '/api/chat/eventos';
    const res = await fetch(url, {
      headers: headersAuth(false),
      signal: controlador.signal
    });
    if (res.status === 401 || res.status === 403) {
      mostrarInvitado('Tu sesión ha expirado.');
      return;
    }
    if (!res.ok || !res.body) throw new Error('No se pudo conectar al chat');

    chatEstado.textContent = 'En línea';
    chatEstado.classList.add('online');

    const lector = res.body.getReader();
    const decodificador = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await lector.read();
      if (done) break;
      buffer += decodificador.decode(value, { stream: true });
      let limite;
      while ((limite = buffer.indexOf('\n\n')) !== -1) {
        const evento = buffer.slice(0, limite);
        buffer = buffer.slice(limite + 2);
        procesarEventoChat(evento);
      }
    }
    if (!controlador.signal.aborted) throw new Error('Conexión finalizada');
  } catch (error) {
    if (controlador.signal.aborted || !usuarioActual) return;
    chatEstado.textContent = 'Reconectando...';
    chatEstado.classList.remove('online');
    chatReintento = setTimeout(() => {
      if (usuarioActual) conectarChat();
    }, 3000);
  }
}

// ==================== EVENT LISTENERS ====================

navPills.forEach(pill => {
  pill.addEventListener('click', () => cambiarVista(pill.dataset.view));
});

document.getElementById('brand-home').addEventListener('click', e => {
  e.preventDefault();
  cambiarVista('vacantes');
});

document.getElementById('btn-abrir-login').addEventListener('click', () => {
  solicitarAuth({ tab: 'login', mensaje: 'Ingresa con tu cuenta para subir archivos, publicar o chatear.' });
});

document.getElementById('btn-abrir-registro').addEventListener('click', () => {
  solicitarAuth({ tab: 'registro', mensaje: 'Elige si deseas registrarte como Trabajador o como Solicitante.' });
});

document.getElementById('btn-hero-trabajador').addEventListener('click', () => {
  solicitarAuth({
    tab: 'registro',
    rolSugerido: 'trabajador',
    mensaje: 'Crea tu cuenta de Trabajador para subir tu currículum, títulos, identificaciones y chatear.'
  });
});

document.getElementById('btn-hero-solicitante').addEventListener('click', () => {
  solicitarAuth({
    tab: 'registro',
    rolSugerido: 'solicitante',
    mensaje: 'Crea tu cuenta de Solicitante para publicar trabajos con requisitos y especificaciones.'
  });
});

document.getElementById('btn-cta-publicar').addEventListener('click', () => {
  if (!usuarioActual) {
    solicitarAuth({
      tab: 'registro',
      rolSugerido: 'solicitante',
      mensaje: 'Regístrate como Solicitante o inicia sesión para publicar una vacante con sus requisitos.',
      onSuccess: () => cambiarVista('panel')
    });
    return;
  }
  if (!esSolicitante(usuarioActual.rol)) {
    alert('Tu cuenta está registrada como Trabajador. Solo las cuentas de Solicitante publican vacantes; tú puedes subir tus documentos y postularte en el chat.');
    cambiarVista('panel');
    return;
  }
  cambiarVista('panel');
  seccionVacantesSolicitante.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

document.getElementById('btn-cta-subir-doc').addEventListener('click', () => {
  if (!usuarioActual) {
    solicitarAuth({
      tab: 'registro',
      rolSugerido: 'trabajador',
      mensaje: 'Regístrate como Trabajador o inicia sesión para subir tus títulos, currículums e identificaciones.',
      onSuccess: () => cambiarVista('panel')
    });
    return;
  }
  cambiarVista('panel');
});

document.getElementById('btn-ir-chat-desde-panel').addEventListener('click', () => cambiarVista('chat'));

// Cerrar modales
document.querySelectorAll('[data-close-modal]').forEach(el => {
  el.addEventListener('click', () => {
    const id = el.getAttribute('data-close-modal');
    const modal = document.getElementById(id);
    if (modal) cerrarModal(modal);
  });
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!modalAuth.classList.contains('hidden')) cerrarModal(modalAuth);
    if (!modalDetalle.classList.contains('hidden')) cerrarModal(modalDetalle);
  }
});

// Filtros en vivo
let filtroVacTimer = null;
[vacBuscar, vacFiltroModo, vacFiltroContrato].forEach(el => {
  el.addEventListener('input', () => {
    clearTimeout(filtroVacTimer);
    filtroVacTimer = setTimeout(cargarVacantesPublicas, 220);
  });
  el.addEventListener('change', cargarVacantesPublicas);
});

let filtroTalentoTimer = null;
talentoBuscar.addEventListener('input', () => {
  clearTimeout(filtroTalentoTimer);
  filtroTalentoTimer = setTimeout(cargarTalentoPublico, 220);
});

chatBuscarContacto.addEventListener('input', renderizarListaContactos);

// Tabs auth
tabLogin.addEventListener('click', () => mostrarTabAuth('login'));
tabRegistro.addEventListener('click', () => mostrarTabAuth('registro'));

formLogin.addEventListener('submit', async e => {
  e.preventDefault();
  ponerMsgAuth('');
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  const btn = formLogin.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) {
      ponerMsgAuth(data.error || 'Error al iniciar sesión', 'error');
      return;
    }
    token = data.token;
    localStorage.setItem('empleo_token', token);
    formLogin.reset();
    cerrarModal(modalAuth);
    mostrarSesion(data.usuario);
  } catch (_) {
    ponerMsgAuth('No se pudo conectar con el servidor', 'error');
  } finally {
    btn.disabled = false;
  }
});

formRegistro.addEventListener('submit', async e => {
  e.preventDefault();
  ponerMsgAuth('');
  const nombre = document.getElementById('reg-nombre').value;
  const email = document.getElementById('reg-email').value;
  const password = document.getElementById('reg-password').value;
  const profesion = document.getElementById('reg-profesion').value;
  const ubicacion = document.getElementById('reg-ubicacion').value;
  const rol = formRegistro.querySelector('input[name="rol"]:checked')?.value;
  if (!rol) {
    ponerMsgAuth('Elige si eres Trabajador o Solicitante para continuar', 'error');
    return;
  }
  const btn = formRegistro.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const res = await fetch('/api/auth/registro', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre, email, password, rol, profesion, ubicacion })
    });
    const data = await res.json();
    if (!res.ok) {
      ponerMsgAuth(data.error || 'Error al crear la cuenta', 'error');
      return;
    }
    token = data.token;
    localStorage.setItem('empleo_token', token);
    formRegistro.reset();
    cerrarModal(modalAuth);
    mostrarSesion(data.usuario, { redirigirPanel: true });
    cargarResumenPublico();
    cargarTalentoPublico();
  } catch (_) {
    ponerMsgAuth('No se pudo conectar con el servidor', 'error');
  } finally {
    btn.disabled = false;
  }
});

btnLogout.addEventListener('click', async () => {
  detenerChat();
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch (_) {}
  mostrarInvitado();
});

// Perfil
formPerfil.addEventListener('submit', async e => {
  e.preventDefault();
  ponerMsgInline(perfilMsg, 'Guardando...');
  try {
    const res = await fetch('/api/usuario/perfil', {
      method: 'PUT',
      headers: headersAuth(),
      body: JSON.stringify({
        nombre: document.getElementById('perfil-nombre').value,
        profesion: document.getElementById('perfil-profesion').value,
        ubicacion: document.getElementById('perfil-ubicacion').value,
        disponibilidad: document.getElementById('perfil-disponibilidad').value,
        biografia: document.getElementById('perfil-biografia').value
      })
    });
    const data = await res.json();
    if (!res.ok) {
      ponerMsgInline(perfilMsg, data.error || 'Error al guardar', 'error');
      return;
    }
    usuarioActual = data.usuario;
    userBadge.textContent = `${usuarioActual.nombre} · ${etiquetaRol(usuarioActual.rol)}`;
    welcomeTitle.textContent = `Hola, ${usuarioActual.nombre}`;
    ponerMsgInline(perfilMsg, 'Perfil actualizado correctamente', 'success');
    cargarTalentoPublico();
  } catch (_) {
    ponerMsgInline(perfilMsg, 'Error de conexión', 'error');
  }
});

// Documentos: categoría & dropzone
docCategoria.addEventListener('change', () => {
  if (docCategoria.value === 'identificacion') {
    docVisibilidad.value = 'privado';
    docPrivacyHint.classList.remove('hidden');
  } else {
    docPrivacyHint.classList.add('hidden');
  }
});

function actualizarEtiquetaArchivo() {
  const file = docArchivo.files[0];
  if (!file) {
    docArchivoLabel.textContent = 'Haz clic o arrastra un archivo aquí (PDF, imagen o Word · máx. 4 MB)';
    return;
  }
  docArchivoLabel.textContent = `Seleccionado: ${file.name} (${formatearTamano(file.size)})`;
  const tituloInput = document.getElementById('doc-titulo');
  if (!tituloInput.value.trim()) {
    tituloInput.value = file.name.replace(/\.[^.]+$/, '').slice(0, 120);
  }
}

docArchivo.addEventListener('change', actualizarEtiquetaArchivo);
['dragenter', 'dragover'].forEach(evt => {
  docDropzone.addEventListener(evt, e => {
    e.preventDefault();
    docDropzone.classList.add('dragover');
  });
});
['dragleave', 'drop'].forEach(evt => {
  docDropzone.addEventListener(evt, e => {
    e.preventDefault();
    docDropzone.classList.remove('dragover');
  });
});
docDropzone.addEventListener('drop', e => {
  if (e.dataTransfer?.files?.length) {
    docArchivo.files = e.dataTransfer.files;
    actualizarEtiquetaArchivo();
  }
});

formDocumento.addEventListener('submit', async e => {
  e.preventDefault();
  ponerMsgInline(docMsg, '');
  const file = docArchivo.files[0];
  if (!file) {
    ponerMsgInline(docMsg, 'Selecciona un archivo para subir', 'error');
    return;
  }
  if (file.size > MAX_BYTES_DOC) {
    ponerMsgInline(docMsg, 'El archivo supera el límite de 4 MB', 'error');
    return;
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const mimeType = file.type || EXTENSION_MIME[ext] || '';
  if (!mimeType) {
    ponerMsgInline(docMsg, 'Formato no soportado. Usa PDF, JPG, PNG, WEBP, DOC o DOCX.', 'error');
    return;
  }

  const btn = document.getElementById('btn-subir-doc');
  btn.disabled = true;
  ponerMsgInline(docMsg, 'Subiendo archivo...');

  try {
    const base64 = await leerArchivoBase64(file);
    const res = await fetch('/api/documentos', {
      method: 'POST',
      headers: headersAuth(),
      body: JSON.stringify({
        categoria: docCategoria.value,
        titulo: document.getElementById('doc-titulo').value,
        descripcion: document.getElementById('doc-descripcion').value,
        visibilidad: docVisibilidad.value,
        nombre_archivo: file.name,
        mime_type: mimeType,
        contenido_base64: base64
      })
    });
    const data = await res.json();
    if (!res.ok) {
      ponerMsgInline(docMsg, data.error || 'No se pudo subir el documento', 'error');
      return;
    }
    formDocumento.reset();
    docPrivacyHint.classList.add('hidden');
    actualizarEtiquetaArchivo();
    ponerMsgInline(docMsg, 'Documento guardado correctamente', 'success');
    await cargarMisDocumentos();
    cargarResumenPublico();
    cargarTalentoPublico();
  } catch (error) {
    ponerMsgInline(docMsg, error.message || 'Error al subir el archivo', 'error');
  } finally {
    btn.disabled = false;
  }
});

// Vacantes solicitante
btnCancelarEdicionVacante.addEventListener('click', limpiarFormularioVacante);

formVacante.addEventListener('submit', async e => {
  e.preventDefault();
  ponerMsgInline(vacanteFormMsg, 'Guardando...');
  const editId = document.getElementById('vac-edit-id').value;
  btnGuardarVacante.disabled = true;

  const payload = {
    titulo: document.getElementById('vac-titulo').value,
    tema: document.getElementById('vac-tema').value,
    modo: document.getElementById('vac-modo').value,
    tipo_contrato: document.getElementById('vac-contrato').value,
    salario: document.getElementById('vac-salario').value,
    ubicacion: document.getElementById('vac-ubicacion').value,
    descripcion: document.getElementById('vac-desc').value,
    requisitos: document.getElementById('vac-requisitos').value,
    especificaciones: document.getElementById('vac-especificaciones').value
  };

  try {
    const url = editId ? `/api/vacantes/${editId}` : '/api/vacantes';
    const method = editId ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: headersAuth(),
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      ponerMsgInline(vacanteFormMsg, data.error || 'No se pudo guardar la vacante', 'error');
      return;
    }
    limpiarFormularioVacante();
    ponerMsgInline(vacanteFormMsg, editId ? 'Vacante actualizada' : 'Vacante publicada correctamente', 'success');
    await cargarMisVacantes();
    cargarVacantesPublicas();
    cargarResumenPublico();
  } catch (_) {
    ponerMsgInline(vacanteFormMsg, 'Error de conexión con el servidor', 'error');
  } finally {
    btnGuardarVacante.disabled = false;
  }
});

// Chat adjunto y envío
chatDocPicker.addEventListener('change', () => {
  const id = Number(chatDocPicker.value);
  if (!id) {
    chatDocumentoAdjunto = null;
    chatAdjuntoBar.classList.add('hidden');
    return;
  }
  const doc = misDocumentos.find(d => Number(d.id) === id);
  if (doc) {
    chatDocumentoAdjunto = doc;
    chatAdjuntoNombre.textContent = `${doc.titulo} (${doc.nombre_archivo})`;
    chatAdjuntoBar.classList.remove('hidden');
  }
});

btnQuitarAdjunto.addEventListener('click', () => {
  chatDocumentoAdjunto = null;
  chatDocPicker.value = '';
  chatAdjuntoBar.classList.add('hidden');
});

formChat.addEventListener('submit', async e => {
  e.preventDefault();
  const contenido = chatInput.value.trim();
  const docId = chatDocumentoAdjunto ? Number(chatDocumentoAdjunto.id) : null;
  if ((!contenido && !docId) || !chatUsuarioSeleccionado) return;

  btnEnviarChat.disabled = true;
  try {
    const res = await fetch('/api/chat/mensajes', {
      method: 'POST',
      headers: headersAuth(),
      body: JSON.stringify({
        receptor_id: chatUsuarioSeleccionado,
        contenido,
        documento_id: docId
      })
    });
    const data = await res.json();
    if (res.status === 401 || res.status === 403) {
      mostrarInvitado('Tu sesión ha expirado. Inicia sesión de nuevo.');
      return;
    }
    if (!res.ok) {
      chatEstado.textContent = data.error || 'Error al enviar';
      return;
    }
    chatInput.value = '';
    chatDocumentoAdjunto = null;
    chatDocPicker.value = '';
    chatAdjuntoBar.classList.add('hidden');
    renderizarMensaje(data.mensaje);
    cargarChatUsuarios({ autoSeleccionar: false });
  } catch (_) {
    chatEstado.textContent = 'Error de conexión';
  } finally {
    actualizarControlesChat();
    chatInput.focus();
  }
});

// ==================== INICIO ====================

async function iniciar() {
  cargarResumenPublico();
  cargarVacantesPublicas();
  cargarTalentoPublico();

  if (!token) {
    mostrarInvitado();
    return;
  }
  try {
    const res = await fetch('/api/usuario/perfil', { headers: headersAuth() });
    if (!res.ok) {
      mostrarInvitado();
      return;
    }
    const data = await res.json();
    mostrarSesion(data.usuario);
  } catch (_) {
    mostrarInvitado();
  }
}

iniciar();
