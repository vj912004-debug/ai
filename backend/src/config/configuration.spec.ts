import { loadConfig } from './configuration';

describe('configuration', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('loads defaults', () => {
    delete process.env.AUTH_MODE;
    process.env.NODE_ENV = 'development';
    const c = loadConfig();
    expect(c.auth.mode).toBe('dev');
    expect(c.ollama.chatModel).toBeTruthy();
  });

  it('refuses dev auth in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.AUTH_MODE = 'dev';
    expect(() => loadConfig()).toThrow(/not allowed/);
  });

  it('requires a JWT key for supabase mode', () => {
    process.env.AUTH_MODE = 'supabase';
    delete process.env.SUPABASE_JWT_SECRET;
    delete process.env.SUPABASE_JWKS_URL;
    expect(() => loadConfig()).toThrow(/SUPABASE_JWT_SECRET/);
  });
});
