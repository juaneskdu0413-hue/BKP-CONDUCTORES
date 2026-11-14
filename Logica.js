// ════════════════════════════════════════════════════════
// CONFIGURACIÓN
// ════════════════════════════════════════════════════════
// Cuando conectemos Google Apps Script, esta es la ÚNICA línea
// que cambiará: pondremos la URL del script publicado aquí.
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbw8BUbPwGH4fFpJeJpXnJKRph3bbVXEyP8c5rxxlj4zQu-jKAU40sf3nrDnhBvngFjd/exec';

const STORAGE_KEY = 'jvk_checkins_registros';
const SESION_KEY = 'jvk_sesion_actual';

// ⚠️ Clave de admin: esta es solo una barrera simple para evitar que
// los conductores abran el panel por error, no seguridad robusta del
// lado servidor. Para no dejarla en texto plano en el código fuente
// (que es público), se guarda su hash SHA-256 y se compara contra el
// hash de lo que el usuario escribe, usando la Web Crypto API nativa
// del navegador.
//
// Para cambiar la clave: abre la consola del navegador y ejecuta
//   await hashSHA256('tu-nueva-clave')
// y reemplaza el valor de abajo con el resultado.
const CLAVE_ADMIN_HASH = 'de355d443082c1608e3e565aac0a9c85d4dcb2b9ab2585fdae7698e8daae27fe';

async function hashSHA256(texto) {
  const datos = new TextEncoder().encode(texto);
  const buffer = await crypto.subtle.digest('SHA-256', datos);
  return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ════════════════════════════════════════════════════════
// ESTADO
// ════════════════════════════════════════════════════════
let conductorSel = null;
let placaSel = null;
let tipoSel = null;
let gpsLat = null;
let gpsLng = null;
let gpsPrecision = null;
let filtroActivo = 'todos';
let sesion = null; // { rol: 'conductor'|'admin', nombre, placa }

// ── Estado del formulario de viajes ──
let clienteSel = null;
let viajesHoyCache = [];

// ════════════════════════════════════════════════════════
// INICIALIZACIÓN
// ════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  inicializarLogin();
  inicializarBotones();
  inicializarTabs();
  inicializarFormularioViaje();
  restaurarSesion();
});

function restaurarSesion() {
  try {
    const raw = sessionStorage.getItem(SESION_KEY);
    if (raw) {
      sesion = JSON.parse(raw);
      entrarConSesion();
    }
  } catch (e) { /* sin sesión previa */ }
}

function inicializarLogin() {
  let rolElegido = null;
  let datosElegidos = null;

  document.querySelectorAll('#chips-identidad .chip-opcion').forEach(c => {
    c.addEventListener('click', () => {
      seleccionarChip('#chips-identidad', c);
      rolElegido = c.dataset.rol;
      datosElegidos = { nombre: c.dataset.val, placa: c.dataset.placa || null };
      document.getElementById('admin-clave-box').style.display = (rolElegido === 'admin') ? 'block' : 'none';
      document.getElementById('login-err').style.display = 'none';
    });
  });

  document.getElementById('btn-login').addEventListener('click', async () => {
    const err = document.getElementById('login-err');
    err.style.display = 'none';

    if (!rolElegido) { alert('Selecciona quién eres.'); return; }

    if (rolElegido === 'admin') {
      const clave = document.getElementById('admin-clave').value;
      const claveHash = await hashSHA256(clave);
      if (claveHash !== CLAVE_ADMIN_HASH) {
        err.textContent = 'Clave incorrecta.';
        err.style.display = 'block';
        return;
      }
      sesion = { rol: 'admin', nombre: 'Coordinación' };
    } else {
      sesion = { rol: 'conductor', nombre: datosElegidos.nombre, placa: datosElegidos.placa };
    }

    sessionStorage.setItem(SESION_KEY, JSON.stringify(sesion));
    entrarConSesion();
  });
}

