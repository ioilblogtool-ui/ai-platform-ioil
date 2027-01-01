// API 테스트용 메모리 Supabase 클라이언트.
// 라우트가 쓰는 쿼리 빌더 메서드만 흉내 낸다. 실제 PostgREST와 같게 맞춘 동작:
//   - single(): 결과가 정확히 1행이 아니면 data=null + error(PGRST116)
//   - maybeSingle(): 0행이면 data=null (오류 없음), 2행 이상이면 오류
//   - 임베드: `table(cols)`, `alias:table(cols)`, `table!inner(cols)`
//       부모에 `<단수형>_id` 컬럼이 있으면 다대일(객체), 없으면 일대다(배열)
//   - 임베드 컬럼 필터 (`content_items.user_id`):
//       !inner면 부모 행을 거르고, 아니면 임베드만 null로 만든다
//   - JSON 값 꺼내기: `alias:column->key->0->>key`
// 그 밖의 컬럼 선택(projection)은 무시하고 전체 행을 돌려준다.
const { randomUUID } = require('node:crypto');

const TABLE_DEFAULTS = {
  content_items:   { status: 'idea', priority: 1 },
  documents:       { status: 'draft', version: 'v1' },
  content_ideas:   { is_selected: false },
  generation_jobs: { status: 'queued' },
  studio_topics:   { status: 'new', note: '', plan: '' },
};

const MAX_ROWS = 1000; // 실제 Supabase처럼 한 번에 이만큼만 돌려준다 (넘으면 오류 없이 잘린다)

const clone = (v) => (v === undefined ? v : structuredClone(v));
const singular = (table) => table.replace(/s$/, '');
const sameValue = (a, b) => a === b || (a != null && b != null && String(a) === String(b));

