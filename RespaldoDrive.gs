/**
 * ════════════════════════════════════════════════════════════════
 * RESPALDO AUTOMÁTICO EN GOOGLE DRIVE — BKP CONDUCTORES
 * ════════════════════════════════════════════════════════════════
 *
 * Qué hace esto:
 * Cada vez que se ejecuta (manual o por trigger diario), toma la hoja
 * de cálculo donde vive la pestaña "Registros" (el mismo Google Sheet
 * que ya recibe los check-in/check-out desde la app), hace una COPIA
 * completa de ese archivo y la guarda en una carpeta de Google Drive
 * con fecha en el nombre. Así queda un historial de respaldos aunque
 * alguien borre o dañe accidentalmente la hoja en vivo.
 *
 * No modifica nada del Apps Script que ya tienes conectado a la app
 * (doGet/doPost). Esto se agrega como funciones NUEVAS en el MISMO
 * proyecto de Apps Script — conviven sin chocar con lo que ya existe.
 *
 * ────────────────────────────────────────────────────────────────
 * CÓMO INSTALARLO (una sola vez)
 * ────────────────────────────────────────────────────────────────
 * 1. Abre el Google Sheet de BKP Conductores (la hoja "Registros").
 * 2. Extensiones → Apps Script. Se abre el editor donde ya está el
 *    código que procesa los check-in (doGet/doPost, etc.) — no lo
 *    toques.
 * 3. Crea un archivo nuevo dentro del mismo proyecto: ícono "+" junto
 *    a "Archivos" → Script → nómbralo, por ejemplo, "RespaldoDrive".
 * 4. Pega todo el contenido de este archivo ahí.
 * 5. Reemplaza FOLDER_ID más abajo:
 *      a. En Google Drive, crea una carpeta, por ejemplo
 *         "BKP Conductores — Respaldos".
 *      b. Ábrela y copia el ID de la URL:
 *         https://drive.google.com/drive/folders/ESTE_ES_EL_ID
 *      c. Pégalo en la constante FOLDER_ID de abajo.
 * 6. Guarda (ícono de disquete) y ejecuta la función
 *    "respaldarEnDrive" una vez manualmente (▶ Ejecutar, eligiendo
 *    esa función en el menú desplegable) para autorizar los permisos
 *    (te pedirá aprobar acceso a Drive — es tu propia cuenta).
 * 7. Verifica en Drive que apareció el archivo de respaldo.
 * 8. (Opcional pero recomendado) Programa que corra solo todos los
 *    días: en el editor de Apps Script, ícono de reloj ("Activadores"
 *    / "Triggers") → "+ Añadir activador" →
 *       Función: respaldarEnDrive
 *       Origen del evento: Basado en tiempo
 *       Tipo: Temporizador diario
 *       Hora: la que prefieras (ej. 11 pm, después del último check-out)
 *    Guarda.
 * 9. Copia el link de la carpeta de Drive (botón "Compartir" → "Copiar
 *    enlace", o simplemente la URL de la carpeta) y pégalo en la
 *    constante DRIVE_FOLDER_URL dentro de resumen.html (está al inicio
 *    del <script>, ahora mismo vacía: DRIVE_FOLDER_URL = ''). Eso hace
 *    que el botón "Respaldo en Drive" del panel muestre el estado
 *    "configurado" y el enlace directo a la carpeta.
 *
 * A partir de ahí, todo corre solo — no hay que volver a tocarlo salvo
 * que quieras cambiar la hora o la carpeta.
 * ────────────────────────────────────────────────────────────────
 */

// ID de la carpeta de Drive donde se guardan los respaldos.
// Pégalo aquí (ver paso 5 arriba). Ejemplo: '1AbCdEfGhIjKlMnOpQrStUvWxYz'
const FOLDER_ID = 'PEGA_AQUI_EL_ID_DE_TU_CARPETA';

/**
 * Copia el Google Sheet completo (todas las pestañas, incluida
 * "Registros") dentro de la carpeta de respaldos, con la fecha en
 * el nombre. Se puede ejecutar manualmente o dejar en un trigger diario.
 */
function respaldarEnDrive() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const archivoOriginal = DriveApp.getFileById(ss.getId());
  const carpeta = DriveApp.getFolderById(FOLDER_ID);

  const hoy = new Date();
  const fechaTxt = Utilities.formatDate(hoy, Session.getScriptTimeZone() || 'America/Bogota', 'yyyy-MM-dd_HH-mm');
  const nombreCopia = `BKP_Conductores_Respaldo_${fechaTxt}`;

  const copia = archivoOriginal.makeCopy(nombreCopia, carpeta);

  // Log opcional para revisar en "Ejecuciones" del editor de Apps Script
  Logger.log('Respaldo creado: ' + copia.getUrl());

  return copia.getUrl();
}

/**
 * Igual que respaldarEnDrive(), pero además borra respaldos con más de
 * X días para no acumular archivos indefinidamente en la carpeta.
 * Úsala en el trigger diario EN VEZ DE respaldarEnDrive() si prefieres
 * limpieza automática (por defecto conserva los últimos 60 días).
 */
function respaldarEnDriveConLimpieza() {
  respaldarEnDrive();

  const DIAS_A_CONSERVAR = 60;
  const limite = new Date();
  limite.setDate(limite.getDate() - DIAS_A_CONSERVAR);

  const carpeta = DriveApp.getFolderById(FOLDER_ID);
  const archivos = carpeta.getFilesByName; // no-op, solo referencia
  const iter = carpeta.getFiles();
  while (iter.hasNext()) {
    const f = iter.next();
    if (f.getName().startsWith('BKP_Conductores_Respaldo_') && f.getDateCreated() < limite) {
      f.setTrashed(true);
    }
  }
}
