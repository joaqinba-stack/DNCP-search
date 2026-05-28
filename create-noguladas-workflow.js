const fs = require('fs');
const path = require('path');

const SOURCE_FILE = path.join(__dirname, 'licitaciones-detector.json');
const OUTPUT_FILE = path.join(__dirname, 'licitaciones-detector-noguladas.json');

const WORKFLOW_NAME = 'licitaciones-detector-noguladas';
const CSV_URL = 'https://www.contrataciones.gov.py/buscador/licitaciones-no-reguladas.csv?nro_nombre_licitacion=&etapas_licitacion%5B0%5D=CONV&fecha_desde=&fecha_hasta=&tipo_fecha=&proveedor%5Bproveedor%5D=&proveedor%5Bproveedor_label%5D=&order=&page=';
const SEEN_TABLE = 'licitaciones_noguladas_seen';
const PENDING_TABLE = 'licitaciones_noguladas_pending';

const SEEN_COLUMNS = [
  'row_key',
  'nro_licitacion',
  'nombre_licitacion',
  'convocante',
  'fecha_entrega_oferta',
  'url',
  'institucion',
  'tipo_procedimiento',
  'categoria',
  'first_seen_at',
  'relevance_status',
];

const PENDING_COLUMNS = [
  'row_key',
  'nro_licitacion',
  'nombre_licitacion',
  'convocante',
  'fecha_entrega_oferta',
  'url',
  'institucion',
  'tipo_procedimiento',
  'categoria',
  'first_seen_at',
  'reason',
  'matched_profile',
  'sent_at',
];

const PARSE_CSV_CODE = String.raw`const payload = $input.first()?.json ?? {};
const rawCsv = typeof payload === 'string'
  ? payload
  : typeof payload.data === 'string'
    ? payload.data
    : typeof payload.body === 'string'
      ? payload.body
      : '';

if (!rawCsv) {
  throw new Error('No se pudo leer el contenido del CSV descargado.');
}

function normalizeKey(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseDelimited(text, delimiter = ';') {
  const rows = [];
  let row = [];
  let value = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const current = text[index];
    const next = text[index + 1];

    if (current === '"') {
      if (inQuotes && next === '"') {
        value += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && current === delimiter) {
      row.push(value);
      value = '';
      continue;
    }

    const codePoint = current.charCodeAt(0);

    if (!inQuotes && (codePoint === 10 || codePoint === 13)) {
      if (codePoint === 13 && next?.charCodeAt(0) === 10) {
        index += 1;
      }
      row.push(value);
      const hasAnyValue = row.some((cell) => cell !== '');
      if (hasAnyValue) {
        rows.push(row);
      }
      row = [];
      value = '';
      continue;
    }

    value += current;
  }

  if (value !== '' || row.length > 0) {
    row.push(value);
    const hasAnyValue = row.some((cell) => cell !== '');
    if (hasAnyValue) {
      rows.push(row);
    }
  }

  return rows;
}

const rows = parseDelimited(rawCsv, ';');
if (rows.length < 2) {
  return [];
}

const rawHeaders = rows[0].map((header) => header.trim());
const normalizedHeaders = rawHeaders.map(normalizeKey);
const headerIndex = {};
normalizedHeaders.forEach((key, index) => {
  if (key) {
    headerIndex[key] = index;
  }
});

const requiredColumns = ['nro_licitacion', 'nombre_licitacion', 'convocante', 'fecha_entrega_oferta'];
for (const column of requiredColumns) {
  if (!Object.prototype.hasOwnProperty.call(headerIndex, column)) {
    throw new Error('Falta la columna requerida en el CSV: ' + column);
  }
}

function pick(cells, column) {
  if (!Object.prototype.hasOwnProperty.call(headerIndex, column)) {
    return '';
  }
  return (cells[headerIndex[column]] ?? '').trim();
}

function buildRowKey(values) {
  if (values.url) {
    return values.url;
  }

  return [
    values.nro_licitacion,
    values.convocante,
    values.nombre_licitacion,
  ]
    .map(normalizeKey)
    .filter(Boolean)
    .join('__');
}

const firstSeenAt = new Date().toISOString();
return rows
  .slice(1)
  .map((cells) => {
    const item = {
      nro_licitacion: pick(cells, 'nro_licitacion'),
      nombre_licitacion: pick(cells, 'nombre_licitacion'),
      convocante: pick(cells, 'convocante'),
      fecha_entrega_oferta: pick(cells, 'fecha_entrega_oferta'),
      url: pick(cells, 'url'),
      institucion: pick(cells, 'institucion'),
      tipo_procedimiento: pick(cells, 'tipo_procedimiento'),
      categoria: pick(cells, 'categoria'),
      first_seen_at: firstSeenAt,
    };

    item.row_key = buildRowKey(item);

    if (!item.nro_licitacion || !item.nombre_licitacion || !item.row_key) {
      return null;
    }

    return { json: item };
  })
  .filter(Boolean);`;

