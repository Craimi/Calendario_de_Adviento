// URL base de tu Worker (sin barra final)
const API_URL = 'https://calendarioapi.jesus-medina-zx999.workers.dev';

const tableroEl = document.getElementById('tablero-30');
const estadoEl = document.getElementById('estado-conexion');
const cupoEl = document.getElementById('cupo-info');

// Elementos del modal
const modalBackdrop = document.getElementById('modal-backdrop');
const modalVentana = modalBackdrop.querySelector('.modal-ventana');
const modalInsignia = document.getElementById('modal-insignia');
const modalTitulo = document.getElementById('modal-titulo');
const modalCuerpo = document.getElementById('modal-cuerpo');
const modalAceptar = document.getElementById('modal-aceptar');

// Estado que viene del Worker (la fecha y el avance los decide el servidor, no el reloj de la página)
let diaServidor = 0;        // día del calendario según el servidor (0 = aún no empieza)
let abiertas = 0;           // regalos normales ya abiertos
let peticionEnCurso = false;
const regalosAbiertos = new Map(); // casilla → regalo ya recibido en esta visita

const modalEscena = modalBackdrop.querySelector('.modal-escena');
const modalCartaBlanca = modalBackdrop.querySelector('.modal-carta-blanca');
const modalSobreAzul = modalBackdrop.querySelector('.modal-sobre-azul');

function rangoAleatorio(min, max) {
  return min + Math.random() * (max - min);
}

function generarRotacionesModal() {
  // Sentido al azar para la carta blanca de enfrente: 1 (horario) o -1 (antihorario)
  const sentidoBlanca = Math.random() < 0.5 ? 1 : -1;
  const anguloBlanca = rangoAleatorio(2.5, 5.5);
  const rotBlanca = Number((anguloBlanca * sentidoBlanca).toFixed(2));

  // Sentido opuesto para el recuadro azul de atrás, garantizando separación suficiente para asomarse
  const sentidoAzul = -sentidoBlanca;
  const separacionMinima = 5.5;
  const anguloAzul = Math.min(8.5, Math.max(anguloBlanca + separacionMinima, rangoAleatorio(8.0, 10.5)));
  const rotAzul = Number((anguloAzul * sentidoAzul).toFixed(2));

  return { rotBlanca, rotAzul };
}

const contenedorPrincipal = document.querySelector('.contenedor');
let elementoPrevio = null;

function abrirModal({ insignia = '🐧', titulo, htmlCuerpo }) {
  const { rotBlanca, rotAzul } = generarRotacionesModal();

  modalEscena.style.setProperty('--rot-blanca', `${rotBlanca}deg`);
  modalEscena.style.setProperty('--rot-azul', `${rotAzul}deg`);

  modalInsignia.textContent = insignia;
  modalTitulo.textContent = titulo;
  modalCuerpo.innerHTML = htmlCuerpo;
  if (modalBackdrop.hidden) elementoPrevio = document.activeElement;
  contenedorPrincipal.inert = true;
  modalBackdrop.hidden = false;
  modalAceptar.focus();
}

function cerrarModal() {
  modalBackdrop.hidden = true;
  modalCuerpo.innerHTML = '';
  modalEscena.classList.remove('con-video', 'ancha');
  contenedorPrincipal.inert = false;
  if (elementoPrevio) elementoPrevio.focus();
  elementoPrevio = null;
}

modalAceptar.addEventListener('click', cerrarModal);

modalBackdrop.addEventListener('click', (evento) => {
  if (evento.target === modalBackdrop) {
    cerrarModal();
  }
});

document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && !modalBackdrop.hidden) {
    cerrarModal();
  }
});

// ---------- Conexión con el Worker ----------
async function pedir(ruta, opciones) {
  const res = await fetch(`${API_URL}${ruta}`, opciones);
  let datos = null;
  try { datos = await res.json(); } catch { /* respuesta sin JSON */ }
  return { ok: res.ok, status: res.status, datos };
}

function calcularCupoDisponible() {
  return Math.max(0, Math.min(diaServidor, 30) - abiertas);
}

