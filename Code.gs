/**
 * ════════════════════════════════════════════════════════════════
 * BACKEND PRINCIPAL — BKP CONDUCTORES (Google Apps Script)
 * ════════════════════════════════════════════════════════════════
 *
 * Este es el código REAL que debe vivir en el archivo principal del
 * proyecto de Apps Script ligado al Google Sheet (el que ya recibe
 * los check-in/check-out de index.html). Se guarda aquí, en el repo,
 * solo como copia de referencia versionada — igual que RespaldoDrive.gs —
 * pero el que realmente corre es el que está pegado en:
 *   Google Sheet → Extensiones → Apps Script
 *
 * CÓMO ACTUALIZAR EL BACKEND REAL (una sola vez por cambio):
 * 1. Abre el Google Sheet → Extensiones → Apps Script.
 * 2. Abre el archivo que tiene doGet/doPost (hoy solo tenía la lógica
 *    de check-in) y REEMPLAZA todo su contenido por el de este archivo.
 * 3. Guarda (ícono de disquete).
 * 4. Implementar → Gestionar implementaciones → ícono de lápiz en la
 *    implementación activa → Nueva versión → Implementar.
 *    (La URL del Web App NO cambia — sigue siendo la misma que ya
 *    está puesta en Logica.js y resumen.html).
 * 5. Probar antes de avisar que está listo:
 *      - GET  {URL}                 → debe devolver el array de "Registros" igual que siempre.
 *      - GET  {URL}?hoja=viajes     → debe devolver [] (hoja "Viajes" recién creada, vacía).
 *      - POST {URL} con body de check-in normal (sin "accion") → debe seguir funcionando igual.
 *
 * QUÉ CAMBIÓ RESPECTO AL ORIGINAL:
 * - doGet: si recibe ?hoja=viajes devuelve la hoja "Viajes" nueva.
 *   Sin parámetros, comportamiento IDÉNTICO al original (hoja "Registros").
 * - doPost: si el body NO tiene campo "accion", comportamiento IDÉNTICO
 *   al original (append a "Registros"). Si tiene "accion", se enruta a
 *   las funciones nuevas de viajes (crearViaje/editarViaje/anularViaje/
 *   marcarFacturado).
 * ────────────────────────────────────────────────────────────────
 */

const NOMBRE_HOJA = 'Registros';
const NOMBRE_HOJA_VIAJES = 'Viajes';
const ZONA_HORARIA = 'America/Bogota';