function entrarConSesion() {
  document.getElementById('vista-login').classList.remove('activa');
  document.getElementById('tabs-nav').style.display = 'flex';

  if (sesion.rol === 'admin') {
    // Admin: solo ve el Panel de Coordinación
    document.getElementById('tab-conductor').style.display = 'none';
    document.getElementById('tab-panel').style.display = 'inline-block';
    window.location.href = 'resumen.html';
  } else {
    // Conductor: solo ve su formulario de registro, con su nombre/placa fijos
    document.getElementById('tab-conductor').style.display = 'inline-block';
    document.getElementById('tab-panel').style.display = 'none';
    conductorSel = sesion.nombre;
    placaSel = sesion.placa;
    document.getElementById('conductor-fijo').textContent = sesion.nombre;
    document.getElementById('placa-fija').textContent = sesion.placa;
    cambiarVista('conductor');
  }
}

function cerrarSesion() {
  sessionStorage.removeItem(SESION_KEY);
  sesion = null;
  conductorSel = null;
  placaSel = null;
  document.getElementById('tabs-nav').style.display = 'none';
  document.querySelectorAll('.vista').forEach(el => el.classList.remove('activa'));
  document.getElementById('vista-login').classList.add('activa');
  document.querySelectorAll('#chips-identidad .chip-opcion').forEach(x => x.classList.remove('sel'));
  document.getElementById('admin-clave-box').style.display = 'none';
  document.getElementById('admin-clave').value = '';
}

function seleccionarChip(grupoSelector, elementoSeleccionado) {
  document.querySelectorAll(grupoSelector + ' .chip-opcion').forEach(x => x.classList.remove('sel'));
  elementoSeleccionado.classList.add('sel');
}

function inicializarBotones() {
  document.getElementById('btn-gps').addEventListener('click', capturarGPS);
  document.getElementById('btn-enviar').addEventListener('click', enviarCheckin);
  document.getElementById('btn-refrescar').addEventListener('click', cargarYRenderPanel);
  document.getElementById('btn-limpiar').addEventListener('click', limpiarTodo);
  document.getElementById('tab-salir').addEventListener('click', cerrarSesion);

  document.querySelectorAll('#chips-tipo .chip-opcion').forEach(c => {
    c.addEventListener('click', () => {
      seleccionarChip('#chips-tipo', c);
      tipoSel = c.dataset.val;
    });
  });
}

function inicializarTabs() {
  document.getElementById('tab-conductor').addEventListener('click', () => cambiarVista('conductor'));
  document.getElementById('tab-panel').addEventListener('click', () => cambiarVista('panel'));
}