function likeToRegExp(pattern) {
  const escaped = String(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

function testOp(value, op, arg) {
  switch (op) {
    case 'eq':    return sameValue(value, arg);
    case 'neq':   return !sameValue(value, arg);
    case 'gt':    return value != null && value > arg;
    case 'gte':   return value != null && value >= arg;
    case 'lt':    return value != null && value < arg;
    case 'lte':   return value != null && value <= arg;
    case 'in':    return arg.some(a => sameValue(value, a));
    case 'is':    return arg === null || arg === 'null' ? value == null : value === arg;
    case 'ilike': return value != null && likeToRegExp(arg).test(String(value));
    default: throw new Error(`fakeSupabase: 지원하지 않는 연산자 ${op}`);
  }
}

// "a.eq.x,b.is.null" 형태의 or() 필터 문자열 파싱
function parseOrFilter(str) {
  return str.split(',').map(part => {
    const [column, op, ...rest] = part.trim().split('.');
    let arg = rest.join('.');
    if (arg === 'null') arg = null;
    return { column, op, arg };
  });
}

// select 문자열에서 임베드 목록 추출
function parseEmbeds(columns) {
  const embeds = [];
  const re = /(?:(\w+)\s*:\s*)?(\w+)(!inner)?\s*\(([^()]*)\)/g;
  let m;
  while ((m = re.exec(columns || ''))) {
    embeds.push({ key: m[1] || m[2], table: m[2], inner: Boolean(m[3]) });
  }
  return embeds;
}

// `alias:column->key->>key`를 꺼내 행에 붙인다. 마지막이 ->>면 글자로 바꾼다
function attachJsonPaths(row, columns) {
  for (const [, alias, path] of (columns || '').matchAll(/(\w+)\s*:\s*(\w+(?:->>?\w+)+)/g)) {
    const value = path.split(/->>?/).reduce((v, key) => v?.[key], row) ?? null;
    row[alias] = value !== null && /->>\w+$/.test(path) ? String(value) : value;
  }
  return row;
}

class QueryBuilder {
  constructor(db, table) {
    this.db = db;
    this.table = table;
    this.action = 'select';
    this.columns = '*';
    this.countMode = null;
    this.filters = [];       // { column, op, arg, negate }
    this.orFilters = [];     // [[{column, op, arg}]]
    this.orders = [];
    this.rangeFrom = null;
    this.rangeTo = null;
    this.limitCount = null;
    this.singleMode = null;  // 'single' | 'maybe'
    this.returning = false;
    this.payload = null;
    this.onConflict = null;
  }

  // ── 동작 ──
  select(columns = '*', opts = {}) {
    if (this.action === 'select') {
      this.columns = columns;
      this.countMode = opts.count || null;
    } else {
      this.returning = true;
      this.columns = columns;
    }
    return this;
  }
  insert(payload) { this.action = 'insert'; this.payload = payload; return this; }
  update(payload) { this.action = 'update'; this.payload = payload; return this; }
  delete() { this.action = 'delete'; return this; }
  upsert(payload, opts = {}) {
    this.action = 'upsert';
    this.payload = payload;
    this.ignoreDuplicates = Boolean(opts.ignoreDuplicates);
    this.onConflict = (opts.onConflict || 'id').split(',').map(s => s.trim());
    return this;
  }

  // ── 필터 ──
  _add(column, op, arg, negate = false) { this.filters.push({ column, op, arg, negate }); return this; }
  eq(c, v)    { return this._add(c, 'eq', v); }
  neq(c, v)   { return this._add(c, 'neq', v); }
  gt(c, v)    { return this._add(c, 'gt', v); }
  gte(c, v)   { return this._add(c, 'gte', v); }
  lt(c, v)    { return this._add(c, 'lt', v); }
  lte(c, v)   { return this._add(c, 'lte', v); }
  in(c, v)    { return this._add(c, 'in', v); }
  is(c, v)    { return this._add(c, 'is', v); }
  ilike(c, v) { return this._add(c, 'ilike', v); }
  not(c, op, v) { return this._add(c, op, v, true); }
  or(str) { this.orFilters.push(parseOrFilter(str)); return this; }

  // ── 정렬·범위 ──
  order(column, opts = {}) { this.orders.push({ column, ascending: opts.ascending !== false }); return this; }
  range(from, to) { this.rangeFrom = from; this.rangeTo = to; return this; }
  limit(n) { this.limitCount = n; return this; }
  single() { this.singleMode = 'single'; return this; }
  maybeSingle() { this.singleMode = 'maybe'; return this; }

  then(resolve, reject) {
    let result;
    try { result = this._execute(); } catch (err) { return Promise.reject(err).then(resolve, reject); }
    return Promise.resolve(result).then(resolve, reject);
  }

  // ── 실행 ──
  _rows() { return this.db.tables[this.table] || (this.db.tables[this.table] = []); }

  _attachEmbeds(row, embeds) {
    for (const e of embeds) {
      const fk = `${singular(e.table)}_id`;
      const target = this.db.tables[e.table] || [];
      if (Object.prototype.hasOwnProperty.call(row, fk)) {
        const found = target.find(r => sameValue(r.id, row[fk]));
        row[e.key] = found ? clone(found) : null;
      } else {
        const backFk = `${singular(this.table)}_id`;
        row[e.key] = target.filter(r => sameValue(r[backFk], row.id)).map(clone);
      }
    }
    return row;
  }

  _matchTopLevel(row) {
    for (const f of this.filters) {
      if (f.column.includes('.')) continue;
      const ok = testOp(row[f.column], f.op, f.arg);
      if (f.negate ? ok : !ok) return false;
    }
    for (const group of this.orFilters) {
      if (!group.some(g => testOp(row[g.column], g.op, g.arg))) return false;
    }
    return true;
  }

  // 임베드 컬럼 필터 적용. 부모 행을 남기면 true
  _applyEmbedFilters(row, embeds) {
    for (const f of this.filters) {
      if (!f.column.includes('.')) continue;
      const [key, column] = f.column.split('.');
      const embed = embeds.find(e => e.key === key);
      if (!embed) throw new Error(`fakeSupabase: 임베드되지 않은 ${key}에 필터 적용`);
      const value = row[key];
      if (Array.isArray(value)) {
        row[key] = value.filter(v => testOp(v[column], f.op, f.arg) !== f.negate);
        if (embed.inner && row[key].length === 0) return false;
      } else {
        const ok = value != null && testOp(value[column], f.op, f.arg) !== f.negate;
        if (!ok) {
          if (embed.inner) return false;
          row[key] = null;
        }
      }
    }
    return true;
  }

  _finish(rows, count = null) {
    let data = rows;
    if (this.singleMode) {
      if (rows.length === 1) data = rows[0];
      else if (rows.length === 0 && this.singleMode === 'maybe') data = null;
      else {
        return {
          data: null, count,
          error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
        };
      }
    }
    return { data, error: null, count };
  }

  _execute() {
    const now = new Date().toISOString();
    const rows = this._rows();
    const embeds = parseEmbeds(this.columns);

    if (this.action === 'select') {
      let result = rows
        .filter(r => this._matchTopLevel(r))
        .map(r => attachJsonPaths(this._attachEmbeds(clone(r), embeds), this.columns))
        .filter(r => this._applyEmbedFilters(r, embeds));
      for (const o of [...this.orders].reverse()) {
        result.sort((a, b) => {
          const x = a[o.column], y = b[o.column];
          if (x === y) return 0;
          if (x == null) return 1;
          if (y == null) return -1;
          return (x < y ? -1 : 1) * (o.ascending ? 1 : -1);
        });
      }
      const count = this.countMode ? result.length : null;
      if (this.rangeFrom != null) result = result.slice(this.rangeFrom, this.rangeTo + 1);
      if (this.limitCount != null) result = result.slice(0, this.limitCount);
      return this._finish(result.slice(0, MAX_ROWS), count);
    }

    if (this.action === 'insert') {
      const items = (Array.isArray(this.payload) ? this.payload : [this.payload]).map(p => ({
        id: randomUUID(), created_at: now, updated_at: now,
        ...(TABLE_DEFAULTS[this.table] || {}),
        ...clone(p),
      }));
      rows.push(...items);
      return this.returning ? this._finish(items.map(clone)) : { data: null, error: null };
    }

    if (this.action === 'update') {
      const matched = rows.filter(r => this._matchTopLevel(r));
      for (const r of matched) Object.assign(r, clone(this.payload));
      return this.returning ? this._finish(matched.map(clone)) : { data: null, error: null };
    }

    if (this.action === 'delete') {
      const remaining = rows.filter(r => !this._matchTopLevel(r));
      this.db.tables[this.table] = remaining;
      return { data: null, error: null };
    }

    if (this.action === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out = [];
      for (const p of items) {
        const existing = rows.find(r => this.onConflict.every(c => sameValue(r[c], p[c])));
        if (existing && this.ignoreDuplicates) continue; // 실제처럼 새로 넣은 행만 돌려준다
        if (existing) { Object.assign(existing, clone(p), { updated_at: now }); out.push(existing); }
        else {
          const row = { id: randomUUID(), created_at: now, updated_at: now, ...(TABLE_DEFAULTS[this.table] || {}), ...clone(p) };
          rows.push(row);
          out.push(row);
        }
      }
      return this.returning ? this._finish(out.map(clone)) : { data: null, error: null };
    }

    throw new Error(`fakeSupabase: 알 수 없는 동작 ${this.action}`);
  }
}

function createFakeSupabase() {
  const db = { tables: {}, users: new Map() }; // users: token → user

  return {
    from(table) { return new QueryBuilder(db, table); },

    // RPC는 없다고 응답해 라우트의 fallback 경로를 타게 한다
    rpc(name) {
      return Promise.resolve({ data: null, error: { message: `fakeSupabase: rpc ${name} 없음` } });
    },

    auth: {
      async getUser(token) {
        const user = db.users.get(token);
        if (!user) return { data: { user: null }, error: { message: 'invalid token' } };
        return { data: { user: clone(user) }, error: null };
      },
      admin: {
        // 실제처럼 app_metadata는 키 단위로 합친다
        async updateUserById(id, { app_metadata }) {
          for (const user of db.users.values()) {
            if (user.id === id) user.app_metadata = { ...user.app_metadata, ...clone(app_metadata) };
          }
          return { data: {}, error: null };
        },
      },
    },

    // ── 테스트 전용 ──
    reset() { db.tables = {}; db.users = new Map(); },
    addUser(token, user) { db.users.set(token, user); },
    seed(table, rows) { (db.tables[table] ||= []).push(...rows.map(clone)); },
    rows(table) { return clone(db.tables[table] || []); },
    snapshot() { return clone(db.tables); },
  };
}

module.exports = { createFakeSupabase };