function doGet(e) {
  const params = (e && e.parameter) || {};
  if ((params.hoja || '').toLowerCase() === 'viajes') {
    const hoja = obtenerOCrearHojaViajes();
    const rango = hoja.getDataRange();
    const valores = rango.getValues();
    const textos = rango.getDisplayValues();
    const encabezados = valores.shift();
    textos.shift();

    // Columnas de texto plano: se leen con getDisplayValues() para que
    // 'ID'/'Fecha'/'Hora'/'Contenedor'/'N° Factura' lleguen tal cual se ven
    // en la hoja, nunca como Date/Number autoconvertido por Sheets.
    const columnasTexto = ['ID', 'Fecha', 'Hora', 'Contenedor', 'N° Factura'];

    const viajes = valores.map((fila, f) => {
      const obj = {};
      encabezados.forEach((col, i) => {
        obj[col] = columnasTexto.indexOf(col) !== -1 ? textos[f][i] : fila[i];
      });
      return obj;
    });

    return ContentService
      .createTextOutput(JSON.stringify(viajes))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // ── Legacy: SIN cambios respecto al backend original ──
  const hoja = obtenerOCrearHoja();
  const datos = hoja.getDataRange().getValues();
  const encabezados = datos.shift();

  const registros = datos.map(fila => {
    const obj = {};
    encabezados.forEach((col, i) => { obj[col] = fila[i]; });
    return obj;
  });

  return ContentService
    .createTextOutput(JSON.stringify(registros))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const body = JSON.parse(e.postData.contents);

  // ── Legacy: check-in/check-out, body SIN campo "accion" — SIN cambios ──
  if (!body.accion) {
    const registro = body;
    const hoja = obtenerOCrearHoja();

    hoja.appendRow([
      registro.id,
      registro.conductor,
      registro.placa,
      registro.tipo,
      registro.nota,
      registro.lat || '',
      registro.lng || '',
      registro.precision || '',
      registro.timestamp,
      registro.fecha
    ]);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // ── Acciones nuevas de "Viajes" ──
  try {
    let resultado;
    switch (body.accion) {
      case 'crearViaje':      resultado = crearViaje(body); break;
      case 'editarViaje':     resultado = editarViaje(body); break;
      case 'anularViaje':     resultado = anularViaje(body); break;
      case 'marcarFacturado': resultado = marcarFacturado(body); break;
      default:
        resultado = { ok: false, error: 'Acción no reconocida: ' + body.accion };
    }
    return ContentService
      .createTextOutput(JSON.stringify(resultado))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function obtenerOCrearHoja() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = libro.getSheetByName(NOMBRE_HOJA);

  if (!hoja) {
    hoja = libro.insertSheet(NOMBRE_HOJA);
    hoja.appendRow(['id', 'conductor', 'placa', 'tipo', 'nota', 'lat', 'lng', 'precision', 'timestamp', 'fecha']);
  }

  return hoja;
}

function obtenerOCrearHojaViajes() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = libro.getSheetByName(NOMBRE_HOJA_VIAJES);

  if (!hoja) {
    hoja = libro.insertSheet(NOMBRE_HOJA_VIAJES);
    hoja.appendRow(['ID', 'Fecha', 'Hora', 'Placa', 'Conductor', 'Contenedor', 'Cliente', 'Valor', 'Estado', 'N° Factura', 'Observaciones', 'Anulado']);
    forzarColumnasComoTexto(hoja, ['ID', 'Fecha', 'Hora', 'Contenedor', 'N° Factura']);
  }

  return hoja;
}

// Fuerza formato de texto plano ('@') en columnas que deben verse EXACTAMENTE
// como se escriben (ids, fechas 'yyyy-MM-dd', horas 'HH:mm', contenedores,
// n° de factura) — evita que Sheets las autoconvierta a fecha/hora/número
// real, que es justo lo que rompería las comparaciones de texto en
// filaViajeYPermiso() y el parsing en el cliente.
function forzarColumnasComoTexto(hoja, nombresColumnas) {
  const cols = mapaColumnasViajes(hoja);
  nombresColumnas.forEach(nombre => {
    const col = cols[nombre];
    if (!col) return;
    const letra = columnaALetra(col);
    hoja.getRange(letra + ':' + letra).setNumberFormat('@');
  });
}

function columnaALetra(col) {
  let letra = '';
  while (col > 0) {
    const resto = (col - 1) % 26;
    letra = String.fromCharCode(65 + resto) + letra;
    col = Math.floor((col - 1) / 26);
  }
  return letra;
}

function hoyBogota()  { return Utilities.formatDate(new Date(), ZONA_HORARIA, 'yyyy-MM-dd'); }
function horaBogota() { return Utilities.formatDate(new Date(), ZONA_HORARIA, 'HH:mm'); }

// Mapa nombre-de-columna -> índice 1-based (para getRange), leído del
// encabezado real de la hoja — así no depende de un orden fijo en el código.
function mapaColumnasViajes(hoja) {
  const encabezados = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0];
  const mapa = {};
  encabezados.forEach((nombre, i) => { mapa[nombre] = i + 1; });
  return mapa;
}

// Busca la fila (1-based) de un viaje por ID usando TextFinder nativo de
// Sheets — más eficiente que recorrer con JS cuando la hoja crezca.
function buscarFilaViajePorId(hoja, id) {
  if (hoja.getLastRow() < 2) return null;
  const col = mapaColumnasViajes(hoja).ID;
  const rango = hoja.getRange(2, col, hoja.getLastRow() - 1, 1);
  const encontrado = rango.createTextFinder(String(id)).matchEntireCell(true).findNext();
  return encontrado ? encontrado.getRow() : null;
}

function validarCamposViaje(body) {
  const contenedor = String(body.contenedor || '').trim().toUpperCase();
  const cliente = String(body.cliente || '').trim();
  const valor = Number(body.valor);
  if (!/^[A-Z]{4}[0-9]{7}$/.test(contenedor)) return { error: 'Formato de contenedor inválido (4 letras + 7 números).' };
  if (!cliente) return { error: 'Falta el cliente.' };
  if (!valor || valor <= 0) return { error: 'Valor del viaje inválido.' };
  return { contenedor, cliente, valor };
}

function crearViaje(body) {
  const placa = String(body.placa || '').trim();
  const conductor = String(body.conductor || '').trim();
  if (!placa || !conductor) return { ok: false, error: 'Falta placa o conductor.' };

  const v = validarCamposViaje(body);
  if (v.error) return { ok: false, error: v.error };

  const hoja = obtenerOCrearHojaViajes();
  const id = body.id || (Date.now() + '-' + Math.random().toString(36).slice(2, 7));

  hoja.appendRow([
    id, hoyBogota(), horaBogota(), placa, conductor, v.contenedor, v.cliente,
    v.valor, 'Pendiente', '', String(body.observaciones || ''), 'NO'
  ]);

  return { ok: true, id };
}

// Valida que quien pide editar/anular sea dueño del viaje (misma placa +
// conductor que la fila), que sea del día de hoy, y que no esté ya
// facturado ni ya anulado. Devuelve {error} o {hoja, fila, cols}.
function filaViajeYPermiso(body) {
  const hoja = obtenerOCrearHojaViajes();
  const fila = buscarFilaViajePorId(hoja, body.id);
  if (!fila) return { error: 'Viaje no encontrado.' };

  const cols = mapaColumnasViajes(hoja);
  const rangoFila = hoja.getRange(fila, 1, 1, hoja.getLastColumn());
  const valores = rangoFila.getValues()[0];
  const textos = rangoFila.getDisplayValues()[0]; // 'Fecha' se compara como texto 'yyyy-MM-dd'

  const placaFila = String(valores[cols.Placa - 1] || '').trim();
  const conductorFila = String(valores[cols.Conductor - 1] || '').trim();
  const fechaFila = String(textos[cols.Fecha - 1] || '').trim();
  const estadoFila = String(valores[cols.Estado - 1] || '').trim();
  const anuladoFila = String(valores[cols.Anulado - 1] || '').trim();

  if (placaFila !== String(body.placa || '').trim() || conductorFila !== String(body.conductor || '').trim()) {
    return { error: 'No tienes permiso sobre este viaje.' };
  }
  if (fechaFila !== hoyBogota()) {
    return { error: 'Solo puedes modificar viajes del día actual.' };
  }
  if (estadoFila === 'Facturado') {
    return { error: 'Este viaje ya fue facturado y no se puede modificar.' };
  }
  if (anuladoFila === 'SI') {
    return { error: 'Este viaje ya está anulado.' };
  }

  return { hoja, fila, cols };
}

function editarViaje(body) {
  if (!body.id) return { ok: false, error: 'Falta el ID del viaje.' };

  const r = filaViajeYPermiso(body);
  if (r.error) return { ok: false, error: r.error };

  const v = validarCamposViaje(body);
  if (v.error) return { ok: false, error: v.error };

  r.hoja.getRange(r.fila, r.cols.Contenedor).setValue(v.contenedor);
  r.hoja.getRange(r.fila, r.cols.Cliente).setValue(v.cliente);
  r.hoja.getRange(r.fila, r.cols.Valor).setValue(v.valor);
  r.hoja.getRange(r.fila, r.cols.Observaciones).setValue(String(body.observaciones || ''));

  return { ok: true };
}

function anularViaje(body) {
  if (!body.id) return { ok: false, error: 'Falta el ID del viaje.' };

  const r = filaViajeYPermiso(body);
  if (r.error) return { ok: false, error: r.error };

  r.hoja.getRange(r.fila, r.cols.Anulado).setValue('SI');
  return { ok: true };
}

function marcarFacturado(body) {
  const numeroFactura = String(body.numeroFactura || '').trim();
  if (!body.id) return { ok: false, error: 'Falta el ID del viaje.' };
  if (!numeroFactura) return { ok: false, error: 'Falta el número de factura.' };

  const hoja = obtenerOCrearHojaViajes();
  const fila = buscarFilaViajePorId(hoja, body.id);
  if (!fila) return { ok: false, error: 'Viaje no encontrado.' };

  const cols = mapaColumnasViajes(hoja);
  const valores = hoja.getRange(fila, 1, 1, hoja.getLastColumn()).getValues()[0];
  const estadoFila = String(valores[cols.Estado - 1] || '').trim();
  const anuladoFila = String(valores[cols.Anulado - 1] || '').trim();

  if (anuladoFila === 'SI') return { ok: false, error: 'No se puede facturar un viaje anulado.' };
  if (estadoFila === 'Facturado') return { ok: false, error: 'Este viaje ya fue facturado.' };

  hoja.getRange(fila, cols.Estado).setValue('Facturado');
  hoja.getRange(fila, cols['N° Factura']).setValue(numeroFactura);

  return { ok: true };
}