// ════════════════════════════════════════════════════════
// CAPTURA DE GPS (nativo del navegador, sin API externa)
// ════════════════════════════════════════════════════════
function capturarGPS() {
  const btn = document.getElementById('btn-gps');
  const estado = document.getElementById('gps-estado');
  const err = document.getElementById('gps-err');
  const coordsEl = document.getElementById('gps-coords');

  err.classList.remove('vis');
  coordsEl.classList.remove('vis');

  if (!navigator.geolocation) {
    err.textContent = 'Tu navegador no soporta geolocalización.';
    err.classList.add('vis');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Capturando...';
  estado.textContent = 'Esperando permiso de ubicación...';

  navigator.geolocation.getCurrentPosition(
    onGPSExito,
    onGPSError,
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
  );
}

function onGPSExito(pos) {
  gpsLat = pos.coords.latitude;
  gpsLng = pos.coords.longitude;
  gpsPrecision = Math.round(pos.coords.accuracy);

  const estado = document.getElementById('gps-estado');
  const coordsEl = document.getElementById('gps-coords');
  const btn = document.getElementById('btn-gps');

  estado.textContent = '✓ Ubicación capturada';
  coordsEl.textContent = `${gpsLat.toFixed(5)}, ${gpsLng.toFixed(5)} (±${gpsPrecision}m)`;
  coordsEl.classList.add('vis');
  btn.disabled = false;
  btn.textContent = 'Capturar de nuevo';
}

function onGPSError(error) {
  let msg = 'No se pudo obtener tu ubicación.';
  if (error.code === 1) msg = 'Permiso de ubicación denegado. Actívalo en la configuración del navegador.';
  if (error.code === 2) msg = 'Ubicación no disponible en este momento.';
  if (error.code === 3) msg = 'Se agotó el tiempo de espera. Intenta de nuevo.';

  const err = document.getElementById('gps-err');
  const estado = document.getElementById('gps-estado');
  const btn = document.getElementById('btn-gps');

  err.textContent = msg;
  err.classList.add('vis');
  estado.textContent = 'Toca el botón para capturar tu ubicación';
  btn.disabled = false;
  btn.textContent = 'Capturar ubicación';
}

// ════════════════════════════════════════════════════════
// ENVÍO DE CHECK-IN
// ════════════════════════════════════════════════════════
async function enviarCheckin() {
  const nota = document.getElementById('nota').value.trim();

  if (!conductorSel) { alert('Selecciona el conductor.'); return; }
  if (!placaSel)     { alert('Selecciona el vehículo.'); return; }
  if (!tipoSel)      { alert('Selecciona el tipo de registro.'); return; }
  if (!nota)         { alert('Escribe una nota o el lugar donde estás.'); return; }

  const btnEnviar = document.getElementById('btn-enviar');
  btnEnviar.disabled = true;
  btnEnviar.textContent = 'Guardando...';

  const ahora = new Date();
  const registro = {
    id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    conductor: conductorSel,
    placa: placaSel,
    tipo: tipoSel,
    nota: nota,
    lat: gpsLat,
    lng: gpsLng,
    precision: gpsPrecision,
    timestamp: ahora.toISOString(),
    fecha: `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(ahora.getDate())}`
  };

  try {
    await guardarRegistro(registro);
    mostrarConfirmacion(registro, ahora);
    resetearFormularioParcial();
  } catch (e) {
    alert('No se pudo guardar el registro. Verifica tu conexión e intenta de nuevo.');
    console.error(e);
  } finally {
    btnEnviar.disabled = false;
    btnEnviar.textContent = 'Confirmar registro';
  }
}

function mostrarConfirmacion(registro, ahora) {
  const horaTxt = `${pad(ahora.getHours())}:${pad(ahora.getMinutes())}`;
  document.getElementById('confirmacion-detalle').textContent =
    `${registro.conductor} — ${registro.placa} — ${registro.tipo} — ${horaTxt}` +
    (registro.lat ? ' — GPS capturado' : ' — sin GPS');

  const conf = document.getElementById('confirmacion');
  conf.classList.add('vis');
  setTimeout(() => conf.classList.remove('vis'), 4000);
}

function resetearFormularioParcial() {
  document.getElementById('nota').value = '';
  document.querySelectorAll('#chips-tipo .chip-opcion').forEach(x => x.classList.remove('sel'));
  tipoSel = null;
  gpsLat = null; gpsLng = null; gpsPrecision = null;
  document.getElementById('gps-estado').textContent = 'Toca el botón para capturar tu ubicación';
  document.getElementById('gps-coords').classList.remove('vis');
  document.getElementById('btn-gps').textContent = 'Capturar ubicación';
}

// ════════════════════════════════════════════════════════
// CAPA DE ALMACENAMIENTO
// ════════════════════════════════════════════════════════
// IMPORTANTE: estas son las únicas dos funciones que cambiarán
// cuando conectemos Google Apps Script. Por ahora usan localStorage
// (solo guarda en este navegador/dispositivo).
//
// Cuando tengamos la URL del Apps Script, estas funciones harán
// fetch() hacia ese endpoint en vez de tocar localStorage.
// ════════════════════════════════════════════════════════

async function guardarRegistro(registro) {
  if (APPS_SCRIPT_URL) {
    // ── Modo centralizado (Google Sheets) ──
    await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      body: JSON.stringify(registro)
    });
  } else {
    // ── Modo local de prueba (localStorage) ──
    const registros = obtenerRegistrosLocal();
    registros.push(registro);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(registros));
  }
}

async function obtenerRegistros() {
  if (APPS_SCRIPT_URL) {
    // ── Modo centralizado (Google Sheets) ──
    const res = await fetch(APPS_SCRIPT_URL);
    const data = await res.json();
    return data;
  } else {
    // ── Modo local de prueba (localStorage) ──
    return obtenerRegistrosLocal();
  }
}

function obtenerRegistrosLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

async function limpiarTodo() {
  if (!confirm('¿Borrar todos los registros guardados? Esta acción no se puede deshacer.')) return;

  if (APPS_SCRIPT_URL) {
    alert('Borrar registros centralizados debe hacerse directamente en la hoja de Google Sheets, por seguridad.');
    return;
  }

  localStorage.removeItem(STORAGE_KEY);
  cargarYRenderPanel();
}

