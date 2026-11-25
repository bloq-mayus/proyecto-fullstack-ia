import { lecciones } from './lecciones.js';

const SESSION_KEY = 'devacademy_session_active';
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const normalize = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

let token = null;
let usuario = null;
let leccionActiva = lecciones[0];
let modoAuth = 'login';
let proyectoId = null;
let proyectoModo = 'libre';
let proyectos = [];
let editorModificado = false;
let versionEditor = 0;
let identidadEditor = 0;
let focoAnterior = null;
let recompensas = new Set();

localStorage.removeItem('devacademy_token');
localStorage.removeItem('devacademy_user');

async function api(ruta, opciones = {}) {
  const headers = { ...opciones.headers };
  if (opciones.body) headers['Content-Type'] = 'application/json';
  const respuesta = await fetch(ruta, { ...opciones, headers });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    const error = new Error(datos.error || 'No se pudo completar la operación.');
    error.status = respuesta.status;
    throw error;
  }
  return datos;
}

function guardarSesion(nuevoToken, nuevoUsuario) {
  if (token !== nuevoToken) recompensas = new Set();
  token = nuevoToken;
  usuario = nuevoUsuario;
  if (token && usuario) localStorage.setItem(SESSION_KEY, '1');
  else localStorage.removeItem(SESSION_KEY);
  if (!token || !usuario) {
    proyectoId = null;
    proyectoModo = 'libre';
    proyectos = [];
  }
  renderUsuario();
}

function renderUsuario() {
  $('xpBadge').textContent = usuario ? `${usuario.nombre} · Nivel ${usuario.nivel} · ${usuario.xp} XP` : 'Nivel 1 · 0 XP';
  $('btnAuthModal').classList.toggle('hidden', Boolean(usuario));
  $('btnLogout').classList.toggle('hidden', !usuario);
}

function cambiarModo(modo) {
  document.querySelectorAll('.nav-btn').forEach((boton) => {
    const activo = boton.dataset.mode === modo;
    boton.classList.toggle('active', activo);
    if (activo) boton.setAttribute('aria-current', 'page');
    else boton.removeAttribute('aria-current');
  });
  document.querySelectorAll('.mode-view').forEach((vista) => vista.classList.toggle('active', vista.id === `view-${modo}`));
  MascotController.setMode(modo);
  if (modo === 'lecciones') MascotController.setTip(leccionActiva.pista);
  if (modo === 'proyectos') cargarProyectos();
}

function renderListaLecciones() {
  const busqueda = normalize($('lessonSearch').value.trim());
  const lista = $('lessonList');
  lista.replaceChildren();
  const resultados = lecciones.filter((leccion) => normalize(`${leccion.titulo} ${leccion.categoria}`).includes(busqueda));
  if (!resultados.length) {
    const mensaje = document.createElement('p');
    mensaje.textContent = 'No hay lecciones que coincidan con tu búsqueda.';
    lista.append(mensaje);
    return;
  }
  resultados.forEach((leccion) => {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = `lesson-item${leccion.id === leccionActiva.id ? ' active' : ''}`;
    boton.innerHTML = `<strong>${escapeHtml(leccion.titulo)}</strong><span>${escapeHtml(leccion.categoria)} · +${leccion.xp} XP</span>`;
    boton.addEventListener('click', () => {
      leccionActiva = leccion;
      renderListaLecciones();
      renderLeccion();
      MascotController.setTip(leccion.pista);
      MascotController.say(`Estudiemos ${leccion.titulo}. ${leccion.pista}`, 'pensando');
    });
    lista.append(boton);
  });
}