const PARSE_DECISION_CODE = String.raw`const original = $('Solo nuevos').item.json;
const payload = $json ?? {};
const rawDecision = typeof payload.response === 'string'
  ? payload.response
  : typeof payload.body?.response === 'string'
    ? payload.body.response
    : typeof payload.data?.response === 'string'
      ? payload.data.response
      : '';

if (!rawDecision) {
  throw new Error('Ollama no devolvio el campo response.');
}

let parsed;
try {
  parsed = JSON.parse(rawDecision);
} catch (error) {
  throw new Error('La respuesta de Ollama no es JSON valido: ' + rawDecision);
}

if (typeof parsed.is_relevant !== 'boolean') {
  throw new Error('La respuesta de Ollama debe incluir is_relevant como boolean.');
}

return {
  json: {
    row_key: original.row_key,
    nro_licitacion: original.nro_licitacion,
    nombre_licitacion: original.nombre_licitacion,
    convocante: original.convocante,
    fecha_entrega_oferta: original.fecha_entrega_oferta,
    url: original.url,
    institucion: original.institucion,
    tipo_procedimiento: original.tipo_procedimiento,
    categoria: original.categoria,
    first_seen_at: original.first_seen_at,
    is_relevant: parsed.is_relevant,
    relevance_status: parsed.is_relevant ? 'relevant' : 'not_relevant',
    reason: typeof parsed.reason === 'string' ? parsed.reason.trim() : '',
    matched_profile: typeof parsed.matched_profile === 'string' ? parsed.matched_profile.trim() : 'sin encaje claro',
  },
};`;

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function findNode(workflow, name) {
  const node = workflow.nodes.find((candidate) => candidate.name === name);
  if (!node) {
    throw new Error(`No se encontro el nodo: ${name}`);
  }
  return node;
}

function setAssignmentValue(node, assignmentName, value) {
  const assignments = node.parameters?.assignments?.assignments || [];
  const assignment = assignments.find((item) => item.name === assignmentName);
  if (!assignment) {
    throw new Error(`No se encontro la asignacion: ${assignmentName}`);
  }
  assignment.value = value;
}

function setCreateTableNode(node, tableName, columns) {
  node.parameters.tableName = tableName;
  node.parameters.columns = {
    column: columns.map((name) => ({ name })),
  };
}

function setDataTableName(node, tableName) {
  if (!node.parameters.dataTableId) {
    node.parameters.dataTableId = {};
  }

  node.parameters.dataTableId.__rl = true;
  node.parameters.dataTableId.mode = 'name';
  node.parameters.dataTableId.value = tableName;
}

function setRowKeyFilter(node) {
  node.parameters.matchType = 'allConditions';
  node.parameters.filters = {
    conditions: [
      {
        keyName: 'row_key',
        keyValue: '={{ $json.row_key }}',
      },
    ],
  };
}

function makeSchema(columns) {
  return columns.map((column) => ({
    id: column,
    displayName: column,
    required: false,
    defaultMatch: false,
    display: true,
    type: 'string',
    readOnly: false,
    removed: false,
  }));
}

function setUpsertColumns(node, columns) {
  const value = {};
  for (const column of columns) {
    value[column] = column === 'sent_at' ? '' : `={{ $json.${column} }}`;
  }

  node.parameters.columns = {
    ...(node.parameters.columns || {}),
    mappingMode: 'defineBelow',
    value,
  };

  if (node.name === 'Guardar pendiente') {
    node.parameters.columns.matchingColumns = [];
    node.parameters.columns.schema = makeSchema(columns);
    node.parameters.columns.attemptToConvertTypes = false;
    node.parameters.columns.convertFieldsToString = false;
  }
}

function setStableOllamaRequest(node) {
  node.parameters.options = node.parameters.options || {};
  node.parameters.options.batching = node.parameters.options.batching || {};
  node.parameters.options.batching.batch = node.parameters.options.batching.batch || {};
  node.parameters.options.batching.batch.batchSize = 1;
  node.parameters.options.batching.batch.batchInterval = 1500;
  node.parameters.options.timeout = 600000;
  node.retryOnFail = true;
  node.maxTries = 5;
  node.waitBetweenTries = 10000;
}

function main() {
  const exported = JSON.parse(fs.readFileSync(SOURCE_FILE, 'utf8'));
  const sourceWorkflow = Array.isArray(exported) ? exported[0] : exported;
  const workflow = deepClone(sourceWorkflow);

  workflow.id = `nr${Date.now().toString(36)}`;
  workflow.name = WORKFLOW_NAME;
  workflow.description = 'Detecta licitaciones no reguladas relevantes y las guarda en tablas separadas.';
  workflow.active = false;
  workflow.isArchived = false;
  workflow.triggerCount = 0;
  workflow.versionCounter = 1;
  workflow.staticData = {};
  workflow.pinData = {};

  for (const key of ['createdAt', 'updatedAt', 'versionId', 'activeVersionId', 'shared', 'versionMetadata']) {
    delete workflow[key];
  }

  setAssignmentValue(findNode(workflow, 'Detector Config'), 'csv_url', CSV_URL);
  setCreateTableNode(findNode(workflow, 'Ensure Seen Table'), SEEN_TABLE, SEEN_COLUMNS);
  setCreateTableNode(findNode(workflow, 'Ensure Pending Table'), PENDING_TABLE, PENDING_COLUMNS);

  findNode(workflow, 'Parsear CSV').parameters.jsCode = PARSE_CSV_CODE;
  findNode(workflow, 'Parsear decision').parameters.jsCode = PARSE_DECISION_CODE;
  setStableOllamaRequest(findNode(workflow, 'Clasificar con Ollama'));

  const soloNuevos = findNode(workflow, 'Solo nuevos');
  setDataTableName(soloNuevos, SEEN_TABLE);
  setRowKeyFilter(soloNuevos);

  const registrarVisto = findNode(workflow, 'Registrar visto');
  setDataTableName(registrarVisto, SEEN_TABLE);
  setRowKeyFilter(registrarVisto);
  setUpsertColumns(registrarVisto, SEEN_COLUMNS);

  const guardarPendiente = findNode(workflow, 'Guardar pendiente');
  setDataTableName(guardarPendiente, PENDING_TABLE);
  setRowKeyFilter(guardarPendiente);
  setUpsertColumns(guardarPendiente, PENDING_COLUMNS);

  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify([workflow], null, 2)}\n`, 'utf8');
  console.log(`Created ${OUTPUT_FILE}`);
}

main();
