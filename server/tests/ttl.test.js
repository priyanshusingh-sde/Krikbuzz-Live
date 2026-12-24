import { describe, expect, it } from 'vitest';
import { BALL_TTL_SECONDS, Ball } from '../src/models/Ball.js';
import { CHAT_MESSAGE_TTL_SECONDS, ChatMessage } from '../src/models/ChatMessage.js';
import { PREDICTION_TTL_SECONDS, Prediction } from '../src/models/Prediction.js';

function getTtlIndex(model) {
  return model.schema
    .indexes()
    .find(([fields, opts]) => fields.createdAt === 1 && typeof opts?.expireAfterSeconds === 'number');
}

describe('MongoDB 24-hour TTL retention indexes', () => {
  it('expires chat messages after 24 hours', () => {
    expect(CHAT_MESSAGE_TTL_SECONDS).toBe(86_400);
    const ttl = getTtlIndex(ChatMessage);
    expect(ttl).toBeDefined();
    expect(ttl[1].expireAfterSeconds).toBe(86_400);
  });

  it('expires balls after 24 hours as a safety net', () => {
    expect(BALL_TTL_SECONDS).toBe(86_400);
    const ttl = getTtlIndex(Ball);
    expect(ttl).toBeDefined();
    expect(ttl[1].expireAfterSeconds).toBe(86_400);
  });

  it('expires predictions after 24 hours', () => {
    expect(PREDICTION_TTL_SECONDS).toBe(86_400);
    const ttl = getTtlIndex(Prediction);
    expect(ttl).toBeDefined();
    expect(ttl[1].expireAfterSeconds).toBe(86_400);
  });
});
