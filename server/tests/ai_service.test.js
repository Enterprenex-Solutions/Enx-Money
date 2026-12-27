const https = require('https');
const { EventEmitter } = require('events');

const originalEnv = { ...process.env };

// Prevent service initialization from loading real API credentials.
process.env.GROQ_API_KEY = 'qa_dummy_groq_key';

const {
  AiService,
  AiServiceError,
} = require('../src/services/ai.service');

function mockResponse(statusCode, body) {
  return jest.spyOn(https, 'request').mockImplementation(
    (options, callback) => {
      const req = new EventEmitter();

      req.write = jest.fn();
      req.destroy = jest.fn();

      req.end = jest.fn(() => {
        const res = new EventEmitter();
        res.statusCode = statusCode;

        callback(res);
        res.emit('data', JSON.stringify(body));
        res.emit('end');
      });

      return req;
    }
  );
}

describe('AI service offline regression tests', () => {
  const userId = 'qa_ai_regression';

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      GROQ_API_KEY: 'qa_dummy_groq_key',
      GROQ_MODEL: 'qa-model',
      META_AI_API_URL:
        'https://qa.invalid/openai/v1/chat/completions',
    };

    delete process.env.META_AI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    AiService.clearHistory(userId);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    AiService.clearHistory(userId);
    process.env = { ...originalEnv };
  });

  test('Groq response is parsed successfully', async () => {
    const request = mockResponse(200, {
      choices: [{
        message: {
          content: 'Hello, how can I help you?',
        },
      }],
    });

    const result = await AiService.chat({
      userId,
      message: 'Hello',
      provider: 'meta',
    });

    expect(result.reply).toBe(
      'Hello, how can I help you?'
    );
    expect(result.source).toBe('META_AI_GROQ');
    expect(request).toHaveBeenCalledTimes(1);
  });

  test('Gemini response is parsed successfully', async () => {
    process.env.GEMINI_API_KEY = 'qa_dummy_gemini_key';

    mockResponse(200, {
      candidates: [{
        content: {
          parts: [{ text: 'Hello from Gemini' }],
        },
      }],
    });

    const result = await AiService.chat({
      userId,
      message: 'Hello',
      provider: 'gemini',
    });

    expect(result.reply).toBe('Hello from Gemini');
    expect(result.source).toBe('GOOGLE_GEMINI');
  });

  test('Second question includes conversation history', async () => {
    mockResponse(200, {
      choices: [{
        message: { content: 'Test follow-up response' },
      }],
    });

    const result = await AiService.chat({
      userId,
      message: 'Second question',
      provider: 'meta',
      history: [{ role: 'user', content: 'Hello' }],
    });

    expect(result.reply).toBe('Test follow-up response');
    expect(https.request.mock.results[0].value.write)
      .toHaveBeenCalledWith(
        expect.stringContaining('Hello')
      );
  });

  test('History can be stored and cleared', () => {
    AiService._saveHistory(userId, 'Hello', 'Hi');

    expect(AiService.getHistory(userId)).not.toHaveLength(0);

    AiService.clearHistory(userId);

    expect(AiService.getHistory(userId)).toEqual([]);
  });

  test('Empty prompt is rejected', async () => {
    await expect(AiService.chat({
      userId,
      message: '   ',
      provider: 'meta',
    })).rejects.toBeInstanceOf(AiServiceError);
  });

  test('Missing API key is rejected', async () => {
    delete process.env.GROQ_API_KEY;

    await expect(AiService.chat({
      userId,
      message: 'Hello',
      provider: 'meta',
    })).rejects.toMatchObject({
      code: 'MISSING_API_KEY',
      statusCode: 500,
    });
  });

  test.each([
    [401, 'UNAUTHORIZED', 502],
    [403, 'UNAUTHORIZED', 502],
    [404, 'WRONG_MODEL', 502],
    [429, 'RATE_LIMIT_EXCEEDED', 429],
    [503, 'UPSTREAM_UNAVAILABLE', 503],
  ])('HTTP %i maps to %s', async (
    status, code, statusCode
  ) => {
    mockResponse(status, { error: 'QA upstream error' });

    await expect(AiService._callGroqMetaAi({
      message: 'Hello',
    })).rejects.toMatchObject({
      code,
      statusCode,
    });
  });

  test('Empty upstream response is rejected', async () => {
    mockResponse(200, { choices: [] });

    await expect(AiService._callGroqMetaAi({
      message: 'Hello',
    })).rejects.toMatchObject({
      code: 'INVALID_AI_RESPONSE',
      statusCode: 502,
    });
  });
});
