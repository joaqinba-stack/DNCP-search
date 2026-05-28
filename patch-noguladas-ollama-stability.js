const fs = require('fs');
const path = require('path');

const workflowPath = path.join(__dirname, 'licitaciones-detector-noguladas.json');
const exported = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
const workflow = Array.isArray(exported) ? exported[0] : exported;

const node = workflow.nodes.find((candidate) => candidate.name === 'Clasificar con Ollama');
if (!node) {
  throw new Error('No se encontro el nodo Clasificar con Ollama');
}

node.parameters.options = node.parameters.options || {};
node.parameters.options.batching = node.parameters.options.batching || {};
node.parameters.options.batching.batch = node.parameters.options.batching.batch || {};
node.parameters.options.batching.batch.batchSize = 1;
node.parameters.options.batching.batch.batchInterval = 1500;
node.parameters.options.timeout = 600000;
node.retryOnFail = true;
node.maxTries = 5;
node.waitBetweenTries = 10000;

fs.writeFileSync(workflowPath, `${JSON.stringify([workflow], null, 2)}\n`, 'utf8');
console.log('Updated Clasificar con Ollama for sequential calls and retries');