// ════════════════════════════════════════════════════════
// SUB-VISTAS DEL CONDUCTOR (check-in/out  ↔  registrar viaje)
// ════════════════════════════════════════════════════════
function cambiarSubVistaConductor(sub) {
  document.getElementById('panel-checkin').style.display = sub === 'checkin' ? 'block' : 'none';
  document.getElementById('panel-viajes').style.display = sub === 'viajes' ? 'block' : 'none';
  document.getElementById('subtab-checkin').classList.toggle('activo', sub === 'checkin');
  document.getElementById('subtab-viajes').classList.toggle('activo', sub === 'viajes');
  if (sub === 'viajes') cargarMisViajesHoy();
}

// ════════════════════════════════════════════════════════
// FORMULARIO DE VIAJES
// ════════════════════════════════════════════════════════
function inicializarFormularioViaje() {
  document.getElementById('subtab-checkin').addEventListener('click', () => cambiarSubVistaConductor('checkin'));
  document.getElementById('subtab-viajes').addEventListener('click', () => cambiarSubVistaConductor('viajes'));
  document.getElementById('btn-guardar-viaje').addEventListener('click', guardarViaje);

  const inputContenedor = document.getElementById('viaje-contenedor');
  inputContenedor.addEventListener('input', () => {
    inputContenedor.value = inputContenedor.value.toUpperCase().replace(/\s+/g, '').slice(0, 11);
  });

  document.querySelectorAll('#chips-cliente .chip-opcion').forEach(c => {
    c.addEventListener('click', () => {
      seleccionarChip('#chips-cliente', c);
      clienteSel = c.dataset.val;
      const otro = document.getElementById('viaje-cliente-otro');
      if (clienteSel === '__otro__') {
        otro.style.display = 'block';
      } else {
        otro.style.display = 'none';
        otro.value = '';
      }
    });
  });

  document.getElementById('viaje-valor').addEventListener('input', (e) => formatearValorCOP(e.target));
}

function formatearValorCOP(input) {
  const digitos = input.value.replace(/\D/g, '');
  input.value = digitos ? '$ ' + Number(digitos).toLocaleString('es-CO') : '';
}

function valorNumerico(input) {
  return Number(input.value.replace(/\D/g, '')) || 0;
}

function obtenerClienteSeleccionado() {
  if (clienteSel === '__otro__') return document.getElementById('viaje-cliente-otro').value.trim();
  return clienteSel;
}

function validarContenedorISO(v) {
  return /^[A-Z]{4}[0-9]{7}$/.test(v);
}

function hoyKeyLocal() {
  const h = new Date();
  return `${h.getFullYear()}-${pad(h.getMonth() + 1)}-${pad(h.getDate())}`;
}

// POST genérico para las acciones de "Viajes". Header explícito a
// text/plain (igual que el body-string del check-in legacy) para que el
// Web App de Apps Script lo reciba sin preflight CORS.
async function postAccionViaje(body) {
  const res = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify(body)
  });
  return await res.json();
}

async function obtenerViajes() {
  const res = await fetch(APPS_SCRIPT_URL + '?hoja=viajes');
  return await res.json();
}

async function guardarViaje() {
  const contenedor = document.getElementById('viaje-contenedor').value.trim();
  const cliente = obtenerClienteSeleccionado();
  const valorInput = document.getElementById('viaje-valor');
  const valor = valorNumerico(valorInput);

  const avisoContenedor = document.getElementById('viaje-contenedor-aviso');
  const avisoValor = document.getElementById('viaje-valor-aviso');
  avisoContenedor.classList.remove('vis');
  avisoValor.classList.remove('vis');

  if (!validarContenedorISO(contenedor)) {
    avisoContenedor.textContent = 'Formato inválido. Debe ser 4 letras + 7 números (ej: MSNU2867900).';
    avisoContenedor.classList.add('vis');
    return;
  }
  if (!cliente) { alert('Selecciona o escribe el cliente.'); return; }
  if (!valor || valor <= 0) { alert('Escribe el valor del viaje.'); return; }

  const btn = document.getElementById('btn-guardar-viaje');
  btn.disabled = true;
  btn.textContent = 'Guardando...';

  try {
    const hoy = hoyKeyLocal();
    const viajesHoy = (await obtenerViajes()).filter(v =>
      String(v.Fecha).slice(0, 10) === hoy && String(v.Anulado).trim() !== 'SI'
    );
    const duplicado = viajesHoy.find(v => String(v.Contenedor).trim().toUpperCase() === contenedor);
    if (duplicado) {
      const continuar = confirm(`El contenedor ${contenedor} ya fue registrado hoy por ${duplicado.Conductor} (${duplicado.Placa}). ¿Continuar de todas formas?`);
      if (!continuar) return;
    }

    if (valor < 100000 || valor > 1000000) {
      const continuar = confirm(`El valor ${valorInput.value} está fuera del rango usual ($100.000 – $1.000.000). ¿Confirmar de todas formas?`);
      if (!continuar) return;
    }

    const id = Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const resultado = await postAccionViaje({
      accion: 'crearViaje',
      id,
      placa: placaSel,
      conductor: conductorSel,
      contenedor,
      cliente,
      valor,
      observaciones: ''
    });

    if (!resultado.ok) { alert(resultado.error || 'No se pudo guardar el viaje.'); return; }

    mostrarConfirmacionViaje({ contenedor, cliente, valor });
    resetearFormularioViaje();
    cargarMisViajesHoy();
  } catch (e) {
    alert('No se pudo guardar el viaje. Verifica tu conexión e intenta de nuevo.');
    console.error(e);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar viaje';
  }
}