function actividad(leccion, tipo) {
  const esRepaso = tipo === 'repaso';
  const pregunta = esRepaso ? leccion.preguntaRepaso : leccion.pregunta;
  const opciones = esRepaso ? leccion.opcionesRepaso : leccion.opciones;
  const puntos = esRepaso ? 10 : leccion.xp;
  const opcionesHtml = opciones.map((opcion, indice) => `<label class="quiz-option"><input type="radio" name="quiz-${tipo}" value="${indice}"><span>${escapeHtml(opcion)}</span></label>`).join('');
  return `<fieldset class="quiz-box"><legend>${esRepaso ? 'Repaso rápido' : 'Reto de la lección'} · +${puntos} XP</legend><p>${escapeHtml(pregunta)}</p><div class="quiz-options">${opcionesHtml}</div><button type="button" class="btn btn-primary" data-verificar="${tipo}">Verificar respuesta</button><p id="feedback-${tipo}" class="feedback-msg" role="status" aria-live="polite"></p></fieldset>`;
}

function renderLeccion() {
  const leccion = leccionActiva;
  $('lessonDetail').innerHTML = `<span class="lesson-category">${escapeHtml(leccion.categoria)}</span><h3>${escapeHtml(leccion.titulo)}</h3>${leccion.explicacion.map((parrafo) => `<p>${escapeHtml(parrafo)}</p>`).join('')}<h4>Puntos clave</h4><ul>${leccion.puntosClave.map((punto) => `<li>${escapeHtml(punto)}</li>`).join('')}</ul><h4>Ejemplo práctico</h4><pre class="code-snippet"><code>${escapeHtml(leccion.ejemplo)}</code></pre>${actividad(leccion, 'principal')}${actividad(leccion, 'repaso')}`;
  $('lessonDetail').querySelectorAll('[data-verificar]').forEach((boton) => boton.addEventListener('click', () => verificarActividad(leccion, boton.dataset.verificar, boton)));
}

async function verificarActividad(leccion, tipo, boton) {
  const feedback = $(`feedback-${tipo}`);
  const seleccion = document.querySelector(`input[name="quiz-${tipo}"]:checked`);
  if (!seleccion) {
    feedback.className = 'feedback-msg feedback-err';
    feedback.textContent = 'Selecciona una opción para comprobar tu respuesta.';
    MascotController.say('Elige una respuesta primero; puedes revisar el ejemplo.', 'pensando');
    return;
  }
  const esRepaso = tipo === 'repaso';
  const correcta = esRepaso ? leccion.correctaRepaso : leccion.correcta;
  const justificacion = esRepaso ? leccion.justificacionRepaso : leccion.justificacion;
  if (Number(seleccion.value) !== correcta) {
    feedback.className = 'feedback-msg feedback-err';
    feedback.textContent = `Todavía no. ${leccion.pista}`;
    MascotController.say(`Inténtalo otra vez. ${leccion.pista}`, 'alerta');
    return;
  }
  feedback.className = 'feedback-msg feedback-ok';
  const clave = `${leccion.id}:${tipo}`;
  if (recompensas.has(clave)) {
    feedback.textContent = `¡Correcto! ${justificacion} Ya recibiste el XP de esta actividad en esta sesión.`;
    MascotController.say('¡Bien hecho! Puedes seguir practicando esta actividad.', 'celebrando');
    return;
  }
  if (!token) {
    feedback.textContent = `¡Correcto! ${justificacion} Inicia sesión y vuelve a verificar para guardar tu XP.`;
    MascotController.say('¡Respuesta correcta! Inicia sesión para guardar tus puntos.', 'celebrando');
    return;
  }
  const puntos = esRepaso ? 10 : leccion.xp;
  const tokenAlEnviar = token;
  const nivelAnterior = Number(usuario.nivel);
  boton.disabled = true;
  feedback.textContent = `¡Correcto! ${justificacion} Guardando XP...`;
  try {
    const datos = await api('/api/usuario/xp', { method: 'POST', body: JSON.stringify({ puntos }) });
    if (token !== tokenAlEnviar) return;
    recompensas.add(clave);
    guardarSesion(token, { ...usuario, xp: datos.xp, nivel: datos.nivel });
    feedback.textContent = `¡Correcto! ${justificacion} Ganaste ${puntos} XP.`;
    MascotController.say(Number(datos.nivel) > nivelAnterior ? `¡Subiste al nivel ${datos.nivel}! Ganaste ${puntos} XP.` : `¡Excelente! Ganaste ${puntos} XP.`, 'celebrando');
  } catch (error) {
    feedback.className = 'feedback-msg feedback-err';
    feedback.textContent = `La respuesta es correcta, pero no se guardó el XP: ${error.message} Puedes intentarlo otra vez.`;
    MascotController.say('La respuesta es correcta, pero no pude guardar los puntos. Comprueba tu sesión y conexión.', 'alerta');
  } finally {
    boton.disabled = false;
  }
}