function actualizarIndicadorCupo() {
  if (diaServidor < 1) {
    cupoEl.textContent = 'El calendario empieza el 1 de diciembre 🐧';
    return;
  }
  const disponibles = calcularCupoDisponible();
  cupoEl.textContent = `Día ${diaServidor} · Regalos disponibles: ${disponibles}`;
}

function marcarAbierta(casilla) {
  const boton = casilla === 31
    ? document.getElementById('casilla-especial')
    : tableroEl.querySelector(`[data-casilla="${casilla}"]`);
  if (!boton) return;
  boton.classList.add('abierta');
  if (casilla !== 31) boton.setAttribute('aria-label', 'Casilla sorpresa ya abierta');
}

async function cargarEstado() {
  try {
    const { ok, datos } = await pedir('/estado');
    if (!ok || !datos || !Array.isArray(datos.casillas)) throw new Error('estado');

    diaServidor = Number(datos.dia) || 0;
    abiertas = Number(datos.abiertas) || 0;
    datos.casillas.filter((c) => c.abierta).forEach((c) => marcarAbierta(Number(c.numero_casilla)));

    // Solo aparece mientras el Worker tenga la variable DIA_SIMULADO (pruebas)
    estadoEl.hidden = !datos.simulado;
    if (datos.simulado) estadoEl.textContent = `🧪 Modo de prueba: simulando el día ${diaServidor}`;
    actualizarIndicadorCupo();
  } catch {
    cupoEl.textContent = 'No se pudo cargar el calendario. Recarga la página en un momento.';
  }
}

// Las fotos se guardan como "/foto/<id>": se completan con la dirección del Worker
function normalizarRegalo(r) {
  const url = r.url && r.url.startsWith('/') ? `${API_URL}${r.url}` : r.url;
  let datos = r.datos;
  // En los lugares, "url_resuelta" es la misma imagen pero con nombres (se muestra al acertar)
  if (datos && typeof datos.url_resuelta === 'string' && datos.url_resuelta.startsWith('/')) {
    datos = { ...datos, url_resuelta: `${API_URL}${datos.url_resuelta}` };
  }
  return { id: r.orden, tipo: r.tipo, titulo: r.titulo, mensaje: r.mensaje ?? '', url, datos };
}

const MENSAJES_ERROR = {
  sin_cupo: {
    insignia: '🐧❄️', titulo: 'Aún no hay más aperturas disponibles',
    texto: 'Ya usaste el cupo correspondiente al día de hoy. Mañana se suma una apertura más.'
  },
  no_empieza: {
    insignia: '🐧🔒', titulo: 'Todavía no empieza',
    texto: 'El calendario se abre el <strong>1 de diciembre</strong>. ¡Falta poquito!'
  },
  bloqueada: {
    insignia: '🐧🔒', titulo: 'Casilla Especial Bloqueada',
    texto: 'Esta sorpresa final está guardada para el <strong>31 de diciembre</strong> (o posterior). ¡Falta poquito!'
  },
  preparando: {
    insignia: '🐧🎁', titulo: 'Este regalo se está preparando',
    texto: 'Todavía no está listo, pero lo estará muy pronto. Vuelve a intentarlo en un rato 💙'
  },
  ocupado: {
    insignia: '🐧❄️', titulo: 'Un momento',
    texto: 'Hubo un pequeño tropiezo. Toca la casilla otra vez.'
  },
  red: {
    insignia: '🐧📡', titulo: 'No hay conexión',
    texto: 'No pude comunicarme con el calendario. Revisa tu internet e inténtalo otra vez.'
  },
  otro: {
    insignia: '🐧❄️', titulo: 'Algo salió mal',
    texto: 'Tuve un problema para abrir esta casilla. Inténtalo de nuevo en un momento.'
  }
};

function mostrarMensaje(clave) {
  const m = MENSAJES_ERROR[clave] || MENSAJES_ERROR.otro;
  abrirModal({ insignia: m.insignia, titulo: m.titulo, htmlCuerpo: `<p>${m.texto}</p>` });
}

