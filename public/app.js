let token = localStorage.getItem('empleo_token') || '';
let usuarioActual = null;
let chatAbortController = null;
let chatReintento = null;
let chatUsuarioSeleccionado = 0;
const mensajesRenderizados = new Set();

const vistaPrevia = document.getElementById('vista-previa');
const authCard = document.getElementById('auth-card');
const appPanel = document.getElementById('app-panel');
const tabLogin = document.getElementById('tab-login');
const tabRegistro = document.getElementById('tab-registro');
const formLogin = document.getElementById('form-login');
const formRegistro = document.getElementById('form-registro');
const authMsg = document.getElementById('auth-msg');
const userBadge = document.getElementById('user-badge');
const btnLogout = document.getElementById('btn-logout');
const btnIrRegistro = document.getElementById('btn-ir-registro');
const btnAddXp = document.getElementById('btn-add-xp');
const welcomeEyebrow = document.getElementById('welcome-eyebrow');
const welcomeTitle = document.getElementById('welcome-title');
const userStats = document.getElementById('user-stats');
const accionesContratista = document.getElementById('acciones-contratista');
const accionesTrabajador = document.getElementById('acciones-trabajador');
const formVacante = document.getElementById('form-vacante');
const vacantesTitulo = document.getElementById('vacantes-titulo');
const vacantesCount = document.getElementById('vacantes-count');
const vacantesLista = document.getElementById('vacantes-lista');
const chatUsuarios = document.getElementById('chat-usuarios');
const chatMensajes = document.getElementById('chat-mensajes');
const chatEstado = document.getElementById('chat-estado');
const chatInput = document.getElementById('chat-input');
const formChat = document.getElementById('form-chat');
const btnEnviarChat = formChat.querySelector('button[type="submit"]');

function headersAuth() {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

tabLogin.addEventListener('click', () => {
  tabLogin.classList.add('active');
  tabRegistro.classList.remove('active');
  formLogin.classList.remove('hidden');
  formRegistro.classList.add('hidden');
  authMsg.textContent = '';
