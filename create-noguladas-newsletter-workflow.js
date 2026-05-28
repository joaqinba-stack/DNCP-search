const fs = require('fs');
const path = require('path');

const SOURCE_FILE = path.join(__dirname, 'licitaciones-newsletter.json');
const OUTPUT_FILE = path.join(__dirname, 'licitaciones-newsletter-noguladas.json');

const WORKFLOW_NAME = 'licitaciones-newsletter-noguladas';
const PENDING_TABLE = 'licitaciones_noguladas_pending';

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

const NEWSLETTER_CODE = String.raw`const rows = $input
  .all()
  .map((item) => item.json)
  .filter((row) => row.sent_at == null || row.sent_at === '');

if (rows.length === 0) {
  return [];
}

const uniqueRows = Array.from(
  rows.reduce((accumulator, row) => {
    const key = String(row.row_key || [row.nombre_licitacion, row.convocante, row.fecha_entrega_oferta, row.url].join('|')).trim();
    if (key && !accumulator.has(key)) {
      accumulator.set(key, row);
    }
    return accumulator;
  }, new Map()).values()
);

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const normalizeUrl = (value) => {
  const url = String(value ?? '').trim();
  return url || 'no URL encontrada';
};

const buildUrlCell = (value) => {
  const normalized = normalizeUrl(value);
  if (normalized === 'no URL encontrada') {
    return normalized;
  }
  return '<a href="' + escapeHtml(normalized) + '" target="_blank" rel="noopener noreferrer" style="color:#000000;text-decoration:underline;">' + escapeHtml(normalized) + '</a>';
};

const lineBreak = String.fromCharCode(10);
const header = 'nombre_licitacion; convocante; fecha_entrega_oferta; url';
const bodyLines = uniqueRows.map((row) => [
  row.nombre_licitacion,
  row.convocante,
  row.fecha_entrega_oferta,
  normalizeUrl(row.url),
].map((value) => String(value ?? '')).join('; '));

const htmlRows = uniqueRows.map((row) => [
  '              <tr>',
  '                <td style="padding:12px;border-bottom:1px solid #fde2e2;color:#000000;">' + escapeHtml(row.nombre_licitacion) + '</td>',
  '                <td style="padding:12px;border-bottom:1px solid #fde2e2;color:#000000;">' + escapeHtml(row.convocante) + '</td>',
  '                <td style="padding:12px;border-bottom:1px solid #fde2e2;color:#000000;">' + escapeHtml(row.fecha_entrega_oferta) + '</td>',
  '                <td style="padding:12px;border-bottom:1px solid #fde2e2;color:#000000;">' + buildUrlCell(row.url) + '</td>',
  '              </tr>',
].join(lineBreak)).join(lineBreak);

const dateStamp = new Date().toISOString().slice(0, 10);
const html = [
  '<!DOCTYPE html>',
  '<html lang="es">',
  '  <body style="margin:0;padding:24px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#000000;">',
  '    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:960px;margin:0 auto;background:#ffffff;border:1px solid #f4b4b4;border-radius:8px;overflow:hidden;color:#000000;">',
  '      <tr>',
  '        <td style="padding:24px 28px;background:#fee2e2;color:#000000;border-bottom:1px solid #f4b4b4;">',
  '          <p style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;font-weight:700;color:#000000;">Licitaciones no reguladas</p>',
  '          <h1 style="margin:0;font-size:22px;line-height:1.2;color:#000000;">Nuevas oportunidades relevantes</h1>',
  '          <p style="margin:8px 0 0;font-size:14px;color:#000000;">Fecha: ' + escapeHtml(dateStamp) + ' | Cantidad: ' + uniqueRows.length + '</p>',
  '        </td>',
  '      </tr>',
  '      <tr>',
  '        <td style="padding:24px 28px;color:#000000;">',
  '          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:14px;line-height:1.45;color:#000000;">',
  '            <thead>',
  '              <tr>',
  '                <th align="left" style="padding:12px;background:#fff1f1;border-bottom:2px solid #f4b4b4;color:#000000;">nombre_licitacion</th>',
  '                <th align="left" style="padding:12px;background:#fff1f1;border-bottom:2px solid #f4b4b4;color:#000000;">convocante</th>',
  '                <th align="left" style="padding:12px;background:#fff1f1;border-bottom:2px solid #f4b4b4;color:#000000;">fecha_entrega_oferta</th>',
  '                <th align="left" style="padding:12px;background:#fff1f1;border-bottom:2px solid #f4b4b4;color:#000000;">url</th>',
  '              </tr>',
  '            </thead>',
  '            <tbody>',
  htmlRows,
  '            </tbody>',
  '          </table>',
  '        </td>',
  '      </tr>',
  '    </table>',
  '  </body>',
  '</html>',
].join(lineBreak);

return [
  {
    json: {
      subject: 'Licitaciones no reguladas relevantes - ' + dateStamp + ' (' + uniqueRows.length + ')',
      text: [header, ...bodyLines].join(lineBreak),
      html,
      rows: uniqueRows,
    },
  },
];`;

