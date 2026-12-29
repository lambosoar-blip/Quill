// MahAi's Odoo plugin. It only reads. It runs in a closed room of its own (mahai/src/plugins.js): post() is its one way out, leads only to the
// address the user entered, and lets through only the reading requests named in list.json. Odoo 19 and later: JSON-2. Before: JSON-RPC.
const trim = s => String(s ?? '').trim(), clip = (s, n) => { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n - 1)}\u2026` : s; };
const some = (list, one, many = `${one}s`) => `${list.length ?? list} ${(list.length ?? list) === 1 ? one : many}`;
const day = back => new Date(Date.now() - back * 864e5).toISOString().slice(0, 10);
// Never read, not even when asked: passwords, keys and what opens doors.
const SECRET = /pass(wd|word|phrase)?$|_pass(_|$)|secret|token|api_?key|private_?key|credential|signature|totp_(secret|last)/i;
const CLOSED = /^(ir\.config_parameter|res\.users\.(apikeys|identitycheck|log)|auth[._]|ir\.(attachment|logging|cron\.trigger|actions\.server|profile)|certificate\.|payment\.(provider|token)|base_import)/;
// Records that a file may not change: people and their rights, the machinery, and what is already booked, moved or sent.
const UNFILED = /^(ir\.|res\.(users|groups)|auth|base|mail|account\.(move|payment$|bank|partial|full|report)|stock\.(move|quant|picking|valuation|lot)|hr\.|payment\.|iap|bus\.|website|discuss)/;
const KINDS = `res.partner contacts, customers and vendors
sale.order quotations and sales orders
sale.order.line lines of sales orders
account.move invoices, bills and journal entries (move_type: out_invoice, out_refund, in_invoice, in_refund, entry; state: draft, posted, cancel; payment_state)
account.move.line journal items (parent_state, account_id, balance, date)
account.payment payments
account.account accounts
account.journal journals
account.tax taxes
account.payment.term payment terms
account.fiscal.position fiscal positions
purchase.order purchase orders and requests for quotation
product.template products
product.product product variants
product.category product categories
uom.uom units of measure
stock.quant stock on hand (quantity, location_id; location_id.usage = internal)
stock.picking deliveries and receipts
stock.warehouse warehouses
stock.warehouse.orderpoint reordering rules
mrp.production manufacturing orders
crm.lead leads and opportunities
crm.stage steps of the sales pipeline
project.project projects
project.task tasks
hr.employee employees
hr.expense expenses
calendar.event meetings
res.company the user's companies
res.currency currencies
res.users users
ir.module.module Odoo apps (state = installed)`.split('\n').map(l => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]);

class Refused extends Error { constructor(message, kind = '') { super(message); this.kind = kind; } }
let S = null, known = new Map(), lang = {};

// ------------------------------------------------------------ talking to Odoo
const read = text => { try { return JSON.parse(text); } catch { return null; } };
function complaint(status, e) {
  const name = e?.name || e?.data?.name || '', words = clip(trim(e?.message && e.message !== 'Odoo Server Error' ? e.message : e?.data?.message).split('\n')[0], 300);
  if (status === 401 || /AccessDenied/.test(name)) return new Refused('Odoo did not accept the key. It may have expired. A new one goes in Settings, under Plugins.', 'key');
  if (status === 403 || /AccessError/.test(name)) return new Refused(`The user\u2019s own Odoo account may not see this. ${words}`, 'rights');
  if (/does not exist|doesn't exist/.test(words) || status === 404) return new Refused(`This Odoo does not have that. ${words}`, 'missing');
  return new Refused(words || `Odoo answered with an error (${status}).`);
}
async function rpc(service, method, args) {
  const r = await post('/jsonrpc', {}, { jsonrpc: '2.0', method: 'call', id: 1, params: { service, method, args } }), d = read(r.text);
  if (!d) throw new Refused('There is no Odoo at that address.', 'nothing');
  if (d.error) throw complaint(200, d.error);
  return d.result;
}
async function call(model, method, named, order) { // order: how older versions want the same values, without names
  const context = { ...lang };
  if (S.mode === 'json2') {
    const r = await post(`/json/2/${model}/${method}`, { Authorization: `bearer ${S.key}`, ...(S.db && { 'X-Odoo-Database': S.db }) }, { ...named, context }), d = read(r.text);
    if (r.status !== 200) throw complaint(r.status, d);
    return d;
  }
  const args = (order || []).map(k => named[k]), rest = Object.fromEntries(Object.entries(named).filter(([k]) => !order?.includes(k)));
  return rpc('object', 'execute_kw', [S.db, S.uid, S.key, model, method, args, { ...rest, context }]);
}
const find = (model, domain, fields, more = {}) => call(model, 'search_read', { domain, fields, ...more });
const count = (model, domain) => call(model, 'search_count', { domain }, ['domain']);
async function fieldsOf(model) {
  if (!/^[a-z][\w.]*$/.test(model)) throw new Refused(`\u201c${model}\u201d is not the technical name of a kind of record. odoo_kinds finds it.`);
  if (CLOSED.test(model)) throw new Refused('MahAi does not read this kind of record, because it holds keys or other secrets.');
  if (!known.has(model)) {
    const all = await call(model, 'fields_get', { attributes: ['string', 'type', 'relation', 'selection', 'store', 'readonly', 'required', 'searchable', 'help'] });
    for (const name of Object.keys(all)) if (SECRET.test(name) || all[name].type === 'binary') delete all[name];
    known.set(model, all);
  }
  return known.get(model);
}
async function groups(model, domain, by, sums) { // one row per group: { keys, count, sums }
  if (S.mode === 'json2') {
    const rows = await call(model, 'formatted_read_group', { domain, groupby: by, aggregates: ['__count', ...sums.map(s => `${s}:sum`)] });
    return rows.map(r => ({ keys: by.map(b => r[b]), count: r.__count, sums: sums.map(s => r[`${s}:sum`]) }));
  }
  const rows = await call(model, 'read_group', { domain, fields: sums.map(s => `${s}:sum`), groupby: by, lazy: false }, ['domain', 'fields', 'groupby']);
  return rows.map(r => ({ keys: by.map(b => r[b]), count: r.__count, sums: sums.map(s => r[s]) }));
}

self.plugin = {
  // Finds out how this Odoo wants to be spoken to. Gives { who, found }; found is kept with the settings.
  async check(settings) {
    let version = [], db = trim(settings.db), first;
    try { const v = await rpc('common', 'version', []); version = [...String(v?.server_version || '').matchAll(/\d+/g)].slice(0, 2).map(Number); } catch (error) { if (error.kind !== 'nothing' && !(error instanceof Refused)) throw error; first = error; }
    if (!db && /\.odoo\.com$/.test(settings.host)) db = settings.host.split('.')[0];
    if (!db) { try { const all = await rpc('db', 'list', []); if (all?.length === 1) db = all[0]; else if (all?.length) throw new Refused(`This server has several databases: ${clip(all.join(', '), 200)}. Enter the one you use.`, 'choose'); } catch (error) { if (error.kind === 'choose') throw error; } }
    S = { ...settings, db }; known = new Map(); lang = {};
    if (!version.length || version[0] >= 19) {
      S.mode = 'json2';
      try { const c = await call('res.users', 'context_get', {}); S.uid = c.uid; lang = { lang: c.lang, tz: c.tz }; } catch (error) { if (error.kind === 'missing' && !version.length) throw first || error; throw error.kind === 'missing' && !db ? new Refused('Odoo wants to know which database to use. Enter its name.') : error; }
    } else {
      S.mode = 'jsonrpc';
      if (!trim(settings.login)) throw new Refused(`This is Odoo ${version[0]}. Up to version 18 Odoo also needs the e-mail address you sign in with.`);
      if (!db) throw new Refused('Enter the name of the database as well. It stands on the sign-in page or in the link your administrator gave you.');
      S.uid = await rpc('common', 'login', [db, trim(settings.login), settings.key]);
      if (!S.uid) throw new Refused('Odoo did not accept this e-mail address with this key.', 'key');
      const c = await call('res.users', 'context_get', {}); lang = { lang: c.lang, tz: c.tz };
    }
    const [me] = await find('res.users', [['id', '=', S.uid]], ['name', 'company_id']);
    return { who: `Odoo${version.length ? ` ${version[0]}` : ''}, as ${me?.name || 'you'}${me?.company_id ? `, ${me.company_id[1]}` : ''}`, found: { db, mode: S.mode, uid: S.uid, version: version[0] || 19, lang } };
  },
  async use(name, args, settings) {
    if (!S || S.key !== settings.key || S.base !== settings.base || S.db !== settings.found.db) known = new Map();
    S = { ...settings, ...settings.found }; lang = S.lang || {};
    const act = TOOLS[name];
    return act ? act(args) : 'There is no such tool.';
  }
};

// ------------------------------------------------------------ words into questions, answers into words
function domainOf(words) {
  const text = trim(words);
  if (!text) return [];
  let d = read(text);
  if (!d) d = read(text.replace(/'((?:[^'\\]|\\.)*)'/g, (all, s) => JSON.stringify(s.replace(/\\'/g, "'"))).replace(/\(/g, '[').replace(/\)/g, ']').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null').replace(/,\s*([\]}])/g, '$1'));
  if (!Array.isArray(d)) throw new Refused('The condition could not be read. Write it as JSON, such as [["state","=","posted"]].');
  if (typeof d[0] === 'string' && d.length === 3 && !['&', '|', '!'].includes(d[0])) d = [d];
  for (const x of d) {
    if (typeof x === 'string' ? !['&', '|', '!'].includes(x) : !(Array.isArray(x) && x.length === 3)) throw new Refused(`This part of the condition is not right: ${JSON.stringify(x)}`);
    if (Array.isArray(x) && (String(x[0]).split('.').some(p => SECRET.test(p)) || /^any!?$|^not any!?$/.test(x[1]))) throw new Refused('MahAi does not search in passwords, keys or nested conditions.');
  }
  return d;
}
// Older versions quietly ignore a condition on a field that can't be searched, and would answer with everything.
async function sound(model, domain) {
  for (const x of domain) {
    if (!Array.isArray(x)) continue;
    let at = model;
    for (const part of String(x[0]).split('.')) {
      const f = at && (await fieldsOf(at).catch(error => { if (at === model) throw error; return null; }))?.[part];
      if (!f && at === model) throw new Refused(`There is no field \u201c${part}\u201d in ${model}. odoo_fields shows the names.`);
      if (!f) break;
      if (f.searchable === false) throw new Refused(`\u201c${part}\u201d can\u2019t be used in a condition in this Odoo.`);
      at = f.relation;
    }
  }
  return domain;
}
const exactly = s => trim(s).replace(/[\\%_]/g, '\\$&');
// The record or records that are called exactly this.
async function called(model, name, limit) {
  const f = await fieldsOf(model);
  for (const n of ['name', 'display_name'].filter(n => f[n] && f[n].searchable !== false)) { const hits = await find(model, [[n, '=ilike', exactly(name)]], ['display_name'], { limit }); if (hits.length) return hits; }
  return [];
}
const shown = (v, f = {}) => {
  if (f.type === 'boolean') return v ? 'yes' : 'no';
  if (v === false || v === null || v === undefined || v === '') return '';
  if (f.type === 'many2one' || f.type === 'reference') return Array.isArray(v) ? `${v[1]} (${v[0]})` : String(v);
  if (f.type === 'selection') return `${(f.selection || []).find(s => s[0] === v)?.[1] || v}${/^[a-z_\d]+$/.test(v) ? ` (${v})` : ''}`;
  if (/2many$/.test(f.type)) return v.length ? `${v.length}: ids ${v.slice(0, 20).join(', ')}` : '';
  if (typeof v === 'object') return clip(JSON.stringify(v), 300);
  return String(f.type === 'html' ? String(v).replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : v).trim();
};
const linkTo = (model, id) => S.version >= 18 ? `${S.base}/odoo/${model}/${id}` : `${S.base}/web#id=${id}&model=${model}&view_type=form`;
const WANTED = ['display_name', 'name', 'partner_id', 'date', 'invoice_date', 'invoice_date_due', 'date_order', 'state', 'stage_id', 'payment_state', 'amount_total', 'amount_residual', 'currency_id', 'list_price', 'qty_available', 'quantity', 'user_id', 'email', 'phone', 'active'];
const choose = (all, asked, most = 25) => { const names = [].concat(asked || []).map(trim).filter(Boolean), lost = names.filter(n => !all[n]); return { names: (names.length ? names.filter(n => all[n]) : WANTED.filter(n => all[n]).slice(0, 10)).slice(0, most), lost }; };
const lostText = lost => lost.length ? `\nNot there, or not readable for MahAi: ${lost.join(', ')}.` : '';

