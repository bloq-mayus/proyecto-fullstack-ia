let token = localStorage.getItem('empleo_token') || '';
let usuarioActual = null;

const authCard = document.getElementById('auth-card');
const appPanel = document.getElementById('app-panel');
const tabLogin = document.getElementById('tab-login');
const tabRegistro = document.getElementById('tab-registro');
const formLogin = document.getElementById('form-login');
const formRegistro = document.getElementById('form-registro');
const authMsg = document.getElementById('auth-msg');
const userBadge = document.getElementById('user-badge');
const btnLogout = document.getElementById('btn-logout');
const btnAddXp = document.getElementById('btn-add-xp');
const welcomeTitle = document.getElementById('welcome-title');
const userStats = document.getElementById('user-stats');
const formVacante = document.getElementById('form-vacante');
const vacantesLista = document.getElementById('vacantes-lista');

function headersAuth() {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

tabLogin.addEventListener('click', () => {
  tabLogin.classList.add('active');
  tabRegistro.classList.remove('active');
  formLogin.classList.remove('hidden');
  formRegistro.classList.add('hidden');
  authMsg.textContent = '';
});

tabRegistro.addEventListener('click', () => {
  tabRegistro.classList.add('active');
  tabLogin.classList.remove('active');
  formRegistro.classList.remove('hidden');
  formLogin.classList.add('hidden');
  authMsg.textContent = '';
});

function mostrarSesion(usuario) {
  usuarioActual = usuario;
  userBadge.textContent = usuario.nombre;
  btnLogout.classList.remove('hidden');
  authCard.classList.add('hidden');
  appPanel.classList.remove('hidden');
  welcomeTitle.textContent = `Hola, ${usuario.nombre}`;
  actualizarEstadisticas(usuario.xp, usuario.nivel);
  cargarVacantes();
}

function mostrarInvitado() {
  usuarioActual = null;
  token = '';
  localStorage.removeItem('empleo_token');
  userBadge.textContent = 'Invitado';
  btnLogout.classList.add('hidden');
  appPanel.classList.add('hidden');
  authCard.classList.remove('hidden');
}

function actualizarEstadisticas(xp, nivel) {
  userStats.textContent = `XP: ${xp} · Nivel: ${nivel}`;
}

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  authMsg.textContent = '';
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (!res.ok) {
    authMsg.textContent = data.error || 'Error al iniciar sesión';
    return;
  }
  token = data.token;
  localStorage.setItem('empleo_token', token);
  mostrarSesion(data.usuario);
});

formRegistro.addEventListener('submit', async (e) => {
  e.preventDefault();
  authMsg.textContent = '';
  const nombre = document.getElementById('reg-nombre').value;
  const email = document.getElementById('reg-email').value;
  const password = document.getElementById('reg-password').value;
  const res = await fetch('/api/auth/registro', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nombre, email, password })
  });
  const data = await res.json();
  if (!res.ok) {
    authMsg.textContent = data.error || 'Error al registrarse';
    return;
  }
  token = data.token;
  localStorage.setItem('empleo_token', token);
  mostrarSesion(data.usuario);
});

btnLogout.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  mostrarInvitado();
});

btnAddXp.addEventListener('click', async () => {
  const res = await fetch('/api/usuario/xp', {
    method: 'POST',
    headers: headersAuth(),
    body: JSON.stringify({ cantidad: 25 })
  });
  const data = await res.json();
  if (res.ok) {
    actualizarEstadisticas(data.xp, data.nivel);
  }
});

formVacante.addEventListener('submit', async (e) => {
  e.preventDefault();
  const titulo = document.getElementById('vac-titulo').value;
  const modo = document.getElementById('vac-modo').value;
  const tema = document.getElementById('vac-tema').value;
  const descripcion = document.getElementById('vac-desc').value;

  const res = await fetch('/api/proyectos', {
    method: 'POST',
    headers: headersAuth(),
    body: JSON.stringify({
      titulo,
      modo,
      tema,
      codigo_html: descripcion
    })
  });
  if (res.ok) {
    formVacante.reset();
    cargarVacantes();
  }
});

async function cargarVacantes() {
  const res = await fetch('/api/proyectos', { headers: headersAuth() });
  if (!res.ok) return;
  const data = await res.json();
  vacantesLista.innerHTML = '';
  if (!data.proyectos || data.proyectos.length === 0) {
    vacantesLista.innerHTML = '<p class="muted">Aún no hay vacantes guardadas.</p>';
    return;
  }
  for (const item of data.proyectos) {
    const div = document.createElement('div');
    div.className = 'vacante-item';
    div.innerHTML = `
      <div>
        <div class="vacante-meta">${item.modo} · ${item.tema || 'General'}</div>
        <h3>${item.titulo}</h3>
        <p class="muted">${item.codigo_html || ''}</p>
      </div>
      <button class="btn btn-danger" type="button" data-id="${item.id}">Eliminar</button>
    `;
    div.querySelector('button').addEventListener('click', async () => {
      await fetch(`/api/proyectos/${item.id}`, {
        method: 'DELETE',
        headers: headersAuth()
      });
      cargarVacantes();
    });
    vacantesLista.appendChild(div);
  }
}

async function iniciar() {
  if (!token) {
    mostrarInvitado();
    return;
  }
  const res = await fetch('/api/usuario/perfil', { headers: headersAuth() });
  if (!res.ok) {
    mostrarInvitado();
    return;
  }
  const data = await res.json();
  mostrarSesion(data.usuario);
}

iniciar();