function mostrarConfirmacionViaje(viaje) {
  document.getElementById('confirmacion-viaje-detalle').textContent =
    `${viaje.contenedor} — ${viaje.cliente} — $${Number(viaje.valor).toLocaleString('es-CO')}`;

  const conf = document.getElementById('confirmacion-viaje');
  conf.classList.add('vis');
  setTimeout(() => conf.classList.remove('vis'), 4000);
}

function resetearFormularioViaje() {
  document.getElementById('viaje-contenedor').value = '';
  document.getElementById('viaje-valor').value = '';
  document.getElementById('viaje-cliente-otro').value = '';
  document.getElementById('viaje-cliente-otro').style.display = 'none';
  document.querySelectorAll('#chips-cliente .chip-opcion').forEach(x => x.classList.remove('sel'));
  clienteSel = null;
}

let viajesHoyPeticionId = 0;

async function cargarMisViajesHoy() {
  // Guard contra respuestas fuera de orden: si dos llamadas se solapan
  // (ej. cambio de pestaña + guardado casi simultáneo), solo pinta la
  // de la petición más reciente — evita que una respuesta vieja y lenta
  // sobrescriba la lista recién actualizada.
  const miPeticionId = ++viajesHoyPeticionId;
  const hoy = hoyKeyLocal();
  let todos;
  try {
    todos = await obtenerViajes();
  } catch (e) {
    console.error(e);
    return;
  }
  if (miPeticionId !== viajesHoyPeticionId) return;
  if (!Array.isArray(todos)) { console.error('Respuesta inesperada de viajes:', todos); return; }

  viajesHoyCache = todos.filter(v =>
    String(v.Placa).trim() === placaSel &&
    String(v.Conductor).trim() === conductorSel &&
    String(v.Fecha).slice(0, 10) === hoy
  );
  renderListaViajes(viajesHoyCache);
}

function renderListaViajes(viajes) {
  const lista = document.getElementById('lista-mis-viajes');
  lista.innerHTML = '';

  if (viajes.length === 0) {
    lista.innerHTML = `<div class="vacio"><div class="vacio-icono">📭</div>Sin viajes registrados hoy.</div>`;
    return;
  }

  viajes.forEach(v => lista.appendChild(crearTarjetaViaje(v)));
}

function crearTarjetaViaje(v) {
  const anulado = String(v.Anulado).trim() === 'SI';
  const facturado = String(v.Estado).trim() === 'Facturado';
  const bloqueado = anulado || facturado;

  const card = document.createElement('div');
  card.className = 'viaje-card' + (anulado ? ' anulado' : '');
  card.dataset.id = v.ID;
  card.innerHTML = `
    <div>
      <div class="viaje-contenedor">${escapeHtml(v.Contenedor)}</div>
      <div class="viaje-meta">${escapeHtml(v.Cliente)} · $${Number(v.Valor).toLocaleString('es-CO')}</div>
      <div class="viaje-meta">
        <span class="viaje-estado-badge ${facturado ? 'facturado' : 'pendiente'}">${facturado ? 'Facturado' : 'Pendiente'}</span>
        ${anulado ? '<span class="viaje-estado-badge" style="color:var(--rojo)">Anulado</span>' : ''}
      </div>
    </div>
    <div class="viaje-acciones">
      <button class="btn-editar-viaje" ${bloqueado ? 'disabled' : ''}>Editar</button>
      <button class="btn-anular-viaje" ${bloqueado ? 'disabled' : ''}>Anular</button>
    </div>`;
  card.querySelector('.btn-editar-viaje').addEventListener('click', () => iniciarEdicionViaje(v.ID));
  card.querySelector('.btn-anular-viaje').addEventListener('click', (e) => anularViajeConductor(v.ID, e.currentTarget));
  return card;
}