function obtenerIdYoutube(url) {
  const coincidencia = (url || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  return coincidencia ? coincidencia[1] : null;
}

// ---------- Construcción de cada tipo de regalo ----------
const escaparHtml = (texto) => String(texto ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const TITULO_BODA = 'El día de nuestra boda';

const BROMAS_LUGAR = [
  'Uy, piensa y repite jsjs',
  'Mmm, casi... pero no 🐧',
  'Jsjs no, ese no fue. Otra vez',
  'Ese no es, haz memoria 💭'
];

const lugaresResueltos = new Set();
let regaloActual = null;
let paginaCarta = 0;

// ---- Cartas con páginas: una línea con solo "---" separa una página de otra ----
const SEPARADOR_PAGINA = /\n\s*---\s*\n/;

function dividirPaginas(texto) {
  const paginas = String(texto ?? '').split(SEPARADOR_PAGINA).map((p) => p.trim()).filter(Boolean);
  return paginas.length ? paginas : [''];
}

function mostrarPaginaCarta(indice) {
  const paginas = dividirPaginas(regaloActual.mensaje);
  paginaCarta = Math.min(paginas.length - 1, Math.max(0, indice));

  const papel = modalCuerpo.querySelector('.carta-papel');
  const texto = papel.querySelector('p');
  texto.textContent = paginas[paginaCarta];
  texto.classList.remove('pasar');
  void texto.offsetWidth; // reinicia la animación
  texto.classList.add('pasar');
  papel.scrollTop = 0;

  modalCuerpo.querySelector('.carta-contador').textContent = `${paginaCarta + 1} / ${paginas.length}`;
  modalCuerpo.querySelector('[data-pagina="-1"]').setAttribute('aria-disabled', String(paginaCarta === 0));
  modalCuerpo.querySelector('[data-pagina="1"]').setAttribute('aria-disabled', String(paginaCarta === paginas.length - 1));
}

function cambiarPaginaCarta(boton) {
  if (boton.getAttribute('aria-disabled') === 'true') return;
  mostrarPaginaCarta(paginaCarta + Number(boton.dataset.pagina));
}

function construirLugar(regalo) {
  const { opciones = [], correcta = 0, url_resuelta: urlResuelta = '' } = regalo.datos || {};
  const resuelto = lugaresResueltos.has(regalo.id);
  // Imagen sin nombres mientras no acierte; con nombres cuando ya acertó
  const urlMapa = resuelto && urlResuelta ? urlResuelta : regalo.url;
  if (urlResuelta && !resuelto) new Image().src = urlResuelta; // se precarga para que el cambio sea instantáneo
  const botones = opciones
    .map((texto, i) => `<button type="button" class="lugar-opcion" data-opcion="${i}">${escaparHtml(texto)}</button>`)
    .join('');

  return {
    insignia: '🐧📍',
    titulo: regalo.titulo,
    html: `
      <div class="lugar">
        <figure class="lugar-mapa">
          <img src="${escaparHtml(urlMapa)}" alt="Captura de un mapa">
        </figure>
        <div class="lugar-opciones"${resuelto ? ' hidden' : ''}>${botones}</div>
        <p class="lugar-aviso" aria-live="polite"${resuelto ? ' hidden' : ''}>Toca tu respuesta</p>
        <div class="lugar-nota"${resuelto ? '' : ' hidden'}>
          <strong>📍 ${escaparHtml(opciones[correcta])}</strong>
          <p>${escaparHtml(regalo.mensaje)}</p>
        </div>
      </div>`
  };
}

// Cambia la imagen del mapa por la que tiene nombres (si el regalo la trae)
function revelarNombresMapa(contenedor, url) {
  const img = contenedor.querySelector('.lugar-mapa img');
  if (!img || !url) return;
  const nueva = new Image();
  nueva.onload = () => { // solo se cambia si la imagen con nombres cargó bien
    if (!img.isConnected) return;
    img.classList.add('cambiando');
    setTimeout(() => {
      img.src = url;
      img.classList.remove('cambiando');
    }, 180);
  };
  nueva.src = url;
}

function responderLugar(boton) {
  if (boton.getAttribute('aria-disabled') === 'true') return;

  const contenedor = boton.closest('.lugar');
  const aviso = contenedor.querySelector('.lugar-aviso');

  if (Number(boton.dataset.opcion) === Number(regaloActual.datos.correcta)) {
    lugaresResueltos.add(regaloActual.id);
    contenedor.querySelectorAll('.lugar-opcion').forEach((b) => b.setAttribute('aria-disabled', 'true'));
    boton.classList.add('acertada');
    aviso.textContent = '¡Ese es! 💙';
    revelarNombresMapa(contenedor, regaloActual.datos.url_resuelta);

    setTimeout(() => {
      if (!contenedor.isConnected) return; // cerraron la ventana antes de tiempo
      contenedor.querySelector('.lugar-opciones').hidden = true;
      aviso.hidden = true;
      contenedor.querySelector('.lugar-nota').hidden = false;
    }, 700);
    return;
  }

  boton.classList.add('fallada');
  boton.setAttribute('aria-disabled', 'true');
  aviso.textContent = BROMAS_LUGAR[Math.floor(Math.random() * BROMAS_LUGAR.length)];
  aviso.classList.remove('sacudir');
  void aviso.offsetWidth; // reinicia la animación
  aviso.classList.add('sacudir');
}

function construirLista(regalo, clase, insignia) {
  const items = (regalo.datos && regalo.datos.items) || [];
  const intro = regalo.mensaje ? `<p class="lista-intro">${escaparHtml(regalo.mensaje)}</p>` : '';
  const elementos = items
    .map((item, i) => `<li style="--i:${i}">${escaparHtml(item)}</li>`)
    .join('');

  return {
    insignia,
    titulo: regalo.titulo,
    html: `${intro}<ul class="lista-regalo lista-${clase}">${elementos}</ul>`
  };
}

function construirRegalo(regalo) {
  const mensaje = escaparHtml(regalo.mensaje);
  const esVideo = regalo.tipo === 'youtube' || regalo.tipo === 'especial';
  const idVideo = esVideo ? obtenerIdYoutube(regalo.url) : null;

  if (idVideo) {
    return {
      insignia: regalo.tipo === 'especial' ? '🐧✨' : '🐧🎵',
      titulo: regalo.titulo,
      video: true,
      html: `
        <p>${mensaje}</p>
        <div class="video-marco">
          <iframe
            src="https://www.youtube-nocookie.com/embed/${idVideo}?autoplay=1&playsinline=1"
            title="${escaparHtml(regalo.titulo)}"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerpolicy="strict-origin-when-cross-origin"
            allowfullscreen></iframe>
        </div>`
    };
  }

  if (regalo.tipo === 'foto' && regalo.url) {
    return {
      insignia: '🐧📸',
      titulo: regalo.titulo,
      html: `
        <figure class="polaroid">
          <img src="${escaparHtml(regalo.url)}" alt="${escaparHtml(regalo.titulo)}">
          <figcaption>${mensaje}</figcaption>
        </figure>`
    };
  }

  if (regalo.tipo === 'fragmento_carta') {
    const paginas = dividirPaginas(regalo.mensaje);
    const varias = paginas.length > 1;
    paginaCarta = 0;

    return {
      insignia: '🐧💌',
      titulo: regalo.titulo,
      html: `
        <div class="carta${varias ? ' paginada' : ''}">
          <div class="carta-papel"><p>${escaparHtml(paginas[0])}</p></div>
          ${varias ? `
          <div class="carta-nav">
            <button type="button" class="carta-btn" data-pagina="-1" aria-disabled="true">← Anterior</button>
            <span class="carta-contador" aria-live="polite">1 / ${paginas.length}</span>
            <button type="button" class="carta-btn" data-pagina="1">Siguiente →</button>
          </div>` : ''}
        </div>`
    };
  }

  if (regalo.tipo === 'lugar') return construirLugar(regalo);
  if (regalo.tipo === 'razones') return construirLista(regalo, 'razones', '🐧💙');
  if (regalo.tipo === 'deseos') return construirLista(regalo, 'deseos', '🐧🌠');

  if (regalo.tipo === 'constelacion') {
    return {
      insignia: '🐧✨',
      titulo: regalo.titulo,
      ancha: true,
      html: `
        <div class="constelacion-par">
          <figure class="polaroid">
            <img src="${escaparHtml(regalo.url)}" alt="Constelación de un día especial">
            <figcaption>${mensaje}</figcaption>
          </figure>
          <figure class="polaroid">
            <div class="incognita" role="img" aria-label="Una incógnita"><span>?</span></div>
            <figcaption>${escaparHtml(TITULO_BODA)}</figcaption>
          </figure>
        </div>`
    };
  }

  return {
    insignia: '🐧🎁',
    titulo: `[${regalo.tipo}] ${regalo.titulo}`,
    html: `<p>${mensaje}</p>`
  };
}

function mostrarRegaloEnModal(regalo) {
  regaloActual = regalo;
  const vista = construirRegalo(regalo);

  abrirModal({
    insignia: vista.insignia,
    titulo: vista.titulo,
    htmlCuerpo: vista.html
  });
  modalEscena.classList.toggle('con-video', Boolean(vista.video));
  modalEscena.classList.toggle('ancha', Boolean(vista.ancha));
}

// Un solo "escuchador" para los botones que aparecen dentro de la ventana
modalCuerpo.addEventListener('click', (evento) => {
  if (!regaloActual) return;

  const opcion = evento.target.closest('[data-opcion]');
  if (opcion && regaloActual.tipo === 'lugar') {
    responderLugar(opcion);
    return;
  }

  const pagina = evento.target.closest('[data-pagina]');
  if (pagina && regaloActual.tipo === 'fragmento_carta') cambiarPaginaCarta(pagina);
});

// Flechas del teclado para pasar las páginas de una carta
document.addEventListener('keydown', (evento) => {
  if (modalBackdrop.hidden || !regaloActual || regaloActual.tipo !== 'fragmento_carta') return;
  if (!modalCuerpo.querySelector('.carta-nav')) return;

  if (evento.key === 'ArrowRight') mostrarPaginaCarta(paginaCarta + 1);
  if (evento.key === 'ArrowLeft') mostrarPaginaCarta(paginaCarta - 1);
});

// Pide al Worker abrir una casilla (la 31 es la especial) y muestra el resultado
async function abrirCasilla(boton, numeroCasilla) {
  // Si ya se vio en esta visita, se muestra sin volver a preguntar
  if (regalosAbiertos.has(numeroCasilla)) {
    mostrarRegaloEnModal(regalosAbiertos.get(numeroCasilla));
    return;
  }
  if (peticionEnCurso) return; // evita doble clic mientras se espera la respuesta

  peticionEnCurso = true;
  boton.setAttribute('aria-busy', 'true');
  try {
    const { ok, datos } = await pedir('/abrir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ casilla: numeroCasilla })
    });

    if (ok && datos && datos.regalo) {
      const regalo = normalizarRegalo(datos.regalo);
      regalosAbiertos.set(numeroCasilla, regalo);
      marcarAbierta(numeroCasilla);
      diaServidor = Number(datos.dia) || diaServidor;
      abiertas = Number(datos.abiertas) || abiertas;
      actualizarIndicadorCupo();
      mostrarRegaloEnModal(regalo);
      return;
    }

    if (datos && Number.isFinite(Number(datos.dia))) {
      diaServidor = Number(datos.dia);
      abiertas = Number(datos.abiertas) || abiertas;
      actualizarIndicadorCupo();
    }
    mostrarMensaje(datos && MENSAJES_ERROR[datos.error] ? datos.error : 'otro');
  } catch {
    mostrarMensaje('red');
  } finally {
    peticionEnCurso = false;
    boton.removeAttribute('aria-busy');
  }
}

function renderizarTablero30() {
  tableroEl.innerHTML = '';
  const simbolos = ['🐧', '❄️', '💙', '🐧', '❄️'];

  for (let i = 1; i <= 30; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'casilla';
    btn.dataset.casilla = String(i);
    btn.dataset.tipo = 'normal';
    btn.setAttribute('aria-label', 'Casilla sorpresa');
    btn.textContent = simbolos[(i - 1) % simbolos.length];

    btn.addEventListener('click', () => abrirCasilla(btn, i));
    tableroEl.appendChild(btn);
  }
}

const casillaEspecialEl = document.getElementById('casilla-especial');
casillaEspecialEl.addEventListener('click', () => abrirCasilla(casillaEspecialEl, 31));

renderizarTablero30();
cargarEstado();