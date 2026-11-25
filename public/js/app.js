(() => {
  const STORAGE_TOKEN_KEY = 'devacademy_token';
  const STORAGE_USER_KEY = 'devacademy_user';

  const lessons = [
    {
      id: 'html-semantica',
      titulo: '1. Estructura y Semántica HTML',
      xp: 25,
      explicacion: 'Las etiquetas semánticas como header, main, section y article dan estructura clara al documento y mejoran la accesibilidad.',
      ejemplo: '<main>\n  <article>\n    <h2>Título del artículo</h2>\n    <p>Contenido principal.</p>\n  </article>\n</main>',
      pregunta: '¿Qué etiqueta es más adecuada para el contenido principal único de una página?',
      opciones: ['<main>', '<br>', '<hr>'],
      correcta: 0
    },
    {
      id: 'css-grid-flex',
      titulo: '2. Layouts Modernos con CSS',
      xp: 25,
      explicacion: 'CSS Grid organiza filas y columnas en dos dimensiones, mientras que Flexbox alinea elementos en una fila o columna.',
      ejemplo: '.contenedor {\n  display: grid;\n  grid-template-columns: repeat(2, 1fr);\n  gap: 16px;\n}',
      pregunta: '¿Qué propiedad activa el sistema de cuadrícula en CSS?',
      opciones: ['display: grid;', 'position: fixed;', 'text-align: center;'],
      correcta: 0
    },
    {
      id: 'js-fetch-jwt',
      titulo: '3. Consumo de API y JWT',
      xp: 30,
      explicacion: 'Al consumir endpoints protegidos con fetch, se envía el token JWT en la cabecera Authorization como Bearer token.',
      ejemplo: 'const resp = await fetch("/api/proyectos", {\n  headers: { Authorization: "Bearer " + token }\n});',
      pregunta: '¿Cómo suele enviarse un token JWT en una petición HTTP protegida?',
      opciones: ['En la cabecera Authorization como Bearer', 'Dentro de una etiqueta <title>', 'En el atributo alt de una imagen'],
      correcta: 0
    },
    {
      id: 'sql-relaciones',
      titulo: '4. Relación de Tablas en MySQL',
      xp: 30,
      explicacion: 'Una clave foránea (FOREIGN KEY) vincula cada proyecto con su usuario propietario en la tabla usuarios.',
      ejemplo: 'ALTER TABLE proyectos\nADD CONSTRAINT fk_usuario\nFOREIGN KEY (usuario_id) REFERENCES usuarios(id);',
      pregunta: '¿Qué garantiza una clave foránea en este diseño?',
      opciones: ['Que cada proyecto pertenezca a un usuario válido', 'Que el navegador borre el caché', 'Que CSS cargue más rápido'],
      correcta: 0
    }
  ];

  let token = localStorage.getItem(STORAGE_TOKEN_KEY) || null;
  let currentUser = JSON.parse(localStorage.getItem(STORAGE_USER_KEY) || 'null');
  let activeLessonId = lessons[0].id;
  let authMode = 'login';
  let editingProjectId = null;

  function setAuthState(newToken, userObj) {
    token = newToken || null;
    currentUser = userObj || null;
    if (token && currentUser) {
      localStorage.setItem(STORAGE_TOKEN_KEY, token);
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      localStorage.removeItem(STORAGE_USER_KEY);
    }
    renderUserBar();
    loadProjects();
  }

  function renderUserBar() {
    const xpBadge = document.getElementById('xpBadge');
    const btnAuthModal = document.getElementById('btnAuthModal');
    const btnLogout = document.getElementById('btnLogout');

    if (currentUser) {
      xpBadge.textContent = `${currentUser.nombre} · Nivel ${currentUser.nivel} · ${currentUser.xp} XP`;
      btnAuthModal.textContent = 'Cuenta';
      btnLogout.classList.remove('hidden');
    } else {
      xpBadge.textContent = 'Nivel 1 · 0 XP';
      btnAuthModal.textContent = 'Iniciar sesión';
      btnLogout.classList.add('hidden');
    }
  }

  function switchMode(mode) {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    document.querySelectorAll('.mode-view').forEach((view) => {
      view.classList.toggle('active', view.id === `view-${mode}`);
    });
    MascotController.setMode(mode);
    if (mode === 'proyectos') {
      loadProjects();
    }
  }

  function renderLessons() {
    const listEl = document.getElementById('lessonList');
    listEl.innerHTML = '';
    lessons.forEach((lesson) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lesson-item ${lesson.id === activeLessonId ? 'active' : ''}`;
      btn.innerHTML = `<strong>${lesson.titulo}</strong><span>+${lesson.xp} XP</span>`;
      btn.addEventListener('click', () => {
        activeLessonId = lesson.id;
        renderLessons();
        renderLessonDetail();
      });
      listEl.appendChild(btn);
    });
    renderLessonDetail();
  }

  function renderLessonDetail() {
    const detailEl = document.getElementById('lessonDetail');
    const lesson = lessons.find((item) => item.id === activeLessonId) || lessons[0];

    const optionsHtml = lesson.opciones
  .map(
    (opt, idx) =>
      `<label class="quiz-option"><input type="radio" name="lessonQuiz" value="${idx}"><span>${escapeHtml(opt)}</span></label>`
  )
  .join('');

    detailEl.innerHTML = `
      <h3>${lesson.titulo}</h3>
      <p>${lesson.explicacion}</p>
      <div class="code-snippet">${escapeHtml(lesson.ejemplo)}</div>
      <div class="quiz-box">
        <strong>Reto rápido (+${lesson.xp} XP):</strong>
        <p>${lesson.pregunta}</p>
        <div class="quiz-options">${optionsHtml}</div>
        <button type="button" class="btn btn-primary" id="btnVerifyQuiz">Verificar respuesta</button>
        <p class="feedback-msg" id="quizFeedback"></p>
      </div>
    `;

    document.getElementById('btnVerifyQuiz').addEventListener('click', async () => {
      const selected = document.querySelector('input[name="lessonQuiz"]:checked');
      const feedbackEl = document.getElementById('quizFeedback');
      if (!selected) {
        feedbackEl.textContent = 'Selecciona una opción antes de verificar.';
        feedbackEl.className = 'feedback-msg feedback-err';
        return;
      }

      if (Number(selected.value) === lesson.correcta) {
        feedbackEl.textContent = `¡Correcto! Ganaste +${lesson.xp} XP.`;
        feedbackEl.className = 'feedback-msg feedback-ok';
        MascotController.say(`¡Respuesta correcta en "${lesson.titulo}"! Sumaste +${lesson.xp} XP.`, 'XP');

        if (token && currentUser) {
          try {
            const res = await fetch('/api/usuario/xp', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
              },
              body: JSON.stringify({ puntos: lesson.xp })
            });
            const data = await res.json();
            if (res.ok) {
              currentUser = { ...currentUser, xp: data.xp, nivel: data.nivel };
              setAuthState(token, currentUser);
            }
          } catch (err) {
            feedbackEl.textContent = '¡Correcto! (No se pudo sincronizar XP con el servidor ahora)';
          }
        } else {
          feedbackEl.textContent = `¡Correcto! Inicia sesión para guardar tus +${lesson.xp} XP en MySQL.`;
        }
      } else {
        feedbackEl.textContent = 'Aún no es esa opción. Revisa el ejemplo y vuelve a intentarlo.';
        feedbackEl.className = 'feedback-msg feedback-err';
        MascotController.giveTip();
      }
    });
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function analyzeCode() {
    const input = document.getElementById('errorCodeInput').value;
    const box = document.getElementById('diagnosisBox');
    const issues = [];

    if (!input.trim()) {
      box.innerHTML = '<p class="muted">Escribe o pega algún fragmento de código para analizar.</p>';
      return;
    }

    const openBraces = (input.match(/\{/g) || []).length;
    const closeBraces = (input.match(/\}/g) || []).length;
    if (openBraces !== closeBraces) {
      issues.push({
        titulo: 'Llaves desbalanceadas',
        detalle: `Tienes ${openBraces} llave(s) de apertura "{" y ${closeBraces} de cierre "}". Verifica bloques de funciones, condicionales o reglas CSS.`
      });
    }

    const openParens = (input.match(/\(/g) || []).length;
    const closeParens = (input.match(/\)/g) || []).length;
    if (openParens !== closeParens) {
      issues.push({
        titulo: 'Paréntesis desbalanceados',
        detalle: `Tienes ${openParens} paréntesis "(" y ${closeParens} cierre ")". Revisa llamadas a funciones y condiciones.`
      });
    }

    if (/\bvar\s+/.test(input)) {
      issues.push({
        titulo: 'Uso de var',
        detalle: 'Se detectó "var". Es recomendable usar "const" o "let" para evitar redeclaraciones accidentales y problemas de alcance.'
      });
    }

    if (/console\.log\s*\([^)]*$/.test(input.trim())) {
      issues.push({
        titulo: 'Sentencia incompleta',
        detalle: 'Parece que la línea termina sin cerrar correctamente una expresión o llamada.'
      });
    }

    if (issues.length === 0) {
      box.innerHTML = '<p class="feedback-ok">No se detectaron errores básicos evidentes. ¡El código luce ordenado!</p>';
      MascotController.cheer();
    } else {
      box.innerHTML = issues
        .map(
          (issue) => `
          <div class="issue-card">
            <strong>${escapeHtml(issue.titulo)}</strong>
            <p>${escapeHtml(issue.detalle)}</p>
          </div>
        `
        )
        .join('');
      MascotController.say(`Detecté ${issues.length} punto(s) a revisar en tu código. Revisa el diagnóstico aquí abajo.`, 'FIX');
    }
  }

  function loadSampleError() {
    document.getElementById('errorCodeInput').value =
      'function calcularTotal(precio, cantidad {\n  var subtotal = precio * cantidad;\n  if (subtotal > 100 {\n    return subtotal;\n  }\n';
    analyzeCode();
  }

  function updatePreview() {
    const htmlCode = document.getElementById('editorHtml').value;
    const cssCode = document.getElementById('editorCss').value;
    const jsCode = document.getElementById('editorJs').value;
    const iframe = document.getElementById('livePreview');

    const docContent = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
body { font-family: Arial, sans-serif; padding: 16px; color: #0f172a; }
${cssCode}
</style>
</head>
<body>
${htmlCode}
<script>
try {
${jsCode}
} catch (error) {
  document.body.insertAdjacentHTML('beforeend', '<pre style="color:#dc2626;">Error JS: ' + error.message + '</pre>');
}
<\/script>
</body>
</html>`;

    iframe.srcdoc = docContent;
  }

  function clearEditor() {
    editingProjectId = null;
    document.getElementById('projectTitle').value = '';
    document.getElementById('projectTopic').value = '';
    document.getElementById('editorHtml').value = '<h2>Hola DevAcademy</h2>\n<p>Edita este código y presiona Actualizar vista.</p>';
    document.getElementById('editorCss').value = 'h2 {\n  color: #4f46e5;\n}';
    document.getElementById('editorJs').value = 'console.log("Vista previa lista");';
    updatePreview();
  }

  async function saveProject() {
    const titulo = document.getElementById('projectTitle').value.trim();
    const tema = document.getElementById('projectTopic').value.trim() || 'General';
    const codigo_html = document.getElementById('editorHtml').value;
    const codigo_css = document.getElementById('editorCss').value;
    const codigo_js = document.getElementById('editorJs').value;

    if (!token) {
      openAuthModal('login');
      return;
    }

    if (!titulo) {
      MascotController.say('Escribe un título para tu proyecto antes de guardarlo en MySQL.', 'TIP');
      return;
    }

    const url = editingProjectId ? `/api/proyectos/${editingProjectId}` : '/api/proyectos';
    const method = editingProjectId ? 'PUT' : 'POST';

    try {
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          titulo,
          modo: 'libre',
          tema,
          codigo_html,
          codigo_css,
          codigo_js
        })
      });
      const data = await res.json();
      if (!res.ok) {
        MascotController.say(data.error || 'No se pudo guardar el proyecto.', 'ERR');
        return;
      }
      editingProjectId = data.proyecto.id;
      MascotController.say(`Proyecto "${data.proyecto.titulo}" guardado en MySQL.`, 'OK');
      loadProjects();
    } catch (err) {
      MascotController.say('Error de red al comunicarse con el servidor.', 'ERR');
    }
  }

  async function loadProjects() {
    const statusEl = document.getElementById('projectsStatus');
    const listEl = document.getElementById('projectsList');
    listEl.innerHTML = '';

    if (!token) {
      statusEl.textContent = 'Inicia sesión para ver y administrar tus proyectos en MySQL.';
      return;
    }

    statusEl.textContent = 'Cargando tus proyectos desde MySQL...';

    try {
      const res = await fetch('/api/proyectos', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        statusEl.textContent = data.error || 'No se pudieron cargar los proyectos.';
        return;
      }

      const proyectos = data.proyectos || [];
      if (proyectos.length === 0) {
        statusEl.textContent = 'Aún no tienes proyectos guardados. Crea uno en Revisión Libre.';
        return;
      }

      statusEl.textContent = `Tienes ${proyectos.length} proyecto(s) guardado(s) en MySQL.`;
      proyectos.forEach((proj) => {
        const card = document.createElement('div');
        card.className = 'project-card';
        const fecha = proj.actualizado_en ? new Date(proj.actualizado_en).toLocaleString() : '';
        card.innerHTML = `
          <div>
            <h3>${escapeHtml(proj.titulo)}</h3>
            <div class="project-meta">Tema: ${escapeHtml(proj.tema || 'General')} · Modo: ${escapeHtml(proj.modo)}</div>
            <div class="project-date">${escapeHtml(fecha)}</div>
          </div>
          <div class="project-card-actions">
            <button type="button" class="btn btn-secondary btn-load" data-id="${proj.id}">Abrir</button>
            <button type="button" class="btn btn-danger btn-delete" data-id="${proj.id}">Eliminar</button>
          </div>
        `;

        card.querySelector('.btn-load').addEventListener('click', () => {
          editingProjectId = proj.id;
          document.getElementById('projectTitle').value = proj.titulo;
          document.getElementById('projectTopic').value = proj.tema || 'General';
          document.getElementById('editorHtml').value = proj.codigo_html || '';
          document.getElementById('editorCss').value = proj.codigo_css || '';
          document.getElementById('editorJs').value = proj.codigo_js || '';
          updatePreview();
          switchMode('libre');
          MascotController.say(`Cargaste "${proj.titulo}" en el editor libre.`, 'OK');
        });

        card.querySelector('.btn-delete').addEventListener('click', async () => {
          try {
            const delRes = await fetch(`/api/proyectos/${proj.id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` }
            });
            if (delRes.ok) {
              if (editingProjectId === proj.id) {
                editingProjectId = null;
              }
              MascotController.say(`Proyecto "${proj.titulo}" eliminado.`, 'OK');
              loadProjects();
            }
          } catch (err) {
            MascotController.say('No se pudo eliminar el proyecto.', 'ERR');
          }
        });

        listEl.appendChild(card);
      });
    } catch (err) {
      statusEl.textContent = 'Error al consultar la API de proyectos.';
    }
  }

  function openAuthModal(mode = 'login') {
    authMode = mode;
    const modal = document.getElementById('authModal');
    const title = document.getElementById('authModalTitle');
    const tabLogin = document.getElementById('tabLogin');
    const tabRegister = document.getElementById('tabRegister');
    const nameGroup = document.getElementById('nameFieldGroup');
    const submitBtn = document.getElementById('btnSubmitAuth');
    const errorEl = document.getElementById('authError');

    errorEl.classList.add('hidden');
    errorEl.textContent = '';

    if (mode === 'register') {
      title.textContent = 'Crear cuenta';
      tabRegister.classList.add('active');
      tabLogin.classList.remove('active');
      nameGroup.classList.remove('hidden');
      submitBtn.textContent = 'Registrarse';
    } else {
      title.textContent = 'Iniciar sesión';
      tabLogin.classList.add('active');
      tabRegister.classList.remove('active');
      nameGroup.classList.add('hidden');
      submitBtn.textContent = 'Iniciar sesión';
    }

    modal.classList.remove('hidden');
  }

  function closeAuthModal() {
    document.getElementById('authModal').classList.add('hidden');
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    const nombre = document.getElementById('authNombre').value.trim();
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const errorEl = document.getElementById('authError');

    errorEl.classList.add('hidden');
    errorEl.textContent = '';

    const endpoint = authMode === 'register' ? '/api/auth/registro' : '/api/auth/login';
    const payload = authMode === 'register' ? { nombre, email, password } : { email, password };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok) {
        errorEl.textContent = data.error || 'No se pudo completar la autenticación.';
        errorEl.classList.remove('hidden');
        return;
      }

      setAuthState(data.token, data.usuario);
      closeAuthModal();
      document.getElementById('authForm').reset();
      MascotController.say(`¡Bienvenido, ${data.usuario.nombre}! Tu sesión está activa con JWT.`, 'OK');
    } catch (err) {
      errorEl.textContent = 'Error de conexión con el servidor.';
      errorEl.classList.remove('hidden');
    }
  }

  function initEvents() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchMode(btn.dataset.mode));
    });

    document.getElementById('btnAnalizarError').addEventListener('click', analyzeCode);
    document.getElementById('btnCargarEjemploError').addEventListener('click', loadSampleError);
    document.getElementById('btnEjecutarPreview').addEventListener('click', updatePreview);
    document.getElementById('btnGuardarProyecto').addEventListener('click', saveProject);
    document.getElementById('btnNuevoProyecto').addEventListener('click', clearEditor);

    document.getElementById('btnAuthModal').addEventListener('click', () => openAuthModal('login'));
    document.getElementById('btnCloseAuthModal').addEventListener('click', closeAuthModal);
    document.getElementById('tabLogin').addEventListener('click', () => openAuthModal('login'));
    document.getElementById('tabRegister').addEventListener('click', () => openAuthModal('register'));
    document.getElementById('authForm').addEventListener('submit', handleAuthSubmit);

    document.getElementById('btnLogout').addEventListener('click', () => {
      setAuthState(null, null);
      MascotController.say('Cerraste sesión. Puedes volver a entrar cuando quieras.', 'DA');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    MascotController.init();
    initEvents();
    renderUserBar();
    renderLessons();
    clearEditor();
    loadProjects();
  });
})();