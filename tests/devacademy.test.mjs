import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const codigo = await readFile(new URL('../public/js/lecciones.js', import.meta.url), 'utf8');
const modulo = await import(`data:text/javascript;base64,${Buffer.from(codigo).toString('base64')}`);
const lecciones = modulo.lecciones;

test('el catálogo tiene doce lecciones con identificadores únicos', () => {
  assert.equal(lecciones.length, 12);
  assert.equal(new Set(lecciones.map((leccion) => leccion.id)).size, lecciones.length);
});

test('cada lección contiene explicación, ejemplo y pistas', () => {
  for (const leccion of lecciones) {
    assert.ok(leccion.titulo && leccion.categoria && leccion.ejemplo && leccion.pista);
    assert.ok(leccion.explicacion.length >= 2);
    assert.ok(leccion.puntosClave.length >= 3);
    assert.ok(Number.isInteger(leccion.xp) && leccion.xp > 0);
  }
});

test('cada reto y repaso tiene opciones y respuestas válidas', () => {
  for (const leccion of lecciones) {
    assert.equal(leccion.opciones.length, 3);
    assert.equal(leccion.opcionesRepaso.length, 3);
    assert.ok(Number.isInteger(leccion.correcta) && leccion.correcta >= 0 && leccion.correcta < leccion.opciones.length);
    assert.ok(Number.isInteger(leccion.correctaRepaso) && leccion.correctaRepaso >= 0 && leccion.correctaRepaso < leccion.opcionesRepaso.length);
    assert.ok(leccion.pregunta && leccion.justificacion && leccion.preguntaRepaso && leccion.justificacionRepaso);
  }
});

test('la vista previa permite scripts sin compartir el origen de la aplicación', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const iframe = html.match(/<iframe\b[^>]*\bid="livePreview"[^>]*>/i);
  assert.ok(iframe);
  const sandbox = iframe[0].match(/\bsandbox="([^"]*)"/i);
  assert.ok(sandbox);
  assert.ok(sandbox[1].split(/\s+/).includes('allow-scripts'));
  assert.ok(!sandbox[1].split(/\s+/).includes('allow-same-origin'));
});
