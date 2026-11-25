window.MascotController = (() => {
  const tips = {
    lecciones: [
      'Lee el ejemplo con calma antes de responder. Cada detalle cuenta.',
      'Prueba explicar el concepto con tus propias palabras antes de pasar al reto.',
      'Si una respuesta no funciona, vuelve al ejemplo y observa qué cambia.'
    ],
    errores: [
      'Revisa que cada llave y cada paréntesis tenga su cierre correspondiente.',
      'En HTML, comprueba que las etiquetas estén bien anidadas y cerradas.',
      'En JavaScript, compara valores con === y revisa los mensajes de error.'
    ],
    libre: [
      'Empieza con una plantilla y modifica una cosa a la vez para ver qué sucede.',
      'Ejecuta la vista previa después de cada cambio para comprobar tu idea.',
      'Dale un título descriptivo a tu proyecto para encontrarlo fácilmente.'
    ],
    proyectos: [
      'Busca por título o tema para encontrar rápidamente tus proyectos.',
      'Abre un proyecto guardado para continuar trabajando en él.'
    ]
  };
  const introductions = {
    lecciones: 'Elige una lección, explora el ejemplo y pregúntame qué necesitas.',
    errores: 'Comparte tu código, analízalo y te ayudaré a interpretar el resultado.',
    libre: 'Este espacio es tuyo. Pregúntame cómo empezar, probar o guardar.',
    proyectos: 'Aquí puedes encontrar tus proyectos y seguir construyendo.'
  };
  const cheers = [
    '¡Vas muy bien! Cada pequeño paso cuenta.',
    'Aprender lleva práctica. ¡Confía en todo lo que ya has avanzado!',
    'Los errores son parte del camino. ¡Tú puedes!',
    'Sigue creando: las grandes ideas empiezan con curiosidad.'
  ];
  const states = ['neutral', 'pensando', 'celebrando', 'alerta'];
  let mode = 'lecciones';
  let tipIndex = 0;
  let cheerIndex = 0;
  let customTip = '';
  let contextProvider = null;
  let initialized = false;

  function say(message, state = 'neutral') {
    const bubble = document.getElementById('mascotBubble');
    const avatar = document.getElementById('mascotAvatar');
    const mood = states.includes(state) ? state : 'neutral';
    if (bubble) bubble.textContent = String(message ?? '');
    if (avatar) {
      avatar.dataset.state = mood;
      avatar.setAttribute('aria-label', `Bit, estado ${mood}`);
    }
  }

  function setMode(nextMode) {
    mode = Object.prototype.hasOwnProperty.call(tips, nextMode) ? nextMode : 'lecciones';
    tipIndex = 0;
    customTip = '';
    say(introductions[mode], 'neutral');
  }

  function setTip(text) {
    customTip = typeof text === 'string' ? text.trim() : '';
  }

  function answer(question, context) {
    const words = question.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const clue = /pista|ayuda|ayudame|orienta|empiezo|empezar|inicio/.test(words);
    const error = /error|fall[ao]|equivoc|diagnos|problema|correg|arregl/.test(words);
    const example = /ejemplo|codigo|funciona|practica/.test(words);
    if (context.modo === 'lecciones') {
      const lesson = context.leccion;
      if (/respuesta|opcion|reto|pregunta|repaso/.test(words)) return `Para el reto de ${lesson.titulo}, lee la pregunta y compara cada opción con los puntos clave. Pista: ${lesson.pista}`;
      if (clue || error) return `En ${lesson.titulo}: ${lesson.pista}`;
      if (example) return `El ejemplo de ${lesson.categoria} aparece debajo de «Ejemplo práctico». Léelo línea por línea y relaciona lo que hace con esta idea: ${lesson.puntosClave[0]}`;
      if (/explic|resum|significa|que es|por que|para que|entiend|concepto|tema/.test(words)) return `${lesson.titulo}: ${lesson.explicacion.join(' ')} Punto clave: ${lesson.puntosClave[0]}`;
      return `Estás viendo ${lesson.titulo}. ${lesson.explicacion[0]} Puedes preguntarme por la explicación, el ejemplo o una pista.`;
    }
    if (context.modo === 'errores') {
      if (!context.tieneCodigo) return 'Escribe o pega un fragmento, elige su lenguaje y pulsa «Analizar código». Después puedo ayudarte con el diagnóstico.';
      if (!context.diagnostico) return `Hay código de ${context.lenguaje} listo para revisar. Pulsa «Analizar código» para que pueda orientarte con el resultado actual.`;
      if (!context.diagnostico.problemas.length) return `La revisión básica de ${context.lenguaje} no encontró los patrones que conoce. Eso no garantiza que el código sea correcto: pruébalo también en su entorno y revisa los mensajes de error.`;
      const first = context.diagnostico.problemas[0];
      return `En el diagnóstico de ${context.lenguaje} encontré ${context.diagnostico.problemas.length} posible(s) problema(s). ${first.titulo}: ${first.detalle} Es una orientación, no una validación completa.`;
    }
    if (context.modo === 'libre') {
      if (/guard|cuenta|sesion/.test(words)) {
        if (!context.tieneSesion) return 'Para guardar, inicia sesión, escribe un título y pulsa «Guardar proyecto». Tu código permanece en el editor.';
        if (!context.titulo) return 'Escribe un título para tu proyecto y pulsa «Guardar proyecto». Después podrás abrirlo desde Mis proyectos.';
        return `El proyecto «${context.titulo}» puede guardarse con el botón «Guardar proyecto». Después podrás continuar desde Mis proyectos.`;
      }
      if (/vista|ejecut|probar|ver|preview/.test(words)) return 'Pulsa «Ejecutar vista» para probar HTML, CSS y JavaScript. La vista está aislada y bloquea conexiones externas; otros lenguajes necesitan su propio entorno.';
      if (!context.lenguajes.length) return 'El editor está vacío. Elige una plantilla o escribe HTML para empezar; después agrega estilos y, si quieres, interacción con JavaScript.';
      if ((error || clue || example) && context.observaciones.length) return `Al revisar el editor encontré una posible mejora: ${context.observaciones[0]} Esta revisión es orientativa y puede equivocarse.`;
      return `Tu editor contiene ${context.lenguajes.join(', ')}. Prueba el resultado con «Ejecutar vista» y modifica una cosa a la vez. Si quieres conservarlo, inicia sesión y guarda el proyecto.`;
    }
    if (!context.tieneSesion) return 'Inicia sesión para consultar, abrir y administrar tus proyectos guardados.';
    if (/^Cargando proyectos/.test(context.estado)) return 'Tus proyectos se están cargando. Espera un momento y vuelve a preguntarme.';
    if (/^No se pudieron cargar/.test(context.estado)) return 'No se pudo cargar la lista. Revisa la conexión o tu sesión y vuelve a abrir Mis proyectos.';
    if (!context.total) return 'Todavía no tienes proyectos guardados. Entra en Revisión libre, crea uno y pulsa «Guardar proyecto».';
    if (!context.visibles) return 'No hay proyectos visibles con los filtros actuales. Prueba borrar la búsqueda o elegir «Todos los modos».';
    return `Puedes ver ${context.visibles} de ${context.total} proyecto(s). Busca por título o tema y pulsa «Abrir» para continuar, o «Eliminar» si ya no lo necesitas.`;
  }

  function respond(question) {
    const context = contextProvider && contextProvider();
    if (!context) {
      say('Elige una sección y pregúntame sobre su contenido.', 'pensando');
      return;
    }
    say(answer(question, context), 'pensando');
  }

  function giveTip() {
    if (contextProvider) {
      respond('pista');
      return;
    }
    if (customTip) {
      say(customTip, 'pensando');
      return;
    }
    const list = tips[mode];
    say(list[tipIndex % list.length], 'pensando');
    tipIndex += 1;
  }

  function cheer() {
    say(cheers[cheerIndex % cheers.length], 'celebrando');
    cheerIndex += 1;
  }

  function init(provider) {
    if (initialized) return;
    const tipButton = document.getElementById('btnMascotTip');
    const cheerButton = document.getElementById('btnMascotCheer');
    const form = document.getElementById('mascotForm');
    const input = document.getElementById('mascotInput');
    if (!tipButton || !cheerButton || !form || !input) return;
    contextProvider = typeof provider === 'function' ? provider : null;
    tipButton.addEventListener('click', giveTip);
    cheerButton.addEventListener('click', cheer);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const question = input.value.trim();
      if (!question) {
        say('Escribe una pregunta sobre la sección en la que estás.', 'pensando');
        return;
      }
      respond(question);
    });
    initialized = true;
  }

  return { init, say, setMode, setTip, giveTip, cheer, respond };
})();