function iniciarEdicionViaje(id) {
  const viaje = viajesHoyCache.find(v => String(v.ID) === String(id));
  const card = document.querySelector(`.viaje-card[data-id="${CSS.escape(String(id))}"]`);
  if (!viaje || !card) return;

  card.innerHTML = `
    <div style="grid-column:1 / -1;display:flex;flex-direction:column;gap:8px;">
      <input type="text" style="min-height:auto;height:38px;" class="form-textarea edit-contenedor" value="${escapeHtml(viaje.Contenedor)}">
      <input type="text" style="min-height:auto;height:38px;" class="form-textarea edit-cliente" value="${escapeHtml(viaje.Cliente)}">
      <input type="text" style="min-height:auto;height:38px;" class="form-textarea edit-valor" value="${Number(viaje.Valor).toLocaleString('es-CO')}">
      <textarea style="min-height:50px;" class="form-textarea edit-obs" placeholder="Observaciones">${escapeHtml(viaje.Observaciones || '')}</textarea>
      <div class="viaje-acciones">
        <button class="btn-guardar-edicion">Guardar</button>
        <button class="btn-cancelar-edicion">Cancelar</button>
      </div>
    </div>`;

  card.querySelector('.edit-contenedor').addEventListener('input', (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/\s+/g, '').slice(0, 11);
  });
  card.querySelector('.edit-valor').addEventListener('input', (e) => formatearValorCOP(e.target));
  card.querySelector('.btn-guardar-edicion').addEventListener('click', (e) => confirmarEdicionViaje(id, card, e.currentTarget));
  card.querySelector('.btn-cancelar-edicion').addEventListener('click', cancelarEdicionViaje);
}

function cancelarEdicionViaje() {
  renderListaViajes(viajesHoyCache);
}

