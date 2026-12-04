const assert = require('node:assert/strict');
const { test } = require('node:test');

require('ts-node/register/transpile-only');

test('returns transcript text from the current file transcription API JSON response', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    const outgoing = new Request(url, { ...options, duplex: 'half' });
    request = { url: outgoing.url, body: await outgoing.formData() };
    return new Response(
      JSON.stringify({ text: 'A transcript from recorded audio.' }),
      {
        headers: { 'content-type': 'application/json' },
      }
    );
  };
  try {
    const { transcribeAudioFromFile } = require('../src/openai.ts');
    const result = await transcribeAudioFromFile(__filename, {
      apiKey: 'test-key',
      model: 'unused-for-transcription',
      maxOutputTokens: 100,
    });
    assert.equal(result, 'A transcript from recorded audio.');
    assert.equal(request.url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(request.body.get('model'), 'gpt-transcribe');
    assert.equal(request.body.get('response_format'), 'json');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