const TOOLS = {
  async odoo_kinds(a) {
    const word = trim(a.search).toLowerCase(), hit = KINDS.filter(([m, w]) => !word || m.includes(word) || w.includes(word));
    let more = [];
    if (word) { try { more = (await find('ir.model', ['|', ['model', 'ilike', word], ['name', 'ilike', word]], ['model', 'name'], { limit: 40 })).filter(m => !CLOSED.test(m.model) && !hit.some(h => h[0] === m.model)); } catch { /* only administrators may see that list */ } }
    return [...hit.map(([m, w]) => `${m}: ${w}`), ...more.map(m => `${m.model}: ${m.name}`)].join('\n') || 'Nothing found. Try the usual technical name; odoo_fields says whether it exists.';
  },
  async odoo_fields(a) {
    const all = await fieldsOf(trim(a.records)), word = trim(a.search).toLowerCase();
    const list = Object.entries(all).filter(([n, f]) => !word || n.includes(word) || f.string.toLowerCase().includes(word)).sort((x, y) => (y[1].store !== false) - (x[1].store !== false));
    return list.slice(0, 150).map(([n, f]) => `${n}: ${f.string} (${f.type}${f.relation ? ` ${f.relation}` : ''}${f.type === 'selection' ? `: ${(f.selection || []).slice(0, 15).map(s => `${s[0]}=${s[1]}`).join(', ')}` : ''}${f.required ? ', required' : ''}${f.readonly ? ', read only' : ''}${f.searchable === false ? ', not searchable' : ''})`).join('\n') + (list.length > 150 ? `\nand ${list.length - 150} more; search for a word.` : '') || 'No such field.';
  },
  async odoo_search(a) {
    const model = trim(a.records), all = await fieldsOf(model), domain = await sound(model, domainOf(a.where)), { names, lost } = choose(all, a.fields), limit = Math.min(Math.max(+a.limit || 40, 1), 200), offset = Math.max(+a.offset || 0, 0);
    const order = trim(a.order); if (order && (SECRET.test(order) || !/^[\w.]+( (asc|desc))?(, ?[\w.]+( (asc|desc))?)*$/i.test(order))) throw new Refused('That order is not possible.');
    const [rows, total] = await Promise.all([find(model, domain, names, { limit, offset, ...(order && { order }) }), count(model, domain)]);
    if (!rows.length) return `Nothing found${total ? ` from ${offset} on; there are ${total}` : ''}.${lostText(lost)}`;
    let text = `${total} in all, ${offset + 1} to ${offset + rows.length} shown.\nid | ${names.map(n => `${all[n].string} [${n}]`).join(' | ')}`, cut = 0;
    for (const r of rows) { const line = `\n${r.id} | ${names.map(n => clip(shown(r[n], all[n]).replace(/\s*\n\s*/g, ' / '), 300)).join(' | ')}`; if (text.length + line.length > 60000) cut++; else text += line; }
    return `${text}${cut ? `\n${cut} more did not fit; ask for fewer fields.` : ''}${lostText(lost)}\nA link to a record: ${linkTo(model, 'ID')}`;
  },
  async odoo_totals(a) {
    const model = trim(a.records), all = await fieldsOf(model), domain = await sound(model, domainOf(a.where)), by = [].concat(a.by || []).map(trim).filter(Boolean).slice(0, 3), sums = [].concat(a.sum || []).map(trim).filter(Boolean).slice(0, 6);
    const lost = [...by.map(b => b.split(':')[0]), ...sums].filter(n => !all[n]);
    if (lost.length) return `Not possible.${lostText(lost)}`;
    const rows = await groups(model, domain, by, sums), name = v => Array.isArray(v) ? v[1] : v === false || v === null ? '(empty)' : String(v);
    if (!rows.length) return 'Nothing found.';
    if (sums.length) rows.sort((x, y) => by.some(b => /:/.test(b)) ? 0 : Math.abs(y.sums[0]) - Math.abs(x.sums[0]));
    return `${[...by, 'number of records', ...sums.map(s => `sum of ${all[s].string}`)].join(' | ')}\n${rows.slice(0, 300).map(r => [...r.keys.map(name), r.count, ...r.sums.map(s => typeof s === 'number' ? Math.round(s * 100) / 100 : s)].join(' | ')).join('\n')}${rows.length > 300 ? `\nand ${rows.length - 300} more groups` : ''}\nAmounts in different currencies are simply added up unless the field is in the company\u2019s currency (such as amount_total_signed).`;
  },
  async odoo_read(a) {
    let model = trim(a.records), id = Math.floor(+a.id) || 0;
    const link = trim(a.link), hit = /[#&]id=(\d+)/.exec(link) && [0, /[#&]model=([\w.]+)/.exec(link)?.[1], /[#&]id=(\d+)/.exec(link)[1]] || /\/(?:m-)?([a-z_]\w*(?:\.\w+)+|m-\w+)\/(\d+)(?:[?#]|$)/.exec(link.replace(/^https?:\/\/[^/]+/, ''));
    if (hit?.[1]) { model = hit[1]; id = +hit[2]; } else if (link && !id) return 'This link does not say which kind of record it is. Ask for its name or number and use odoo_search.';
    const all = await fieldsOf(model);
    if (!id) { const rows = await called(model, a.name, 6); if (rows.length !== 1) return rows.length ? `Several have that name: ${rows.map(r => `${r.display_name} (id ${r.id})`).join('; ')}` : 'Nothing has exactly that name. Use odoo_search with ilike.'; id = rows[0].id; }
    const names = Object.keys(all).filter(n => !/^(message_|activity_|website_message|rating_|__|access_|write_uid|create_uid|has_message|my_activity)/.test(n));
    const plain = names.filter(n => all[n].store !== false || ['display_name'].includes(n)).slice(0, 220), [r] = await find(model, [['id', '=', id], ...(all.active ? [['active', 'in', [true, false]]] : [])], plain, { limit: 1 });
    if (!r) return 'There is no such record, or the user\u2019s account may not see it.';
    const lines = plain.filter(n => all[n].type !== 'one2many' && all[n].type !== 'boolean' ? shown(r[n], all[n]) && !(r[n] === 0) : r[n] === true).map(n => `${all[n].string} [${n}]: ${clip(shown(r[n], all[n]), 1500)}`);
    const parts = [];
    for (const n of plain.filter(n => all[n].type === 'one2many' && !/DEPRECATED/.test(all[n].string) && /line|rate|child|seller/.test(n) && r[n]?.length).slice(0, 4)) {
      try {
        const f = await fieldsOf(all[n].relation), pick = ['display_type', 'product_id', 'name', 'account_id', 'quantity', 'product_uom_qty', 'product_qty', 'price_unit', 'discount', 'tax_ids', 'tax_id', 'price_subtotal', 'debit', 'credit', 'date_maturity', 'value', 'value_amount', 'nb_days', 'delay_type', 'rate'].filter(x => f[x]).slice(0, 14), rows = await find(all[n].relation, [['id', 'in', r[n].slice(0, 60)]], pick);
        parts.push(`${all[n].string} (${r[n].length})\n${pick.map(x => f[x].string).join(' | ')}\n${rows.map(x => pick.map(p => clip(shown(x[p], f[p]).replace(/\s*\n\s*/g, ' / '), 160)).join(' | ')).join('\n')}`);
      } catch { /* what may not be seen is left out */ }
    }
    return clip(`${r.display_name || r.name || model} (${model}, id ${id})\n${linkTo(model, id)}\n${lines.join('\n')}${parts.length ? `\n\n${parts.join('\n\n')}` : ''}`, 60000);
  },
  async odoo_settings(a) {
    const word = trim(a.search).toLowerCase(), all = await fieldsOf('res.config.settings'), names = Object.keys(all).filter(n => /boolean|selection|integer|float|char|many2one/.test(all[n].type) && (!word || n.includes(word) || all[n].string.toLowerCase().includes(word) || String(all[n].help || '').toLowerCase().includes(word)));
    if (!names.length) return 'There is no such setting.';
    const now = await call('res.config.settings', 'default_get', { fields: names }, ['fields']);
    return names.filter(n => n in now && !/^(company_|is_|has_|active_user|language_count)/.test(n)).slice(0, 250).map(n => `${all[n].string} [${n}]: ${shown(now[n], all[n].type === 'many2one' && typeof now[n] === 'number' ? {} : all[n]) || 'empty'}`).join('\n') || 'Nothing to show.';
  },
  odoo_audit: a => audit(trim(a.area) || 'all'),
  odoo_import_file: a => importFile(a)
};

// ------------------------------------------------------------ the check of how Odoo is set up: fixed rules, no guessing
async function audit(area) {
  const found = [], skipped = [], done = [], start = Date.now();
  const has = async (model, ...names) => { const f = await fieldsOf(model); return names.every(n => f[n]); };
  const say = (certainty, text, rows, name = r => r.display_name || r.name) => found.push(`- (${certainty}) ${text}${rows?.length ? `: ${rows.slice(0, 8).map(name).join('; ')}${rows.length > 8 ? `; and ${rows.length - 8} more` : ''}` : ''}`);
  // A rule that can't be tried is reported, so that silence always means that it was looked at.
  const rule = async (what, act) => { try { if (Date.now() - start > 150000) throw new Refused('Odoo answers too slowly.'); if (await act() === false) return; done.push(what); } catch (error) { if (error.kind === 'missing') return; skipped.push(`${what} (${error.kind === 'rights' ? 'this account may not see it' : clip(error.message, 120)})`); } };
  const AREAS = {
    async people() {
      const mine = (await has('res.users', 'group_ids')) ? 'group_ids' : 'groups_id', all = (await has('res.users', 'all_group_ids')) ? 'all_group_ids' : mine;
      const users = await find('res.users', [['share', '=', false], ['active', '=', true]], ['name', 'login', 'login_date', 'create_date', all], { limit: 1000 }).catch(error => { if (error.kind === 'rights') skipped.push('Users and their rights (this account may not see them)'); else throw error; });
      if (!users) return;
      let bosses = [];
      await rule('Administrators', async () => {
        const [g] = await find('ir.model.data', [['module', '=', 'base'], ['name', '=', 'group_system']], ['res_id'], { limit: 1 });
        bosses = users.filter(u => u[all]?.includes(g.res_id));
        say(bosses.length > 2 && bosses.length > users.length / 4 ? 'likely' : 'for information', `${some(bosses, 'person has', 'people have')} full administrator rights, out of ${some(users, 'internal user')}`, bosses);
      });
      await rule('Accounts nobody uses', () => {
        const old = users.filter(u => u.login_date ? u.login_date.slice(0, 10) < day(90) : u.create_date.slice(0, 10) < day(30));
        if (old.length) say('likely', `${some(old, 'active user has', 'active users have')} not signed in for three months, or never`, old, u => `${u.name} (${u.login_date ? u.login_date.slice(0, 10) : 'never'})`);
      });
      await rule('Two-step sign-in', async () => {
        if (!await has('res.users', 'totp_enabled')) return false;
        const open = await find('res.users', [['share', '=', false], ['active', '=', true]], ['name', 'totp_enabled'], { limit: 1000 }), without = open.filter(u => !u.totp_enabled), top = without.filter(u => bosses.some(b => b.id === u.id));
        if (top.length) say('likely', `${some(top, 'administrator signs', 'administrators sign')} in without a second step`, top);
        if (without.length > top.length) say('possible', `${some(without.length - top.length, 'other user signs', 'other users sign')} in without a second step`);
      });
      await rule('Shared or standard names', () => { const odd = users.filter(u => /^(admin|administrator|demo|test|user|temp|info|office|contact)(@|\d|$)/i.test(u.login)); if (odd.length) say('possible', 'Standard or shared sign-in names, which are easy to guess and don\u2019t say who did what', odd, u => `${u.name} (${u.login})`); });
    },
    async companies() {
      await rule('Company details', async () => {
        for (const c of await find('res.company', [], ['name', 'vat', 'country_id', 'email', 'currency_id'], { limit: 100 })) { const no = [!trim(c.vat) && 'tax number', !c.country_id && 'country', !trim(c.email) && 'e-mail address'].filter(Boolean); if (no.length) say(no.length > 1 || !trim(c.vat) ? 'likely' : 'possible', `${c.name} has no ${no.join(', no ')}; documents to customers lack it`); }
      });
      await rule('Exchange rates', async () => {
        const own = new Set((await find('res.company', [], ['currency_id'])).map(c => c.currency_id[0])), others = (await find('res.currency', [['active', '=', true]], ['name'])).filter(c => !own.has(c.id)), old = [];
        for (const c of others.slice(0, 30)) { const [last] = await find('res.currency.rate', [['currency_id', '=', c.id]], ['name'], { limit: 1, order: 'name desc' }); if (!last || last.name < day(31)) old.push({ name: `${c.name} (${last ? last.name : 'no rate at all'})` }); }
        if (old.length) say('likely', 'Active currencies whose exchange rate is older than a month', old);
      });
    },
    async accounting() {
      if (!await has('account.move', 'state').catch(() => false)) return skipped.push('Accounting (not installed, or this account may not see it)');
      await rule('Lock dates', async () => {
        const f = await fieldsOf('res.company'), locks = ['hard_lock_date', 'fiscalyear_lock_date', 'tax_lock_date', 'sale_lock_date', 'purchase_lock_date'].filter(n => f[n]);
        for (const c of await find('res.company', [], ['name', ...locks])) { const last = locks.map(n => c[n]).filter(Boolean).sort().at(-1); if (!last) say('likely', `${c.name} has no lock date, so entries of closed months can still be changed`); else if (last < day(400)) say('possible', `${c.name}: the latest lock date is ${last}, more than a year ago`); }
      });
      await rule('Journals', async () => { const no = await find('account.journal', [['type', 'in', ['sale', 'purchase', 'bank', 'cash']], ['default_account_id', '=', false]], ['display_name', 'type']); if (no.length) say('certain', 'Journals without a main account', no); });
      await rule('Standard taxes', async () => { for (const c of await find('res.company', [], ['name', 'account_sale_tax_id', 'account_purchase_tax_id'])) { const no = [!c.account_sale_tax_id && 'sales', !c.account_purchase_tax_id && 'purchases'].filter(Boolean); if (no.length) say('possible', `${c.name} has no standard tax for ${no.join(' and ')}; new products start without one`); } });
      await rule('Taxes entered twice', async () => {
        const seen = new Map();
        for (const t of await find('account.tax', [['active', '=', true], ['type_tax_use', '!=', 'none']], ['name', 'type_tax_use', 'amount', 'amount_type', 'company_id', 'price_include'], { limit: 500 })) { const k = [t.type_tax_use, t.amount, t.amount_type, t.price_include, t.company_id?.[0], trim(t.name).toLowerCase()].join('|'); seen.set(k, [...(seen.get(k) || []), t]); }
        for (const list of seen.values()) if (list.length > 1) say('likely', `${list.length} active taxes for ${list[0].type_tax_use === 'sale' ? 'sales' : 'purchases'} have the same name and rate`, list, t => `${t.name} (id ${t.id})`);
      });
      await rule('Forgotten drafts', async () => {
        const d = [['state', '=', 'draft'], ['date', '<', day(60)]], n = await count('account.move', d);
        if (n) say('likely', `${some(n, 'entry is', 'entries are')} still a draft after two months`, await find('account.move', d, ['display_name', 'date'], { limit: 8, order: 'date' }), r => `${r.display_name} (${r.date})`);
      });
      await rule('Gaps in numbering', async () => { if (!await has('account.move', 'made_sequence_gap')) return false; const d = [['made_sequence_gap', '=', true], ['state', '=', 'posted']], n = await count('account.move', d); if (n) say('possible', `The numbering has a gap before ${some(n, 'posted entry', 'posted entries')}. The very first number of a series counts as well`, await find('account.move', d, ['name'], { limit: 8 })); });
      await rule('Payment terms of customers', async () => { const d = [['customer_rank', '>', 0], ['property_payment_term_id', '=', false], ['parent_id', '=', false]], n = await count('res.partner', d), all = await count('res.partner', [['customer_rank', '>', 0], ['parent_id', '=', false]]); if (n && n < all) say('possible', `${n} of ${all} customers have no payment terms, so their invoices are due at once`, await find('res.partner', d, ['name'], { limit: 8 })); else if (n) say('possible', `None of the ${all} customers has payment terms, so invoices are due at once unless the order says otherwise`); });
    },
    async running() {
      await rule('Automatic jobs', async () => {
        const f = await fieldsOf('ir.cron'), jobs = await find('ir.cron', [['active', '=', true]], ['cron_name', 'nextcall', 'lastcall', ...(f.failure_count ? ['failure_count'] : [])], { limit: 300 }), late = jobs.filter(j => j.nextcall && j.nextcall.slice(0, 10) < day(1)), bad = jobs.filter(j => j.failure_count > 0);
        if (bad.length) say('certain', 'Automatic jobs that fail', bad, j => `${j.cron_name} (${j.failure_count} times)`);
        if (late.length) say(late.length > jobs.length / 2 ? 'certain' : 'likely', late.length > jobs.length / 2 ? `${late.length} of ${jobs.length} automatic jobs are more than a day late: they probably don\u2019t run at all, so reminders, mail and scheduled work stop too` : 'Automatic jobs that are more than a day late', late, j => j.cron_name);
      });
      await rule('Outgoing mail', async () => { const n = await count('mail.mail', [['state', '=', 'exception']]), w = await count('mail.mail', [['state', '=', 'outgoing'], ['create_date', '<', day(1)]]); if (n) say('certain', `${some(n, 'mail')} could not be sent`); if (w) say('likely', `${some(w, 'mail has', 'mails have')} waited for more than a day to go out`); });
      await rule('Mail server', async () => { if (!await count('ir.mail_server', [['active', '=', true]]) && !/\.odoo\.com$/.test(S.host)) say('possible', 'No outgoing mail server is entered; mail then depends on the server\u2019s own settings'); });
      await rule('Odoo apps', async () => {
        const half = await find('ir.module.module', [['state', 'in', ['to upgrade', 'to install', 'to remove']]], ['shortdesc', 'state']); if (half.length) say('certain', 'Apps stuck halfway through installing or updating', half, m => `${m.shortdesc} (${m.state})`);
        const demo = await count('ir.module.module', [['state', '=', 'installed'], ['demo', '=', true]]); if (demo) say('certain', 'This database contains Odoo\u2019s demonstration data (invented customers, products and invoices). It should not be there in daily use');
      });
      await rule('Address and sign-up', async () => {
        const p = Object.fromEntries((await call('ir.config_parameter', 'search_read', { domain: [['key', 'in', ['web.base.url', 'auth_signup.invitation_scope']]], fields: ['key', 'value'] })).map(x => [x.key, x.value]));
        if (/^http:/.test(p['web.base.url'] || '')) say('likely', `Links in mails and documents start with http:// (${p['web.base.url']}), without encryption`); else if (p['web.base.url'] && new URL(p['web.base.url']).host !== new URL(S.base).host) say('possible', `Links in mails lead to ${p['web.base.url']}, while the user works at ${S.base}`);
        if (p['auth_signup.invitation_scope'] === 'b2c') say('possible', 'Anyone can make themselves a customer account (free sign-up)');
      });
      await rule('Record rules', async () => { const off = await find(S.version >= 20 ? 'ir.access' : 'ir.rule', [['active', '=', false]], ['name'], { limit: 50 }); if (off.length) say('likely', 'Rules that limit who sees what are switched off', off); });
    },
    async sales() {
      if (!await has('product.template', 'list_price').catch(() => false)) return skipped.push('Products (not installed, or this account may not see them)');
      const f = await fieldsOf('product.template'), kept = f.is_storable ? ['is_storable', '=', true] : f.detailed_type ? ['detailed_type', '=', 'product'] : ['type', '=', 'product'];
      await rule('Products without a cost', async () => { const d = [kept, ['standard_price', '=', 0], ['sale_ok', '=', true]], n = await count('product.template', d); if (n) say('likely', `${some(n, 'stocked product has', 'stocked products have')} no cost, so margins and stock value are wrong`, await find('product.template', d, ['name'], { limit: 8 })); });
      await rule('Prices below cost', async () => { const all = await find('product.template', [['sale_ok', '=', true], ['list_price', '>', 0]], ['name', 'list_price', 'standard_price', 'product_variant_count'], { limit: 3000 }), low = all.filter(p => p.standard_price > p.list_price); if (low.length) say('likely', `${some(low, 'product is', 'products are')} sold below cost at the standard price`, low, p => `${p.name} (cost ${p.standard_price}, price ${p.list_price})`); });
      await rule('Products without tax', async () => { if (!f.taxes_id) return false; const d = [['sale_ok', '=', true], ['taxes_id', '=', false]], n = await count('product.template', d); if (n) say('possible', `${some(n, 'product has', 'products have')} no sales tax`, await find('product.template', d, ['name'], { limit: 8 })); });
      await rule('Reordering rules', async () => {
        const all = await find('stock.warehouse.orderpoint', [], ['product_id', 'location_id', 'product_min_qty', 'product_max_qty'], { limit: 3000 }), odd = all.filter(o => o.product_max_qty < o.product_min_qty), seen = new Set(), twice = all.filter(o => { const k = `${o.product_id[0]}|${o.location_id[0]}`; return seen.has(k) || !seen.add(k); });
        if (odd.length) say('certain', 'Reordering rules whose maximum is below the minimum', odd, o => `${o.product_id[1]} (${o.product_min_qty} to ${o.product_max_qty})`); if (twice.length) say('certain', 'Two reordering rules for the same product and place', twice, o => o.product_id[1]);
      });
      await rule('Negative stock', async () => { const no = await find('stock.quant', [['quantity', '<', 0], ['location_id.usage', '=', 'internal']], ['product_id', 'location_id', 'quantity'], { limit: 200 }); if (no.length) say('certain', `${some(no, 'product shows', 'products show')} less than nothing in stock`, no, q => `${q.product_id[1]} (${q.quantity} in ${q.location_id[1]})`); });
    }
  };
  const wanted = AREAS[area] ? [area] : Object.keys(AREAS);
  for (const name of wanted) { const at = found.length; try { await AREAS[name](); } catch (error) { if (error.kind === 'key') throw error; skipped.push(`${name} (${clip(error.message, 120)})`); } if (found.length > at) found.splice(at, 0, `\n${{ people: 'PEOPLE AND RIGHTS', companies: 'COMPANIES', accounting: 'ACCOUNTING', running: 'DAILY RUNNING', sales: 'PRODUCTS AND STOCK' }[name]}`); }
  return `WHAT FIXED RULES FOUND${found.length ? `\n${found.join('\n')}` : '\nNothing that looks wrong.'}\n\nLOOKED AT: ${done.join(', ') || 'nothing'}.\nCOULD NOT BE CHECKED, say so: ${skipped.join('; ') || 'nothing, everything asked for was looked at'}.`;
}

// ------------------------------------------------------------ files for Odoo's own Import screen. Nothing is sent to Odoo here.
const cell = v => { v = String(v ?? ''); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
const table = rows => `\ufeff${rows.map(r => r.map(cell).join(',')).join('\r\n')}\r\n`;
async function importFile(a) {
  const model = trim(a.records), all = await fieldsOf(model), rows = [].concat(a.rows || []).map(r => ({ id: Math.floor(+r.id) || 0, values: [].concat(r.values || []).map(v => ({ field: trim(v.field), value: v.value })) })).filter(r => r.values.length);
  if (UNFILED.test(model)) return 'No file for this kind of record: rights, settings, booked entries and stock moves are too risky to change by file. Describe step by step what the user should change in Odoo, and where.';
  if (!rows.length) return 'There is nothing to put in a file.';
  if (rows.length > 500) return 'At most 500 records in one file. Make several.';
  if (new Set(rows.filter(r => r.id).map(r => r.id)).size !== rows.filter(r => r.id).length) return 'The same record is there twice. Put all its values in one row.';
  const names = [...new Set(rows.flatMap(r => r.values.map(v => v.field)))], bad = names.filter(n => !all[n] || all[n].readonly || all[n].store === false && !/^property_|^standard_price$/.test(n) || all[n].type === 'one2many' || n === 'id');
  if (bad.length) return `These fields can\u2019t be changed with a file: ${bad.join(', ')}. odoo_fields shows which can.`;
  const names2 = new Map(), resolve = async (f, v) => { // a name becomes the one record that has it
    v = trim(v); const k = `${f.relation}|${v}`;
    if (names2.has(k)) return names2.get(k);
    const hits = /^\d+$/.test(v) ? await find(f.relation, [['id', '=', +v]], ['display_name']) : await called(f.relation, v, 3);
    if (hits.length !== 1) throw new Refused(`\u201c${v}\u201d ${hits.length ? 'fits several records' : 'was not found'} (${f.string}). Use the id: ${hits.map(h => `${h.display_name} is ${h.id}`).join(', ') || `look it up in ${f.relation}`}.`);
    names2.set(k, hits[0]); return hits[0];
  };
  const value = async (f, v) => { // gives { file, words }
    const t = trim(v);
    if (f.type === 'boolean') { const yes = /^(true|yes|1|on)$/i.test(t); if (!yes && !/^(false|no|0|off|)$/i.test(t)) throw new Refused(`${f.string} is yes or no.`); return { file: yes ? '1' : '0', words: yes ? 'yes' : 'no' }; }
    if (!t) { if (f.required) throw new Refused(`${f.string} can\u2019t be empty.`); return { file: '', words: 'empty' }; }
    if (/^(integer|float|monetary)$/.test(f.type)) { if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Refused(`${f.string} has to be a plain number such as 1250.50.`); return { file: t, words: t }; }
    if (f.type === 'date' || f.type === 'datetime') { if (!/^\d{4}-\d\d-\d\d( \d\d:\d\d(:\d\d)?)?$/.test(t)) throw new Refused(`${f.string} has to be a date such as 2027-01-31.`); return { file: t, words: t }; }
    if (f.type === 'selection') { const s = f.selection.find(s => s[0] === t) || f.selection.find(s => s[1].toLowerCase() === t.toLowerCase()); if (!s) throw new Refused(`${f.string} is one of: ${f.selection.map(s => s[1]).join(', ')}.`); return { file: s[0], words: s[1] }; }
    if (f.type === 'many2one') { const r = await resolve(f, t); return { file: r.id, words: r.display_name }; }
    if (f.type === 'many2many') { const list = []; for (const x of t.split(/\s*;\s*/)) list.push(await resolve(f, x)); return { file: list.map(r => r.id).join(','), words: list.map(r => r.display_name).join('; ') }; }
    return { file: String(v), words: t };
  };
  const nice = new Map(), before = (v, f) => f.type === 'boolean' ? { file: v ? '1' : '0', words: v ? 'yes' : 'no' } : f.type === 'many2one' ? { file: v ? v[0] : '', words: v ? v[1] : 'empty' } : f.type === 'many2many' ? { file: v.join(','), words: v.map(i => nice.get(`${f.relation}|${i}`) || i).join('; ') || 'empty' } : f.type === 'selection' ? { file: v || '', words: f.selection.find(s => s[0] === v)?.[1] || 'empty' } : { file: v === false ? '' : v, words: v === false || v === '' ? 'empty' : String(v) };
  const heads = names.map(n => /many2(one|many)/.test(all[n].type) ? `${n}/.id` : n), old = rows.filter(r => r.id), fresh = rows.filter(r => !r.id), files = [], lines = [], stamp = new Date(Date.now()).toISOString().slice(0, 10), title = clip(trim(a.title).replace(/[\\/:*?"<>|\n\r]+/g, ' ').replace(/ +/g, ' '), 60) || model;
  if (fresh.length) {
    const must = Object.keys(all).filter(n => all[n].required && !all[n].readonly && all[n].store !== false && !names.includes(n)), given = must.length ? await call(model, 'default_get', { fields: must }, ['fields']).catch(() => ({})) : {}, lack = must.filter(n => given[n] === undefined || given[n] === false && all[n].type !== 'boolean');
    if (lack.length && names.length) lines.push(`Odoo may also ask for: ${lack.map(n => all[n].string).join(', ')}`);
    const out = [heads];
    for (const r of fresh) { const by = new Map(r.values.map(v => [v.field, v.value])), row = [], words = []; for (const n of names) { if (!by.has(n)) { row.push(''); continue; } const v = await value(all[n], by.get(n)); row.push(v.file); words.push(`${all[n].string}: ${v.words}`); } out.push(row); lines.push(`New: ${words.join(', ')}`); }
    files.push({ name: `${title} ${stamp}, new records.csv`, text: table(out) });
  }
  if (old.length) {
    const ids = old.map(r => r.id), now = new Map((await find(model, [['id', 'in', ids], ...(all.active ? [['active', 'in', [true, false]]] : [])], ['display_name', ...names], { limit: ids.length })).map(r => [r.id, r])), gone = ids.filter(i => !now.has(i));
    if (gone.length) return `These records don\u2019t exist or can\u2019t be seen: ${gone.join(', ')}.`;
    const ext = await call(model, 'get_external_id', { ids }, ['ids']), unnamed = old.filter(r => !ext[r.id]);
    if (unnamed.length) return `No file yet. ${unnamed.length} of ${old.length} records have no External ID, and without it Odoo would add them a second time instead of changing them: ${unnamed.slice(0, 8).map(r => now.get(r.id).display_name).join('; ')}. The user can give them one: in Odoo\u2019s list, tick these records, choose Action (the cog), Export, tick \u201cI want to update data (import-compatible export)\u201d, and press Export. That exported file isn\u2019t needed. Then ask again here.`;
    for (const n of names.filter(n => all[n].type === 'many2many')) { const list = [...new Set([...now.values()].flatMap(r => r[n]))]; if (list.length) for (const x of await find(all[n].relation, [['id', 'in', list]], ['display_name'])) nice.set(`${all[n].relation}|${x.id}`, x.display_name); }
    const out = [['id', ...heads]], back = [['id', ...heads]]; let same = 0;
    for (const r of old) {
      const was = now.get(r.id), by = new Map(r.values.map(v => [v.field, v.value])), row = [ext[r.id]], prior = [ext[r.id]], words = [];
      for (const n of names) { const b = before(was[n], all[n]), v = by.has(n) ? await value(all[n], by.get(n)) : b; row.push(v.file); prior.push(b.file); if (String(v.file) !== String(b.file)) words.push(`${all[n].string}: ${clip(b.words, 200)} becomes ${clip(v.words, 200)}`); }
      if (!words.length) { same++; continue; }
      out.push(row); back.push(prior); lines.push(`${was.display_name}: ${words.join(', ')}`);
    }
    if (out.length === 1 && !fresh.length) return 'Nothing would change: Odoo already has these values.';
    if (out.length > 1) files.push({ name: `${title} ${stamp}, new values.csv`, text: table(out) }, { name: `${title} ${stamp}, values from before.csv`, text: table(back) });
    if (same) lines.push(`${some(same, 'record already has', 'records already have')} these values and ${same === 1 ? 'is' : 'are'} left out`);
  }
  return { text: `The user now sees a card with every change and a button to save ${some(files, 'file')}. Nothing is changed in Odoo. Tell them briefly how to go on: open the list of these records in Odoo, choose the cog or Favorites, then Import records, upload the file, press Test, and Import only when the test is clean. ${files.length > 1 && old.length ? '\u201cValues from before\u201d is for going back; it can\u2019t remove new records. ' : ''}Accounts and taxes should be seen by an accountant first.`, files, title: `Files for Odoo: ${title}`, lines };
}