async function confirmarEdicionViaje(id, card, btn) {
  const contenedor = card.querySelector('.edit-contenedor').value.trim().toUpperCase();
  const cliente = card.querySelector('.edit-cliente').value.trim();
  const valor = valorNumerico(card.querySelector('.edit-valor'));
  const observaciones = card.querySelector('.edit-obs').value.trim();

  if (!validarContenedorISO(contenedor)) { alert('Formato de contenedor inválido (4 letras + 7 números).'); return; }
  if (!cliente) { alert('El cliente no puede estar vacío.'); return; }
  if (!valor || valor <= 0) { alert('El valor del viaje no es válido.'); return; }

  // El backend exige contenedor/cliente/valor/observaciones completos en
  // cada llamada a editarViaje — se reenvían los 4 aunque solo cambie uno.
  if (btn) btn.disabled = true;
  try {
    const resultado = await postAccionViaje({
      accion: 'editarViaje',
      id,
      placa: placaSel,
      conductor: conductorSel,
      contenedor,
      cliente,
      valor,
      observaciones
    });

    if (!resultado.ok) { alert(resultado.error || 'No se pudo editar el viaje.'); return; }
    cargarMisViajesHoy();
  } catch (e) {
    alert('No se pudo editar el viaje. Verifica tu conexión e intenta de nuevo.');
    console.error(e);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function anularViajeConductor(id, btn) {
  if (!confirm('¿Anular este viaje? No se puede deshacer.')) return;

  if (btn) btn.disabled = true;
  try {
    const resultado = await postAccionViaje({ accion: 'anularViaje', id, placa: placaSel, conductor: conductorSel });
    if (!resultado.ok) { alert(resultado.error || 'No se pudo anular el viaje.'); return; }
    cargarMisViajesHoy();
  } catch (e) {
    alert('No se pudo anular el viaje. Verifica tu conexión e intenta de nuevo.');
    console.error(e);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ════════════════════════════════════════════════════════
// NAVEGACIÓN ENTRE VISTAS
// ════════════════════════════════════════════════════════
function cambiarVista(vista) {
  document.querySelectorAll('.vista').forEach(el => el.classList.remove('activa'));
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('activo'));
  document.getElementById('vista-' + vista).classList.add('activa');
  document.getElementById('tab-' + vista).classList.add('activo');
  if (vista === 'panel') cargarYRenderPanel();
}

async function cargarYRenderPanel() {
  const registros = await obtenerRegistros();
  renderPanel(registros);
}

// ════════════════════════════════════════════════════════
// RENDER DEL PANEL DE COORDINACIÓN
// ════════════════════════════════════════════════════════
function renderPanel(todosRegistros) {
  const hoy = new Date();
  document.getElementById('panel-fecha').textContent =
    `${pad(hoy.getDate())}/${pad(hoy.getMonth() + 1)}/${hoy.getFullYear()} — ${pad(hoy.getHours())}:${pad(hoy.getMinutes())}`;

  const hoyKey = `${hoy.getFullYear()}-${pad(hoy.getMonth() + 1)}-${pad(hoy.getDate())}`;
  let registros = todosRegistros.filter(r => String(r.fecha).slice(0, 10) === hoyKey);

  actualizarResumen(registros);
  actualizarFiltros(registros);

  if (filtroActivo !== 'todos') {
    registros = registros.filter(r => r.conductor === filtroActivo);
  }
  registros = [...registros].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  renderListaRegistros(registros);
}

function actualizarResumen(registros) {
  const conGps = registros.filter(r => r.lat).length;
  const sinGps = registros.length - conGps;
  const conductoresUnicos = new Set(registros.map(r => r.conductor)).size;

  document.getElementById('r-total').textContent = registros.length;
  document.getElementById('r-gps').textContent = conGps;
  document.getElementById('r-sin-gps').textContent = sinGps;
  document.getElementById('r-conductores').textContent = conductoresUnicos;
}

function actualizarFiltros(registros) {
  const conductores = ['todos', ...new Set(registros.map(r => r.conductor))];
  const filtrosEl = document.getElementById('filtros');
  filtrosEl.innerHTML = '';

  conductores.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'filtro-btn' + (c === filtroActivo ? ' activo' : '');
    btn.textContent = c === 'todos' ? 'Todos' : c;
    btn.addEventListener('click', () => {
      filtroActivo = c;
      cargarYRenderPanel();
    });
    filtrosEl.appendChild(btn);
  });
}

function renderListaRegistros(registros) {
  const lista = document.getElementById('reg-lista');
  lista.innerHTML = '';

  if (registros.length === 0) {
    lista.innerHTML = `<div class="vacio"><div class="vacio-icono">📭</div>Sin registros todavía hoy.</div>`;
    return;
  }

  registros.forEach(r => lista.appendChild(crearTarjetaRegistro(r)));
}

function crearTarjetaRegistro(r) {
  const d = new Date(r.timestamp);
  const horaTxt = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const tieneGps = !!r.lat;

  const card = document.createElement('div');
  card.className = 'reg-card' + (tieneGps ? ' con-gps' : '');
  card.innerHTML = `
    <div>
      <div class="reg-hora">${horaTxt}</div>
      <div class="reg-tipo">${r.tipo}</div>
    </div>
    <div>
      <div class="reg-conductor">${r.conductor}</div>
      <div class="reg-placa">${r.placa}</div>
    </div>
    <div>
      <div class="reg-nota">${escapeHtml(r.nota)}</div>
      ${tieneGps
        ? `<div class="reg-gps">📍 <a href="https://www.google.com/maps?q=${r.lat},${r.lng}" target="_blank">${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}</a> (±${r.precision}m)</div>`
        : `<div class="reg-gps" style="color:var(--amarillo)">Sin ubicación GPS</div>`}
    </div>
    <div style="text-align:right">
      <span class="reg-badge ${tieneGps ? 'gps' : 'sin-gps'}">${tieneGps ? 'Con GPS' : 'Sin GPS'}</span>
    </div>`;
  return card;
}

// ════════════════════════════════════════════════════════
// UTILIDADES
// ════════════════════════════════════════════════════════
function pad(n) { return String(n).padStart(2, '0'); }

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}