import crypto from 'node:crypto';
import {
  Ball,
  ChatMessage,
  EmailAlertSubscription,
  Match,
  Prediction,
  PushSubscription,
  User,
} from '../models/index.js';

function matchesFilter(doc, filter = {}) {
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined) continue;
    const actual = key === '_id' ? doc._id : doc[key];

    if (value === null) {
      if (actual !== null && actual !== undefined) return false;
      continue;
    }

    if (typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      if ('$gt' in value && !(actual > value.$gt)) return false;
      if ('$gte' in value && !(actual >= value.$gte)) return false;
      if ('$lt' in value && !(actual < value.$lt)) return false;
      if ('$lte' in value && !(actual <= value.$lte)) return false;
      if ('$ne' in value && String(actual) === String(value.$ne)) return false;
      continue;
    }

    if (actual === undefined || String(actual) !== String(value)) {
      return false;
    }
  }
  return true;
}

function makeQuery(resolveFn, { stripPassword = false } = {}) {
  let sortSpec = null;
  let limitCount = null;
  let includePassword = false;

  const finalize = () => {
    let val = resolveFn();
    if (val === null || val === undefined) return null;

    if (Array.isArray(val)) {
      let arr = [...val];
      if (sortSpec) {
        const entries = Object.entries(sortSpec);
        arr.sort((a, b) => {
          for (const [field, dir] of entries) {
            const av = a[field] ?? 0;
            const bv = b[field] ?? 0;
            if (av < bv) return dir < 0 ? 1 : -1;
            if (av > bv) return dir < 0 ? -1 : 1;
          }
          return 0;
        });
      }
      if (limitCount !== null) {
        arr = arr.slice(0, limitCount);
      }
      return arr;
    }

    if (stripPassword && !includePassword) {
      const clone = { ...val };
      delete clone.passwordHash;
      return clone;
    }

    return val;
  };

  return {
    select(fields) {
      if (typeof fields === 'string' && fields.includes('+passwordHash')) {
        includePassword = true;
      }
      return this;
    },
    sort(spec) {
      sortSpec = spec;
      return this;
    },
    limit(n) {
      limitCount = n;
      return this;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve(finalize()).then(onFulfilled, onRejected);
    },
    catch(onRejected) {
      return Promise.resolve(finalize()).catch(onRejected);
    },
  };
}

function makeDoc(raw, { stripFields = [], onSave } = {}) {
  const _id = raw._id ? String(raw._id) : crypto.randomBytes(12).toString('hex');
  const now = new Date();
  const doc = {
    ...structuredClone(raw),
    _id,
    id: _id,
    createdAt: raw.createdAt ?? now,
    updatedAt: raw.updatedAt ?? now,
    toJSON() {
      const copy = { ...doc };
      delete copy._id;
      delete copy.toJSON;
      delete copy.toObject;
      delete copy.save;
      for (const f of stripFields) delete copy[f];
      return { ...structuredClone(copy), id: _id };
    },
    toObject() {
      return this.toJSON();
    },
  };

  if (onSave) {
    doc.save = async function save() {
      doc.updatedAt = new Date();
      return onSave(doc, this);
    };
  }

  return doc;
}

/**
 * Installs a lightweight DEV-ONLY in-memory backing store on Mongoose models.
 * Only used when local development has no running MongoDB instance.
 * Never enabled in production or automated tests.
 */
