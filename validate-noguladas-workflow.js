const fs = require('fs');
const path = require('path');
const assert = require('assert');

const workflowPath = path.join(__dirname, 'licitaciones-detector-noguladas.json');
const samplePath = path.join(__dirname, 'licitaciones-no-reguladas-sample.csv');

const NEW_WORKFLOW_NAME = 'licitaciones-detector-noguladas';
const NEW_CSV_URL = 'https://www.contrataciones.gov.py/buscador/licitaciones-no-reguladas.csv?nro_nombre_licitacion=&etapas_licitacion%5B0%5D=CONV&fecha_desde=&fecha_hasta=&tipo_fecha=&proveedor%5Bproveedor%5D=&proveedor%5Bproveedor_label%5D=&order=&page=';
const SEEN_TABLE = 'licitaciones_noguladas_seen';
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

function getAssignmentValue(node, assignmentName) {
  const assignments = node.parameters?.assignments?.assignments || [];
  const assignment = assignments.find((item) => item.name === assignmentName);
  assert(assignment, `Missing assignment: ${assignmentName}`);
  return assignment.value;
}

function runCodeNode(node, inputJson) {
  const jsCode = node.parameters?.jsCode;
  assert(jsCode, `Node ${node.name} has no jsCode`);
  const runner = new Function('$input', jsCode);
  return runner({
    first: () => ({ json: inputJson }),
  });
}

function assertNoOldTableReferences(serialized) {
  assert(!serialized.includes('"tableName": "licitaciones_seen"'), 'Old seen table is still used as a tableName');
  assert(!serialized.includes('"tableName": "licitaciones_pending"'), 'Old pending table is still used as a tableName');
  assert(!serialized.includes('"value": "licitaciones_seen"'), 'Old seen table is still used as a dataTableId value');
  assert(!serialized.includes('"value": "licitaciones_pending"'), 'Old pending table is still used as a dataTableId value');
}

function main() {
  const workflow = readWorkflow();
  const serialized = JSON.stringify(workflow, null, 2);

  assert.strictEqual(workflow.name, NEW_WORKFLOW_NAME);
  assert.strictEqual(workflow.active, false, 'Workflow should be imported inactive for a safe first run');
  assert.strictEqual(getAssignmentValue(findNode(workflow, 'Detector Config'), 'csv_url'), NEW_CSV_URL);

  assert(serialized.includes(SEEN_TABLE), `Missing table reference: ${SEEN_TABLE}`);
  assert(serialized.includes(PENDING_TABLE), `Missing table reference: ${PENDING_TABLE}`);
  assertNoOldTableReferences(serialized);

  const parseNode = findNode(workflow, 'Parsear CSV');
  const sampleCsv = fs.readFileSync(samplePath, 'utf8');
  const parsedRows = runCodeNode(parseNode, { data: sampleCsv });
  assert(Array.isArray(parsedRows), 'Parsear CSV must return an array');
  assert(parsedRows.length > 0, 'Parsear CSV returned no rows');

  const first = parsedRows[0].json;
  assert(first.row_key && first.row_key.includes('compras.tesai.org.py'), 'Missing row_key');
  assert.strictEqual(first.nro_licitacion, '17');
  assert(first.nombre_licitacion, 'Missing nombre_licitacion');
  assert(first.convocante, 'Missing convocante');
  assert.strictEqual(first.fecha_entrega_oferta, '2065-01-15');
  assert(first.url && first.url.includes('compras.tesai.org.py'), 'Missing source url');
  assert(first.institucion, 'Missing institucion');
  assert(first.tipo_procedimiento, 'Missing tipo_procedimiento');
  assert(first.categoria, 'Missing categoria');

  const decisionCode = findNode(workflow, 'Parsear decision').parameters?.jsCode || '';
  for (const field of ['url', 'institucion', 'tipo_procedimiento', 'categoria']) {
    assert(decisionCode.includes(field), `Parsear decision does not preserve ${field}`);
  }

  const ollamaNode = findNode(workflow, 'Clasificar con Ollama');
  assert.strictEqual(ollamaNode.parameters?.options?.batching?.batch?.batchSize, 1, 'Ollama calls must run one at a time');
  assert(ollamaNode.retryOnFail, 'Ollama node should retry transient connection failures');
  assert(ollamaNode.maxTries >= 5, 'Ollama node should retry at least 5 times');
  assert(ollamaNode.waitBetweenTries >= 10000, 'Ollama node should wait before retrying');

  console.log('OK: workflow no reguladas validated');
}

main();