const PREPARAR_ENVIADOS_CODE = String.raw`const source = $('Construir newsletter1').first().json.rows ?? [];
const sentAt = new Date().toISOString();

return source.map((row) => ({
  json: {
    row_key: row.row_key,
    sent_at: sentAt,
  },
}));`;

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

function setCreatePendingTable(node) {
  node.parameters.tableName = PENDING_TABLE;
  node.parameters.columns = {
    column: PENDING_COLUMNS.map((name) => ({ name })),
  };
}

function setPendingDataTable(node) {
  node.parameters.dataTableId = {
    __rl: true,
    mode: 'name',
    value: PENDING_TABLE,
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

function main() {
  const exported = JSON.parse(fs.readFileSync(SOURCE_FILE, 'utf8'));
  const sourceWorkflow = Array.isArray(exported) ? exported[0] : exported;
  const workflow = deepClone(sourceWorkflow);

  workflow.id = `nln${Date.now().toString(36)}`;
  workflow.name = WORKFLOW_NAME;
  workflow.description = 'Newsletter de licitaciones no reguladas relevantes con identidad visual roja suave.';
  workflow.active = false;
  workflow.isArchived = false;
  workflow.triggerCount = 0;
  workflow.versionCounter = 1;
  workflow.staticData = {};
  workflow.pinData = {};

  for (const key of ['createdAt', 'updatedAt', 'versionId', 'activeVersionId', 'shared', 'versionMetadata']) {
    delete workflow[key];
  }

  setCreatePendingTable(findNode(workflow, 'Ensure Pending Table1'));
  setPendingDataTable(findNode(workflow, 'Obtener pendientes1'));
  setPendingDataTable(findNode(workflow, 'Marcar enviados1'));

  findNode(workflow, 'Construir newsletter1').parameters.jsCode = NEWSLETTER_CODE;
  findNode(workflow, 'Preparar enviados1').parameters.jsCode = PREPARAR_ENVIADOS_CODE;

  const marcarEnviados = findNode(workflow, 'Marcar enviados1');
  marcarEnviados.parameters.matchType = 'allConditions';
  marcarEnviados.parameters.filters = {
    conditions: [
      {
        keyName: 'row_key',
        keyValue: '={{ $json.row_key }}',
      },
    ],
  };
  marcarEnviados.parameters.columns = {
    mappingMode: 'defineBelow',
    value: {
      sent_at: '={{ $json.sent_at }}',
    },
    matchingColumns: [],
    schema: makeSchema(['row_key', 'sent_at']),
    attemptToConvertTypes: false,
    convertFieldsToString: false,
  };

  fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify([workflow], null, 2)}\n`, 'utf8');
  console.log(`Created ${OUTPUT_FILE}`);
}

main();