export function installDevInMemoryStore() {
  const users = [];
  const matches = [];
  const balls = [];
  const predictions = [];
  const chats = [];
  const pushSubs = [];
  const emailAlertSubs = [];

  const dupError = (msg) => {
    const err = new Error(msg);
    err.code = 11000;
    return err;
  };

  // User
  User.findOne = (filter) =>
    makeQuery(
      () =>
        users.find((u) => {
          const normalized = filter?.email ? { ...filter, email: filter.email.toLowerCase() } : filter;
          return matchesFilter(u, normalized);
        }) ?? null,
      { stripPassword: true }
    );

  User.findById = (id) =>
    makeQuery(() => users.find((u) => String(u._id) === String(id)) ?? null, {
      stripPassword: true,
    });

  User.create = async (data) => {
    const email = String(data.email || '').trim().toLowerCase();
    if (users.some((u) => u.email === email)) {
      throw dupError('E11000 duplicate key error on email');
    }
    const doc = makeDoc(
      { ...data, email, name: String(data.name || '').trim(), role: data.role ?? 'fan' },
      {
        stripFields: ['passwordHash'],
        onSave(target, ctx) {
          target.role = ctx.role;
          target.name = ctx.name;
          if (ctx.passwordHash) target.passwordHash = ctx.passwordHash;
          return target;
        },
      }
    );
    users.push(doc);
    return doc;
  };

  // Match
  Match.find = (filter = {}) => makeQuery(() => matches.filter((m) => matchesFilter(m, filter)));
  Match.findOne = (filter = {}) => makeQuery(() => matches.find((m) => matchesFilter(m, filter)) ?? null);
  Match.findOneAndUpdate = async (filter, update = {}, options = {}) => {
    let doc = matches.find((m) => matchesFilter(m, filter));
    if (!doc && options.upsert) {
      doc = makeDoc({
        lastSeq: 0,
        currentCycle: 1,
        currentInnings: 1,
        status: 'live',
        target: null,
        winner: null,
        inningsSummaries: [],
        ...(update.$setOnInsert || {}),
      });
      matches.push(doc);
    }
    if (!doc) return null;

    if (update.$inc) {
      for (const [k, v] of Object.entries(update.$inc)) {
        doc[k] = Number(doc[k] || 0) + Number(v);
      }
    }
    if (update.$set) {
      Object.assign(doc, structuredClone(update.$set));
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        const current = [...(doc[k] ?? [])];
        if (v && typeof v === 'object' && Array.isArray(v.$each)) {
          current.push(...v.$each.map((item) => structuredClone(item)));
          doc[k] = typeof v.$slice === 'number' && v.$slice < 0
            ? current.slice(v.$slice)
            : typeof v.$slice === 'number'
              ? current.slice(0, v.$slice)
              : current;
        } else {
          current.push(structuredClone(v));
          doc[k] = current;
        }
      }
    }
    doc.updatedAt = new Date();
    return doc;
  };

  // Ball
  Ball.find = (filter = {}) => makeQuery(() => balls.filter((b) => matchesFilter(b, filter)));
  Ball.findOne = (filter = {}) => makeQuery(() => balls.find((b) => matchesFilter(b, filter)) ?? null);
  Ball.create = async (data) => {
    if (balls.some((b) => b.matchId === data.matchId && Number(b.seq) === Number(data.seq))) {
      throw dupError('E11000 duplicate key error on (matchId, seq)');
    }
    const doc = makeDoc(data);
    balls.push(doc);
    return doc;
  };
  Ball.findOneAndUpdate = async (filter, update = {}) => {
    const doc = balls.find((b) => matchesFilter(b, filter));
    if (!doc) return null;
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    doc.updatedAt = new Date();
    return doc;
  };
  Ball.deleteMany = async (filter = {}) => {
    let deletedCount = 0;
    for (let i = balls.length - 1; i >= 0; i -= 1) {
      if (matchesFilter(balls[i], filter)) {
        balls.splice(i, 1);
        deletedCount += 1;
      }
    }
    return { deletedCount };
  };

  // Prediction
  Prediction.find = (filter = {}) =>
    makeQuery(() => predictions.filter((p) => matchesFilter(p, filter)));
  Prediction.findOne = (filter = {}) =>
    makeQuery(() => predictions.find((p) => matchesFilter(p, filter)) ?? null);
  Prediction.create = async (data) => {
    const dup = predictions.some(
      (p) =>
        p.matchId === data.matchId &&
        Number(p.cycle) === Number(data.cycle) &&
        String(p.userId) === String(data.userId) &&
        Number(p.innings) === Number(data.innings) &&
        Number(p.over) === Number(data.over)
    );
    if (dup) {
      throw dupError('E11000 duplicate key error on prediction');
    }
    const doc = makeDoc({ ...data, userId: String(data.userId) });
    predictions.push(doc);
    return doc;
  };
  Prediction.findOneAndUpdate = async (filter, update = {}) => {
    const doc = predictions.find((p) => matchesFilter(p, filter));
    if (!doc) return null;
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    doc.updatedAt = new Date();
    return doc;
  };
  Prediction.deleteMany = async (filter = {}) => {
    let deletedCount = 0;
    for (let i = predictions.length - 1; i >= 0; i -= 1) {
      if (matchesFilter(predictions[i], filter)) {
        predictions.splice(i, 1);
        deletedCount += 1;
      }
    }
    return { deletedCount };
  };
  Prediction.aggregate = async (pipeline = []) => {
    const matchStage = pipeline[0]?.$match ?? {};
    const filtered = predictions.filter((p) => matchesFilter(p, matchStage));
    const grouped = new Map();

    for (const p of filtered) {
      const uid = String(p.userId);
      if (!grouped.has(uid)) {
        const user = users.find((u) => String(u._id) === uid);
        grouped.set(uid, {
          userId: uid,
          name: user?.name ?? 'Fan',
          points: 0,
          scoredPredictions: 0,
          exactHits: 0,
        });
      }
      const entry = grouped.get(uid);
      entry.points += Number(p.points || 0);
      entry.scoredPredictions += 1;
      if (Number(p.points) === 10) entry.exactHits += 1;
    }

    return [...grouped.values()].sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
      return a.name.localeCompare(b.name);
    });
  };

  // ChatMessage
  ChatMessage.find = (filter = {}) =>
    makeQuery(() => chats.filter((c) => matchesFilter(c, filter)));
  ChatMessage.create = async (data) => {
    const doc = makeDoc({ ...data, userId: String(data.userId) });
    chats.push(doc);
    return doc;
  };

  // EmailAlertSubscription
  EmailAlertSubscription.find = (filter = {}) =>
    makeQuery(() => emailAlertSubs.filter((s) => matchesFilter(s, filter)));
  EmailAlertSubscription.findOne = (filter = {}) =>
    makeQuery(() => emailAlertSubs.find((s) => matchesFilter(s, filter)) ?? null);
  EmailAlertSubscription.findOneAndUpdate = async (filter, update = {}, options = {}) => {
    let doc = emailAlertSubs.find((s) => matchesFilter(s, filter));
    if (!doc && options.upsert) {
      doc = makeDoc({
        enabled: true,
        lastSentSeq: 0,
        ...(update.$set || {}),
        userId: String(update.$set?.userId ?? filter.userId ?? ''),
      });
      emailAlertSubs.push(doc);
      return doc;
    }
    if (!doc) return null;
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    doc.updatedAt = new Date();
    return doc;
  };

  // PushSubscription
  PushSubscription.find = (filter = {}) =>
    makeQuery(() => pushSubs.filter((s) => matchesFilter(s, filter)));
  PushSubscription.findOneAndUpdate = async (filter, update = {}, options = {}) => {
    let doc = pushSubs.find((s) => matchesFilter(s, filter));
    if (!doc && options.upsert) {
      doc = makeDoc({ ...(update.$set || {}) });
      pushSubs.push(doc);
      return doc;
    }
    if (!doc) return null;
    if (update.$set) Object.assign(doc, structuredClone(update.$set));
    return doc;
  };
  PushSubscription.deleteOne = async (filter = {}) => {
    const idx = pushSubs.findIndex((s) => matchesFilter(s, filter));
    if (idx >= 0) {
      pushSubs.splice(idx, 1);
      return { deletedCount: 1 };
    }
    return { deletedCount: 0 };
  };
}
