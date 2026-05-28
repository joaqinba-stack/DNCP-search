async function main() {
  const started = Date.now();
  const payload = {
    model: 'gemma4:e4b',
    stream: false,
    format: 'json',
    prompt: 'Responde solo JSON valido con este esquema exacto: {"is_relevant": false, "reason": "test", "matched_profile": "sin encaje claro"}.',
  };

  const response = await fetch('http://ollama:11434/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const body = await response.text();
  console.log(JSON.stringify({
    status: response.status,
    ms: Date.now() - started,
    body: body.slice(0, 1000),
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exit(1);
});
