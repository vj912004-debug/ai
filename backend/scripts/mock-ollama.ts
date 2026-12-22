/** Starts the Ollama mock (tests/mocks/mock-ollama.ts) - for UI demos/tests without a model. */
import { startMockOllama } from '../../tests/mocks/mock-ollama';

const port = Number(process.env.MOCK_OLLAMA_PORT ?? 11435);
void startMockOllama(port, { chatModel: process.env.OLLAMA_CHAT_MODEL, embedModel: process.env.OLLAMA_EMBEDDING_MODEL }).then(() =>
  console.log(`Mock Ollama (NOT a real model) listening on http://127.0.0.1:${port}`),
);
