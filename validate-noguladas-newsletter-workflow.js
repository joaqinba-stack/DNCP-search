const fs = require('fs');
const path = require('path');
const assert = require('assert');

const workflowPath = process.env.WORKFLOW_FILE
  ? path.resolve(process.env.WORKFLOW_FILE)
  : path.join(__dirname, 'licitaciones-newsletter-noguladas.json');
const WORKFLOW_NAME = 'licitaciones-newsletter-noguladas';
const PENDING_TABLE = 'licitaciones_noguladas_pending';

function readWorkflow() {
  assert(fs.existsSync(workflowPath), `Missing workflow file: ${workflowPath}`);
  const parsed = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
  return Array.isArray(parsed) ? parsed[0] : parsed;
}

function findNode(workflow, name) {
  const node = workflow.nodes.find((candidate) => candidate.name === name);
  assert(node, `Missing node: ${name}`);
  return node;
}

function runCodeNode(node, inputItems) {
  const jsCode = node.parameters?.jsCode;
  assert(jsCode, `Node ${node.name} has no jsCode`);
  const runner = new Function('$input', jsCode);
  return runner({
    all: () => inputItems,
  });
}

function assertNoOldReferences(serialized) {
  assert(!serialized.includes('"value": "licitaciones_pending"'), 'Old pending table is still used as dataTableId');
  assert(!serialized.includes('"tableName": "licitaciones_pending"'), 'Old pending table is still used as tableName');
  assert(!serialized.includes('#2563eb'), 'Original blue link color is still present');
  assert(!serialized.includes('#0f172a'), 'Original dark blue header color is still present');
}

function main() {
  const workflow = readWorkflow();
  const serialized = JSON.stringify(workflow, null, 2);

  assert.strictEqual(workflow.name, WORKFLOW_NAME);
  assert.strictEqual(workflow.active, false, 'Workflow should be imported inactive for review before sending emails');
  assert(serialized.includes(PENDING_TABLE), `Missing table reference: ${PENDING_TABLE}`);
  assertNoOldReferences(serialized);

  const obtenerPendientes = findNode(workflow, 'Obtener pendientes1');
  assert.strictEqual(obtenerPendientes.parameters?.dataTableId?.value, PENDING_TABLE);

  const construir = findNode(workflow, 'Construir newsletter1');
  const result = runCodeNode(construir, [
    {
      json: {
        row_key: 'row-1',
        nombre_licitacion: 'Provision de equipos de comunicacion',
        convocante: 'Entidad A',
        fecha_entrega_oferta: '2026-06-10',
        url: 'https://example.com/licitacion-a',
        sent_at: '',
      },
    },
    {
      json: {
        row_key: 'row-2',
        nombre_licitacion: 'Servicio tecnico especializado para infraestructura TI',
        convocante: 'Entidad B',
        fecha_entrega_oferta: '2026-06-20',
        url: '',
        sent_at: null,
      },
    },
    {
      json: {
        row_key: 'row-2',
        nombre_licitacion: 'Servicio tecnico especializado para infraestructura TI',
        convocante: 'Entidad B',
        fecha_entrega_oferta: '2026-06-20',
        url: '',
        sent_at: null,
      },
    },
  ]);

  assert(Array.isArray(result), 'Construir newsletter must return an array');
  assert.strictEqual(result.length, 1);
  const output = result[0].json;

  assert(output.subject.includes('Licitaciones no reguladas relevantes'), 'Subject must identify no-reguladas newsletter');
  assert.strictEqual(output.rows.length, 2, 'Rows should be deduplicated by row_key');
  assert(output.text.includes('nombre_licitacion; convocante; fecha_entrega_oferta; url'), 'Text output should use approved fields only');
  assert(output.text.includes('no URL encontrada'), 'Text output should show URL fallback');
  assert(output.html.includes('no URL encontrada'), 'HTML output should show URL fallback');
  assert(output.html.includes('href="https://example.com/licitacion-a"'), 'HTML output should link URL values');

  for (const approvedField of ['nombre_licitacion', 'convocante', 'fecha_entrega_oferta', 'url']) {
    assert(output.html.includes(approvedField), `HTML missing approved field: ${approvedField}`);
  }

  for (const excludedField of ['nro_licitacion', 'institucion', 'tipo_procedimiento', 'categoria', 'reason', 'matched_profile']) {
    assert(!output.html.includes(excludedField), `HTML still contains excluded field: ${excludedField}`);
  }

  const nonBlackColorMatches = [...output.html.matchAll(/color:\s*(#[0-9a-fA-F]{3,6}|[a-zA-Z]+)/g)]
    .map((match) => match[1].toLowerCase())
    .filter((color) => color !== '#000000' && color !== 'black');
  assert.deepStrictEqual(nonBlackColorMatches, [], 'All text colors in email HTML must be black');

  const preparar = findNode(workflow, 'Preparar enviados1').parameters?.jsCode || '';
  assert(preparar.includes('row_key'), 'Preparar enviados must keep row_key');

  const marcar = findNode(workflow, 'Marcar enviados1');
  assert.strictEqual(marcar.parameters?.dataTableId?.value, PENDING_TABLE);
  assert.strictEqual(marcar.parameters?.filters?.conditions?.[0]?.keyName, 'row_key');
  assert(!JSON.stringify(marcar.parameters?.columns?.value || {}).includes('analisis_score'), 'Mark sent should not write analisis_score');

  console.log('OK: newsletter no reguladas validated');
}

main();