function buscarProblemas(codigo, lenguaje) {
  const problemas = [];
  const agregar = (titulo, detalle) => problemas.push({ titulo, detalle });
  if (lenguaje === 'html') {
    const vacias = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
    const pila = [];
    const limpio = codigo.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '<$1></$1>');
    const etiquetas = limpio.matchAll(/<\s*(\/?)\s*([a-z][\w:-]*)\b[^>]*>/gi);
    for (const etiqueta of etiquetas) {
      const nombre = etiqueta[2].toLowerCase();
      if (vacias.has(nombre) || /\/\s*>$/.test(etiqueta[0])) continue;
      if (!etiqueta[1]) pila.push(nombre);
      else if (pila[pila.length - 1] === nombre) pila.pop();
      else {
        agregar('Posible cierre incorrecto', `Revisa </${nombre}> y el orden de anidación de las etiquetas.`);
        const posicion = pila.lastIndexOf(nombre);
        if (posicion >= 0) pila.splice(posicion, 1);
      }
    }
    if (pila.length) agregar('Posibles etiquetas sin cerrar', `Revisa el cierre de: ${pila.map((nombre) => `<${nombre}>`).join(', ')}.`);
    if (/<img\b(?![^>]*\balt\s*=)[^>]*>/i.test(codigo)) agregar('Imagen sin texto alternativo', 'Agrega un atributo alt descriptivo, o alt vacío si la imagen es decorativa.');
    if (/<input\b/i.test(codigo) && !/<label\b/i.test(codigo)) agregar('Etiqueta de formulario', 'Asocia cada campo con un label mediante for e id.');
  } else {
    const pares = [['{', '}'], ['(', ')'], ['[', ']']];
    const abiertos = new Map(pares.map(([a, b]) => [a, b]));
    const cierres = new Set(pares.map(([, b]) => b));
    const pila = [];
    let comilla = '';
    let escape = false;
    for (const char of codigo) {
      if (escape) { escape = false; continue; }
      if (comilla) {
        if (char === '\\') escape = true;
        else if (char === comilla) comilla = '';
        continue;
      }
      if (char === '"' || char === "'" || char === '`') { comilla = char; continue; }
      if (abiertos.has(char)) pila.push(char);
      else if (cierres.has(char) && abiertos.get(pila.pop()) !== char) {
        agregar('Delimitador inesperado', `Revisa el orden o la apertura de «${char}».`);
        break;
      }
    }
    if (pila.length) agregar('Delimitadores sin cerrar', `Revisa los cierres de ${pila.join(' ')}.`);
    if (comilla) agregar('Cadena sin cerrar', 'Comprueba que cada comilla tenga su cierre.');
    if (lenguaje === 'css') {
      if (/(^|})\s*\{/m.test(codigo)) agregar('Posible selector faltante', 'Escribe un selector antes de la llave de apertura, por ejemplo: .tarjeta { ... }.');
      if (/[^{};\s]+\s*\{\s*[^{};]+;?\s*}/.test(codigo) && !/\{[^{}]*:/.test(codigo)) agregar('Posible declaración incompleta', 'Una declaración CSS necesita una propiedad y un valor separados por dos puntos.');
    }
    if (lenguaje === 'js') {
      if (/\bvar\s+/.test(codigo)) agregar('Uso de var', 'Considera const para referencias que no se reasignan y let para valores que sí cambian.');
      if (/(^|[^=!<>])==(?!=)/.test(codigo)) agregar('Comparación no estricta', 'Considera === para evitar conversiones implícitas de tipo.');
      if (/console\.log\s*\(/.test(codigo) && pila.includes('(')) agregar('Posible llamada sin cerrar', 'Revisa los paréntesis de console.log y de las funciones cercanas.');
      if (/\bfetch\s*\(/.test(codigo) && !/\bcatch\b|\.catch\s*\(/.test(codigo)) agregar('Posible error de red sin gestionar', 'Usa try/catch con await o añade .catch() a la promesa.');
      if (/\bfetch\s*\(/.test(codigo) && !/\.ok\b|\.status\b/.test(codigo)) agregar('Respuesta HTTP sin comprobar', 'Fetch no rechaza automáticamente respuestas 404 o 500: comprueba response.ok o response.status.');
    }
  }
  return problemas;
}

function analizarCodigo() {
  const codigo = $('errorCodeInput').value;
  const caja = $('diagnosisBox');
  if (!codigo.trim()) {
    caja.textContent = 'Escribe o pega un fragmento y elige su lenguaje antes de analizarlo.';
    MascotController.say('Necesito un fragmento para poder darte pistas.', 'pensando');
    return;
  }
  const problemas = buscarProblemas(codigo, $('errorLanguage').value);
  caja.replaceChildren();
  const aviso = document.createElement('p');
  aviso.textContent = 'Esta revisión es orientativa: puede pasar por alto errores o señalar casos válidos.';
  caja.append(aviso);
  if (!problemas.length) {
    const resultado = document.createElement('p');
    resultado.className = 'feedback-ok';
    resultado.textContent = 'No encontré los patrones básicos que reviso. Prueba también el código en un entorno adecuado.';
    caja.append(resultado);
    MascotController.say('No detecté los patrones básicos que conozco. ¡Sigue probando!', 'celebrando');
    return;
  }
  problemas.forEach((problema) => {
    const tarjeta = document.createElement('article');
    tarjeta.className = 'issue-card';
    const titulo = document.createElement('strong');
    const detalle = document.createElement('p');
    titulo.textContent = problema.titulo;
    detalle.textContent = problema.detalle;
    tarjeta.append(titulo, detalle);
    caja.append(tarjeta);
  });
  MascotController.setTip(problemas[0].detalle);
  MascotController.say(`Encontré ${problemas.length} punto(s) para revisar. ${problemas[0].detalle}`, 'alerta');
}

const plantillas = {
  blank: { html: '', css: '', js: '' },
  card: {
    html: '<article class="tarjeta">\n  <h1>Mi primera tarjeta</h1>\n  <p>Estoy aprendiendo desarrollo web.</p>\n  <button type="button" id="saludo">Saludar</button>\n  <p id="mensaje" aria-live="polite"></p>\n</article>',
    css: '.tarjeta {\n  max-width: 360px;\n  padding: 24px;\n  border-radius: 16px;\n  background: #e0e7ff;\n}\nbutton {\n  padding: 10px 16px;\n  cursor: pointer;\n}',
    js: 'document.querySelector("#saludo").addEventListener("click", () => {\n  document.querySelector("#mensaje").textContent = "¡Hola! Sigue creando.";\n});'
  },
  form: {
    html: '<form id="formulario">\n  <label for="nombre">Nombre</label>\n  <input id="nombre" required>\n  <button type="submit">Enviar</button>\n</form>\n<p id="resultado" aria-live="polite"></p>',
    css: 'form {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 12px;\n  align-items: center;\n}\ninput, button {\n  padding: 10px;\n}',
    js: 'document.querySelector("#formulario").addEventListener("submit", (evento) => {\n  evento.preventDefault();\n  const nombre = document.querySelector("#nombre").value.trim();\n  document.querySelector("#resultado").textContent = `Hola, ${nombre}`;\n});'
  }
};

function aplicarPlantilla(nombre) {
  if (editorModificado && !window.confirm('La plantilla reemplazará el código actual. ¿Deseas continuar?')) return;
  const plantilla = plantillas[nombre];
  if (!plantilla) return;
  $('editorHtml').value = plantilla.html;
  $('editorCss').value = plantilla.css;
  $('editorJs').value = plantilla.js;
  editorModificado = true;
  versionEditor += 1;
  $('editorStatus').textContent = 'Plantilla aplicada. Actualiza la vista previa para probarla.';
  MascotController.say('La plantilla está lista para que la adaptes a tu idea.', 'celebrando');
}

function valorParaScript(valor) {
  return JSON.stringify(valor).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function actualizarVista() {
  const html = valorParaScript($('editorHtml').value);
  const css = valorParaScript($('editorCss').value);
  const js = valorParaScript($('editorJs').value);
  $('livePreview').srcdoc = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'"><title>Vista previa</title></head><body><script>window.addEventListener('error', function(evento) { const aviso = document.createElement('pre'); aviso.style.color = '#b91c1c'; aviso.textContent = 'Error de JavaScript: ' + evento.message; document.body.appendChild(aviso); }); document.body.innerHTML = ${html}; const estilos = document.createElement('style'); estilos.textContent = ${css}; document.head.appendChild(estilos); const codigo = document.createElement('script'); codigo.textContent = ${js}; document.body.appendChild(codigo);<\/script></body></html>`;
  $('editorStatus').textContent = 'Vista previa actualizada en un entorno aislado; las conexiones externas están bloqueadas.';
  MascotController.say('¡Vista previa actualizada! Observa cómo trabajan juntos HTML, CSS y JavaScript.', 'celebrando');
}

function nuevoProyecto() {
  if (editorModificado && !window.confirm('Hay cambios sin guardar. ¿Quieres limpiar el editor?')) return;
  proyectoId = null;
  proyectoModo = 'libre';
  identidadEditor += 1;
  versionEditor += 1;
  $('projectTitle').value = '';
  $('projectTopic').value = '';
  $('templateSelect').value = 'blank';
  $('editorHtml').value = '';
  $('editorCss').value = '';
  $('editorJs').value = '';
  editorModificado = false;
  actualizarVista();
  $('editorStatus').textContent = 'Editor limpio. Elige una plantilla o escribe tu código.';
}

async function guardarProyecto() {
  if (!token) {
    $('editorStatus').textContent = 'Inicia sesión para guardar proyectos.';
    abrirModal('login');
    return;
  }
  const titulo = $('projectTitle').value.trim();
  if (!titulo) {
    $('editorStatus').textContent = 'Escribe un título antes de guardar.';
    $('projectTitle').focus();
    MascotController.say('Dale un título al proyecto para poder encontrarlo más tarde.', 'pensando');
    return;
  }
  const boton = $('btnGuardarProyecto');
  const tokenAlEnviar = token;
  const identidadAlEnviar = identidadEditor;
  const versionAlEnviar = versionEditor;
  const datos = {
    titulo,
    tema: $('projectTopic').value.trim() || 'General',
    modo: proyectoModo,
    codigo_html: $('editorHtml').value,
    codigo_css: $('editorCss').value,
    codigo_js: $('editorJs').value
  };
  boton.disabled = true;
  $('editorStatus').textContent = 'Guardando proyecto...';
  try {
    const resultado = await api(proyectoId ? `/api/proyectos/${proyectoId}` : '/api/proyectos', { method: proyectoId ? 'PUT' : 'POST', body: JSON.stringify(datos) });
    if (token !== tokenAlEnviar) return;
    if (identidadEditor === identidadAlEnviar) {
      proyectoId = resultado.proyecto.id;
      editorModificado = versionEditor !== versionAlEnviar;
      $('editorStatus').textContent = editorModificado
        ? `Proyecto «${resultado.proyecto.titulo}» guardado. Hay cambios posteriores pendientes de guardar.`
        : `Proyecto «${resultado.proyecto.titulo}» guardado correctamente.`;
    }
    MascotController.say('¡Proyecto guardado! Puedes volver a abrirlo desde Mis Proyectos.', 'celebrando');
  } catch (error) {
    $('editorStatus').textContent = `No se pudo guardar: ${error.message}`;
    MascotController.say('No pude guardar el proyecto. Revisa el mensaje y vuelve a intentarlo.', 'alerta');
  } finally {
    boton.disabled = false;
  }
}

async function cargarProyectos() {
  const estado = $('projectsStatus');
  $('projectsList').replaceChildren();
  if (!token) {
    proyectos = [];
    estado.textContent = 'Inicia sesión para consultar tus proyectos.';
    return;
  }
  const tokenAlEnviar = token;
  estado.textContent = 'Cargando proyectos...';
  try {
    const datos = await api('/api/proyectos');
    if (token !== tokenAlEnviar) return;
    proyectos = datos.proyectos;
    renderProyectos();
  } catch (error) {
    if (token !== tokenAlEnviar) return;
    estado.textContent = `No se pudieron cargar los proyectos: ${error.message}`;
    MascotController.say('No pude consultar tus proyectos. Revisa tu sesión o conexión.', 'alerta');
  }
}

function renderProyectos() {
  if (!token) {
    $('projectsList').replaceChildren();
    $('projectsStatus').textContent = 'Inicia sesión para consultar tus proyectos.';
    return;
  }
  const busqueda = normalize($('projectSearch').value.trim());
  const modo = $('projectModeFilter').value;
  const filtrados = proyectos.filter((proyecto) => normalize(`${proyecto.titulo} ${proyecto.tema || ''} ${proyecto.modo}`).includes(busqueda) && (modo === 'all' || proyecto.modo === modo));
  const lista = $('projectsList');
  lista.replaceChildren();
  $('projectsStatus').textContent = !proyectos.length ? 'Aún no tienes proyectos guardados. Crea uno en Revisión Libre.' : `${filtrados.length} de ${proyectos.length} proyecto(s).`;
  if (proyectos.length && !filtrados.length) $('projectsStatus').textContent = 'No hay proyectos que coincidan con los filtros.';
  filtrados.forEach((proyecto) => {
    const tarjeta = document.createElement('article');
    tarjeta.className = 'project-card';
    const fecha = proyecto.actualizado_en ? new Date(proyecto.actualizado_en) : null;
    const fechaTexto = fecha && !Number.isNaN(fecha.getTime()) ? fecha.toLocaleString('es') : 'Fecha no disponible';
    tarjeta.innerHTML = `<div><h3>${escapeHtml(proyecto.titulo)}</h3><p class="project-meta">${escapeHtml(proyecto.tema || 'General')} · ${escapeHtml(proyecto.modo)}</p><p class="project-date">${escapeHtml(fechaTexto)}</p></div><div class="project-card-actions"><button type="button" class="btn btn-secondary">Abrir</button><button type="button" class="btn btn-danger">Eliminar</button></div>`;
    const [abrir, eliminar] = tarjeta.querySelectorAll('button');
    abrir.addEventListener('click', () => abrirProyecto(proyecto));
    eliminar.addEventListener('click', () => eliminarProyecto(proyecto, eliminar));
    lista.append(tarjeta);
  });
}

function abrirProyecto(proyecto) {
  if (editorModificado && !window.confirm('Hay cambios sin guardar en el editor. ¿Quieres abrir otro proyecto?')) return;
  proyectoId = proyecto.id;
  proyectoModo = proyecto.modo;
  identidadEditor += 1;
  versionEditor += 1;
  $('projectTitle').value = proyecto.titulo;
  $('projectTopic').value = proyecto.tema || '';
  $('editorHtml').value = proyecto.codigo_html || '';
  $('editorCss').value = proyecto.codigo_css || '';
  $('editorJs').value = proyecto.codigo_js || '';
  editorModificado = false;
  cambiarModo('libre');
  actualizarVista();
  $('editorStatus').textContent = `Editando «${proyecto.titulo}». Al guardar se actualizará este proyecto.`;
  MascotController.say('Proyecto abierto. Puedes continuar editándolo y guardar tus cambios.', 'celebrando');
}

async function eliminarProyecto(proyecto, boton) {
  if (!window.confirm(`¿Eliminar «${proyecto.titulo}»? Esta acción no se puede deshacer.`)) return;
  boton.disabled = true;
  const tokenAlEnviar = token;
  try {
    await api(`/api/proyectos/${proyecto.id}`, { method: 'DELETE' });
    if (token !== tokenAlEnviar) return;
    if (String(proyectoId) === String(proyecto.id)) {
      proyectoId = null;
      proyectoModo = 'libre';
      editorModificado = true;
      $('editorStatus').textContent = 'El proyecto se eliminó. El código abierto puede guardarse como proyecto nuevo.';
    }
    proyectos = proyectos.filter((item) => String(item.id) !== String(proyecto.id));
    renderProyectos();
    MascotController.say(`Se eliminó «${proyecto.titulo}».`, 'celebrando');
  } catch (error) {
    $('projectsStatus').textContent = `No se pudo eliminar: ${error.message}`;
    MascotController.say('No se pudo eliminar el proyecto. Puedes intentarlo de nuevo.', 'alerta');
    boton.disabled = false;
  }
}

function abrirModal(modo) {
  const modal = $('authModal');
  if (modal.classList.contains('hidden')) focoAnterior = document.activeElement;
  modoAuth = modo;
  const registro = modo === 'registro';
  $('authModalTitle').textContent = registro ? 'Crear cuenta' : 'Iniciar sesión';
  $('tabLogin').classList.toggle('active', !registro);
  $('tabRegister').classList.toggle('active', registro);
  $('tabLogin').setAttribute('aria-pressed', String(!registro));
  $('tabRegister').setAttribute('aria-pressed', String(registro));
  $('nameFieldGroup').classList.toggle('hidden', !registro);
  $('authNombre').required = registro;
  $('authPassword').autocomplete = registro ? 'new-password' : 'current-password';
  $('btnSubmitAuth').textContent = registro ? 'Crear cuenta' : 'Iniciar sesión';
  $('authError').textContent = '';
  $('authError').classList.add('hidden');
  modal.classList.remove('hidden');
  (registro ? $('authNombre') : $('authEmail')).focus();
}

function cerrarModal() {
  $('authModal').classList.add('hidden');
  if (focoAnterior && typeof focoAnterior.focus === 'function') focoAnterior.focus();
}

async function enviarAutenticacion(evento) {
  evento.preventDefault();
  const error = $('authError');
  const boton = $('btnSubmitAuth');
  error.classList.add('hidden');
  const cuerpo = { email: $('authEmail').value.trim(), password: $('authPassword').value };
  if (modoAuth === 'registro') cuerpo.nombre = $('authNombre').value.trim();
  if (modoAuth === 'registro' && !cuerpo.nombre) {
    error.textContent = 'Escribe tu nombre.';
    error.classList.remove('hidden');
    return;
  }
  boton.disabled = true;
  try {
    const datos = await api(modoAuth === 'registro' ? '/api/auth/registro' : '/api/auth/login', { method: 'POST', body: JSON.stringify(cuerpo) });
    guardarSesion(Symbol('sesion'), datos.usuario);
    cerrarModal();
    $('authForm').reset();
    MascotController.say(`¡Bienvenido, ${datos.usuario.nombre}! Tu progreso se guardará en tu cuenta.`, 'celebrando');
    if ($('view-proyectos').classList.contains('active')) cargarProyectos();
  } catch (fallo) {
    error.textContent = fallo.message || 'No se pudo conectar con el servidor.';
    error.classList.remove('hidden');
    MascotController.say('No pude iniciar la sesión. Revisa los datos o la conexión.', 'alerta');
  } finally {
    boton.disabled = false;
  }
}

function configurarEventos() {
  document.querySelectorAll('.nav-btn').forEach((boton) => boton.addEventListener('click', () => cambiarModo(boton.dataset.mode)));
  $('lessonSearch').addEventListener('input', renderListaLecciones);
  $('btnAnalizarError').addEventListener('click', analizarCodigo);
  $('btnCargarEjemploError').addEventListener('click', () => {
    const ejemplos = {
      html: '<main>\n  <img src="foto.png">\n  <article>\n    <h1>Hola</h1>\n</main>',
      css: '.tarjeta {\n  color: red;\n',
      js: 'async function cargar() {\n  var respuesta = await fetch("/api/datos");\n  if (respuesta.status == 200) {\n    console.log(respuesta\n}'
    };
    $('errorCodeInput').value = ejemplos[$('errorLanguage').value];
    analizarCodigo();
  });
  $('btnAplicarPlantilla').addEventListener('click', () => aplicarPlantilla($('templateSelect').value));
  $('btnEjecutarPreview').addEventListener('click', actualizarVista);
  $('btnNuevoProyecto').addEventListener('click', nuevoProyecto);
  $('btnGuardarProyecto').addEventListener('click', guardarProyecto);
  ['projectTitle', 'projectTopic', 'editorHtml', 'editorCss', 'editorJs'].forEach((id) => $(id).addEventListener('input', () => {
    editorModificado = true;
    versionEditor += 1;
  }));
  $('projectSearch').addEventListener('input', renderProyectos);
  $('projectModeFilter').addEventListener('change', renderProyectos);
  $('btnAuthModal').addEventListener('click', () => abrirModal('login'));
  $('btnCloseAuthModal').addEventListener('click', cerrarModal);
  $('tabLogin').addEventListener('click', () => abrirModal('login'));
  $('tabRegister').addEventListener('click', () => abrirModal('registro'));
  $('authForm').addEventListener('submit', enviarAutenticacion);
  $('authModal').addEventListener('click', (evento) => { if (evento.target === $('authModal')) cerrarModal(); });
  document.addEventListener('keydown', (evento) => {
    if ($('authModal').classList.contains('hidden')) return;
    if (evento.key === 'Escape') cerrarModal();
    if (evento.key !== 'Tab') return;
    const controles = [...$('authModal').querySelectorAll('button:not([disabled]), input:not([disabled])')].filter((elemento) => elemento.getClientRects().length);
    if (!controles.length) return;
    const primero = controles[0];
    const ultimo = controles[controles.length - 1];
    if (evento.shiftKey && document.activeElement === primero) { evento.preventDefault(); ultimo.focus(); }
    else if (!evento.shiftKey && document.activeElement === ultimo) { evento.preventDefault(); primero.focus(); }
  });
  $('btnLogout').addEventListener('click', async () => {
    $('btnLogout').disabled = true;
    try {
      await api('/api/auth/logout', { method: 'POST' });
      guardarSesion(null, null);
      $('projectsList').replaceChildren();
      $('projectsStatus').textContent = 'Inicia sesión para consultar tus proyectos.';
      MascotController.say('Cerraste sesión. Tu código abierto permanece en el editor.', 'neutral');
    } catch {
      MascotController.say('No pude cerrar la sesión. Revisa tu conexión e inténtalo otra vez.', 'alerta');
    } finally {
      $('btnLogout').disabled = false;
    }
  });
}

async function iniciar() {
  MascotController.init();
  configurarEventos();
  renderUsuario();
  renderListaLecciones();
  renderLeccion();
  MascotController.setTip(leccionActiva.pista);
  if (localStorage.getItem(SESSION_KEY)) {
    const tokenAlEnviar = token;
    try {
      const datos = await api('/api/usuario/perfil');
      if (token === tokenAlEnviar) guardarSesion(Symbol('sesion'), datos.usuario);
    } catch (error) {
      if (token === tokenAlEnviar && (error.status === 401 || error.status === 403 || error.status === 404)) {
        guardarSesion(null, null);
        MascotController.say('Tu sesión terminó. Inicia sesión de nuevo para guardar el progreso.', 'alerta');
      } else if (token === tokenAlEnviar) {
        MascotController.say('No pude consultar tu perfil. Comprueba la conexión.', 'alerta');
      }
    }
  }
}

iniciar();
