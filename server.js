const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const rd = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const SRC_FILES = ['engine.js', 'ai.js'];   // 每開一局新遊戲就重新讀檔：改了 engine.js／ai.js／map.js 不必重啟伺服器（map.js 另外在 mapSrc() 前面注入自訂地圖）

// ---------- 後台：自訂地圖與「哪些地圖開放」的儲存（data/maps.json）----------
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const STORE_FILE = path.join(DATA_DIR, 'maps.json');
let STORE = { custom: {}, hidden: [], ver: 1 };   // custom：{ 代號: 編輯器格式的地圖資料 }；hidden：被關閉（玩家選不到）的地圖代號；ver：每次變動 +1，用來通知瀏覽器重新抓地圖
try { const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')); STORE = { custom: j.custom || {}, hidden: Array.isArray(j.hidden) ? j.hidden : [], ver: (j.ver | 0) || 1 }; } catch (e) { /* 第一次執行：沒有檔案 */ }
const saveStore = () => { const tmp = STORE_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(STORE)); fs.renameSync(tmp, STORE_FILE); };
const extraJson = () => JSON.stringify({ custom: STORE.custom, hidden: STORE.hidden, ver: STORE.ver });
const mapSrc = () => 'var __MAPS_EXTRA=' + extraJson() + ';\n' + rd('map.js');   // 瀏覽器與每一局遊戲拿到的 map.js 都會帶著目前的自訂地圖
let MCTX = { ver: -1, ctx: null };   // 專門用來問地圖資訊的引擎（版本號變了才重建）
const mapCtx = () => { if (MCTX.ver !== STORE.ver || !MCTX.ctx) { const c = vm.createContext({}); vm.runInContext('var window=this;', c); vm.runInContext(mapSrc(), c); MCTX = { ver: STORE.ver, ctx: c }; } return MCTX.ctx; };
const mapEval = (expr, arg) => { const c = mapCtx(); c.__a = JSON.stringify(arg === undefined ? null : arg); return JSON.parse(vm.runInContext('JSON.stringify(' + expr + ')', c)); };
// 後台密碼：環境變數 ADMIN_PASSWORD，沒有的話第一次啟動會自動產生一組存在 data/admin-password.txt
const PW_FILE = path.join(DATA_DIR, 'admin-password.txt');
let ADMIN_PW = process.env.ADMIN_PASSWORD || '';
if (!ADMIN_PW) {
  try { ADMIN_PW = fs.readFileSync(PW_FILE, 'utf8').trim(); } catch (e) { /* 還沒有 */ }
  if (!ADMIN_PW) { ADMIN_PW = crypto.randomBytes(6).toString('base64url'); fs.writeFileSync(PW_FILE, ADMIN_PW + '\n'); console.log('已產生管理後台密碼：' + ADMIN_PW + '（存在 ' + PW_FILE + '，登入網址 /admin）'); }
}
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest();
const SESS = new Map(), FAILS = new Map();   // 登入狀態 token → 到期時間；IP → 失敗紀錄
const COLOR_COUNT = 8;
// 棋子圖片張數：數 img 資料夾裡連續的 p0.png、p1.png、p2.png…（放進幾張就有幾張，沒有上限；換圖後不必重啟伺服器，每 5 秒重數一次）
let PICS = { n: 0, at: 0 };
const picCount = () => {
  if (Date.now() - PICS.at > 5000) { let n = 0; while (fs.existsSync(path.join(__dirname, 'img', 'p' + n + '.png'))) n++; PICS = { n, at: Date.now() }; }
  return PICS.n;
};
// 走路動畫：img 資料夾裡成對的 w<編號>.png（精靈圖）＋ w<編號>.json（設定），同樣每 5 秒重掃一次；回傳 { 編號: 設定 }
let WALKS = { o: {}, at: 0 };
const walkCfg = () => {
  if (Date.now() - WALKS.at > 5000) {
    const o = {}, dir = path.join(__dirname, 'img');
    try {
      for (const f of fs.readdirSync(dir)) {
        const m = f.match(/^w(\d+)\.json$/);
        if (!m || !fs.existsSync(path.join(dir, 'w' + m[1] + '.png'))) continue;
        try { o[m[1]] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { /* 設定檔壞掉就略過這個棋子 */ }
      }
    } catch (e) { /* 沒有 img 資料夾 */ }
    WALKS = { o, at: Date.now() };
  }
  return WALKS.o;
};
// 圖片每次都從磁碟讀取（換圖後不必重啟伺服器），並用 ETag 讓瀏覽器每次先確認有沒有更新
// 讀圖檔（kind：p＝棋子圖、w＝走路動畫精靈圖），附 ETag
const img = (n, kind = 'p') => { const b = fs.readFileSync(path.join(__dirname, 'img', kind + n + '.png')); return { b, tag: '"' + require('crypto').createHash('md5').update(b).digest('hex') + '"' }; };
const PAGES = { '/': ['index.html', 'text/html'], '/engine.js': ['engine.js', 'text/javascript'], '/online.js': ['online.js', 'text/javascript'] };
const SNAP = 'JSON.stringify({stayAsk,fk,P,owner,lv,inv,chg,winner,base,tollMod,landMod,traded,ask,alloc,sf,deck,upUsed,upIds,flipUsed,justBought,lastCard,stock,extraOn,turn,phase,left,dice,rollSeq,first,choices,busy,logs,need,co,sfx,sfxSeq,mfx,mfxSeq,auc,offer,offerN,hist,shist,cardShow,RULES,kl,kc,pot,aidPot,chest,skull,roundNo,lotto,lottoUsed,landSeq,casino})';
const NONE = JSON.stringify({ t: 'none' });
// 特殊規則：每項獨立開關；「彩池寶箱」必須搭配「土地稅與彩池」
const WIN_CHOICES = [200000, 300000, 400000, 500000];
const CASH_CHOICES = [10000, 20000, 30000, 40000];
const RULE_KEYS = ['tw', 'div', 'aid', 'imp', 'kline', 'tax', 'chest', 'skull', 'casino', 'invest'];
const cleanRules = (x) => { const o = {}; RULE_KEYS.forEach((k) => (o[k] = !!(x && x[k]))); if (!o.tax) { o.chest = false; o.aid = false; } o.win = WIN_CHOICES.includes(+(x && x.win)) ? +x.win : WIN_CHOICES[0]; o.cash = CASH_CHOICES.includes(+(x && x.cash)) ? +x.cash : 40000;   // 起始現金：房主可選，預設 40000
    return o; };   // 獲勝總資產：房主可選，預設 200000
const rooms = {}, byToken = {};
process.on('uncaughtException', (e) => console.error(e));

// 每個房間一個獨立的遊戲引擎（與瀏覽器共用 map.js / engine.js）
function newEngine(mapId) {
  const safeTimeout = (f, ms) => setTimeout(() => { try { f(); } catch (e) { console.error(e); } }, ms);
  const ctx = vm.createContext({ setTimeout: safeTimeout, document: { querySelector: () => ({}) }, __MAPID: mapId });   // __MAPID：這一局用哪張地圖（map.js 讀取）
  vm.runInContext('var window=this;', ctx);
  [mapSrc(), ...SRC_FILES.map(rd)].forEach((s) => vm.runInContext(s, ctx));
  vm.runInContext('render=function(){};', ctx);
  return ctx;
}
const ev = (r, code) => vm.runInContext(code, r.ctx);
// 可選地圖清單（直接從 map.js 讀，新增地圖不必改這裡）
// 棋子本名（讀 map.js 的 PIC_NAMES，和瀏覽器同一份）；玩家 ID 選「(無)」時，名字就是目前選的棋子名稱
let PICNAMES = null;
function picName(k) {
  if (!PICNAMES) { const c = vm.createContext({}); vm.runInContext('var window=this;', c); vm.runInContext(rd('map.js'), c); PICNAMES = JSON.parse(vm.runInContext('JSON.stringify(MAP.PIC_NAMES)', c)); }
  return PICNAMES[k] || '棋子 ' + (k + 1);
}
// ID 規則：1～5 個中文字，或 1～8 個英文字母／數字（空字串＝選「(無)」，沿用棋子名稱）
const validName = (n) => /^[\u4e00-\u9fff]{1,5}$/.test(n) || /^[A-Za-z0-9]{1,8}$/.test(n);
const mapList = () => mapEval('MAP.LIST');   // 開放中的地圖（被後台關閉的不會出現）
const defaultMap = () => { const l = mapList(); return (l.find((x) => x.id === 'classic') || l[0] || { id: 'classic' }).id; };

function send(ws, o) { if (ws && ws.readyState === 1) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); }
function broadcast(r) {
  const seats = r.seats.map((s) => ({ name: s.name, ai: s.ai, pro: !!s.pro, pic: s.pic, color: s.color, away: !!s.away, online: s.ai || !!s.ws }));
  r.seats.forEach((s, i) => send(s.ws, { t: 'state', now: Date.now(), map: r.mapId, code: r.code, started: r.started, rules: cleanRules(r.rules), mver: STORE.ver, pics: picCount(), walks: walkCfg(), seats, host: r.seats.indexOf(r.host), you: i, s: r.snap, draw: drawInfo(r, s) }));
}
function notice(r, msg) { r.seats.forEach((s) => send(s.ws, { t: 'notice', msg })); }

// 平局投票：只有「在場的真人」（非 AI、非暫時離開）可投票，同意數 ≥ 真人數的一半（過半數，含剛好一半）即成立
const humans = (r) => r.seats.filter((s) => !s.ai && !s.away);
const drawNeed = (r) => Math.ceil(humans(r).length / 2);
function drawInfo(r, me) {
  const d = r.draw; if (!d) return null;
  const idx = (tokens) => tokens.map((t) => r.seats.findIndex((x) => x.token === t)).filter((i) => i >= 0);
  return { by: d.byName, yes: idx(d.yes), no: idx(d.no), need: drawNeed(r), humans: humans(r).length,
    mine: !me.ai && d.yes.includes(me.token) ? 'yes' : d.no.includes(me.token) ? 'no' : null, left: Math.max(0, Math.ceil((d.exp - Date.now()) / 1000)) };
}
// 回到組隊房間（保留座位；暫時離開的狀態一併解除）
function toLobby(r, msg) {
  r.seats.forEach((x) => { x.away = false; });
  r.started = false; r.ctx = null; r.snap = null; r.raw = ''; r.draw = null;
  broadcast(r); notice(r, msg);
}
function tallyDraw(r) {
  const d = r.draw; if (!d || !r.started) return;
  const toks = humans(r).map((s) => s.token);
  d.yes = d.yes.filter((t) => toks.includes(t)); d.no = d.no.filter((t) => toks.includes(t));
  const need = drawNeed(r);
  if (d.yes.length >= need) return toLobby(r, '平局投票通過，本局以平局結束，回到組隊房間');
  if (toks.length - d.no.length < need) { r.draw = null; r.drawCool = Date.now() + 20000; notice(r, '平局投票未通過'); }
}
function sync(r, force) {
  const raw = ev(r, SNAP);
  if (raw === r.raw && !force) return;
  r.raw = raw;
  const s = JSON.parse(raw);
  s.deck = s.deck.map((d) => (d.by < 0 ? { c: -1, by: -1 } : d)); // 未翻開的牌不外洩
  r.snap = s;
  broadcast(r);
}
// 棋子圖片：座位之間不可重複，新座位隨機分配一個沒人用的
function freePic(r) {
  const free = [...Array(picCount()).keys()].filter((k) => !r.seats.some((s) => s.pic === k));
  return free.length ? free[Math.random() * free.length | 0] : 0;
}
function freeColor(r) {
  for (let k = 0; k < COLOR_COUNT; k++) if (!r.seats.some((s) => s.color === k)) return k;
  return 0;
}
function addAI(r, pro) {
  const pic = freePic(r);   // AI 的名字直接用棋子名稱；高階 AI 在後面加「S」（棋子不會重複，所以名字也不會重複）
  r.seats.push({ name: picName(pic) + (pro ? 'S' : ''), ai: true, pro: !!pro, token: null, ws: null, off: 0, pic, color: freeColor(r) });
}
function drop(ws) {
  const r = ws.room, s = ws.me; if (!r) return;
  ws.room = ws.me = null;
  if (!r.started && s !== r.host) { r.seats.splice(r.seats.indexOf(s), 1); delete byToken[s.token]; }
  else { s.ws = null; s.off = Date.now(); }
  broadcast(r);
}
function leave(ws) {
  const r = ws.room, s = ws.me; if (!r) return;
  if (!r.started && s === r.host) {
    for (const x of r.seats) if (x.ws) { x.ws.room = x.ws.me = null; send(x.ws, NONE); }
    r.seats.forEach((x) => delete byToken[x.token]); delete rooms[r.code]; return;
  }
  if (!r.started) { delete byToken[s.token]; drop(ws); send(ws, NONE); return; }
  // 遊戲進行中「離開」＝暫時離開：座位保留，由 AI 代為操作；玩家隨時可按「接手操作」(resume) 或重新連線後接手
  s.away = true; s.awayAt = Date.now();
  if (r.ctx) { try { ev(r, 'casinoClose(' + r.seats.indexOf(s) + ')'); } catch (e) { console.error(e); } }   // 暫時離開：賭場關閉並退回賭注
  notice(r, s.name + ' 暫時離開，由 AI 代打');
  tallyDraw(r); broadcast(r);
}

function handle(ws, m) {
  const err = (msg) => send(ws, { t: 'err', msg });
  const tok = typeof m.token === 'string' ? m.token.slice(0, 40) : '';
  if (!tok) return;
  if (m.t === 'hello') {
    const r = rooms[byToken[tok]], s = r && r.seats.find((x) => x.token === tok);
    if (!s) return send(ws, NONE);
    if (s.ws && s.ws !== ws) { s.ws.room = s.ws.me = null; }
    s.ws = ws; s.off = 0; ws.room = r; ws.me = s;
    return r.started ? sync(r, true) : broadcast(r);
  }
  if (m.t === 'create' || m.t === 'join') {
    if (ws.room) return;
    const nm = String(m.name || '').trim();   // '' ＝ 選「(無)」
    if (nm && !validName(nm)) return err('ID 只能是 1～5 個中文字，或 1～8 個英文字母／數字（也可以選「(無)」沿用棋子名稱）');
    let r;
    if (m.t === 'create') {
      let code; do { code = String(1000 + (Math.random() * 9000 | 0)); } while (rooms[code]);
      r = rooms[code] = { code, seats: [], started: false, mapId: defaultMap(), lastAI: 0, raw: '', snap: null, ctx: null, empty: 0 };
    } else {
      r = rooms[String(m.code || '').trim()];
      if (!r) return err('找不到房間');
      if (r.started) return err('遊戲已經開始');
      if (r.seats.length >= 4) return err('房間已滿');
      if (nm && r.seats.some((s) => s.name === nm)) return err('這個 ID 已有人使用，請換一個');
    }
    const pic0 = freePic(r), s = { name: nm || picName(pic0), nm, ai: false, token: tok, ws, off: 0, pic: pic0, color: freeColor(r) };
    if (m.t === 'create') r.host = s;
    r.seats.push(s); byToken[tok] = r.code; ws.room = r; ws.me = s;
    return broadcast(r);
  }
  const r = ws.room, me = ws.me; if (!r) return;
  const host = me === r.host;
  switch (m.t) {
    case 'ai': if (host && !r.started && r.seats.length < 4) addAI(r); break;
    case 'aipro': if (host && !r.started && r.seats.length < 4) addAI(r, true); break;
    case 'fillai': if (host && !r.started) while (r.seats.length < 4) addAI(r); break;
    case 'pic': {
      const k = m.i;
      if (r.started) return;
      if (!Number.isInteger(k) || k < 0 || k >= picCount()) return;
      if (r.seats.some((x) => x !== me && x.pic === k)) return err('這個棋子已被其他玩家選走了');
      me.pic = k; if (!me.nm && !me.ai) me.name = picName(k); break;   // 選「(無)」的玩家，名字跟著棋子走
    }
    case 'color': {
      const k = m.i;
      if (r.started) return;
      if (!Number.isInteger(k) || k < 0 || k >= COLOR_COUNT) return;
      if (r.seats.some((x) => x !== me && x.color === k)) return err('這個顏色已被其他玩家選走了');
      me.color = k; break;
    }
    case 'map': if (host && !r.started && typeof m.id === 'string' && mapList().some((x) => x.id === m.id)) r.mapId = m.id; break;
    case 'rules': if (host && !r.started) r.rules = cleanRules(m.rules); break;
    case 'resume':
      if (!r.started || !me.away) return;
      me.away = false; r.lastAI = Date.now() + 1200;   // 給玩家一點反應時間，避免 AI 搶著出手
      notice(r, me.name + ' 回來了，已接手操作');
      break;
    case 'rmai': if (host && !r.started) { for (let i = r.seats.length - 1; i >= 0; i--) if (r.seats[i].ai) { r.seats.splice(i, 1); break; } } break;
    case 'start':
      if (!host || r.started) return;
      if (r.seats.length < 4) return err('需要滿 4 人才能開始（可用 AI 補滿）');
      r.seats.sort(() => Math.random() - 0.5); // 隨機決定順序
      r.ctx = newEngine(r.mapId); r.ctx.__n = JSON.stringify(r.seats.map((x) => x.name)); r.ctx.__p = JSON.stringify(r.seats.map((x) => !!x.pro)); r.ctx.__r = JSON.stringify(cleanRules(r.rules)); ev(r, 'RULES=JSON.parse(__r);PRO=JSON.parse(__p);NAMES=JSON.parse(__n);np=4;reset();'); // 紀錄裡用玩家 ID
      r.started = true; r.lastAI = Date.now();
      return sync(r, true);
    case 'rematch':
      if (host && r.started && ev(r, 'phase') === 'over') { r.seats.forEach((x) => { x.away = false; }); r.started = false; r.ctx = null; r.snap = null; r.raw = ''; r.draw = null; }
      break;
    case 'forceclose':
      if (!host || !r.started) return;
      return toLobby(r, '房主已強制關閉遊戲，回到組隊房間');
    case 'drawstart':
      if (!r.started || me.away || ev(r, 'phase') === 'over' || r.draw) return;
      if (r.drawCool && Date.now() < r.drawCool) return err('平局投票剛被否決，請稍後再發起');
      r.draw = { byName: me.name, yes: [me.token], no: [], exp: Date.now() + 60000 };
      tallyDraw(r); if (r.draw) notice(r, me.name + ' 發起了平局投票');
      break;
    case 'drawvote':
      if (!r.started || me.away || !r.draw || r.draw.yes.includes(me.token) || r.draw.no.includes(me.token)) return;
      (m.yes ? r.draw.yes : r.draw.no).push(me.token);
      tallyDraw(r);
      break;
    case 'leave': return leave(ws);
    case 'act':
      if (!r.started || me.away || typeof m.fn !== 'string') return;
      r.ctx.__j = JSON.stringify([m.fn, m.args, { vals: m.vals, q: m.q, who: r.seats.indexOf(me) }]); // 誰能操作由 safeAct 依座位判斷
      try { ev(r, 'safeAct(...JSON.parse(__j))'); } catch (e) { console.error(e); }
      return sync(r);
  }
  broadcast(r);
}

// ---------- 後台（/admin）：登入、地圖清單、開放／關閉、儲存／刪除自訂地圖 ----------
const jsonOut = (s, code, obj, extra) => { s.writeHead(code, { 'Content-Type': 'application/json;charset=utf-8', 'Cache-Control': 'no-store', ...(extra || {}) }); s.end(JSON.stringify(obj)); };
const getCookie = (q, k) => { const m = ('; ' + (q.headers.cookie || '')).match(new RegExp('; ' + k + '=([^;]*)')); return m ? m[1] : ''; };
const isAdmin = (q) => { const t = getCookie(q, 'adm'), e = SESS.get(t); if (!e || e < Date.now()) { SESS.delete(t); return false; } return true; };
const readJson = (q, cb) => {
  let n = 0; const b = [];
  q.on('data', (c) => { n += c.length; if (n > 1e6) q.destroy(); else b.push(c); });
  q.on('end', () => { let o = null; try { o = JSON.parse(Buffer.concat(b).toString('utf8')); } catch (e) { /* 壞掉的 JSON */ } cb(o); });
};
const clientIp = (q) => String(q.headers['x-forwarded-for'] || q.socket.remoteAddress || '').split(',')[0].trim();
const busyMaps = () => new Set(Object.values(rooms).filter((r) => r.started).map((r) => r.mapId));   // 進行中的遊戲正在用的地圖：不能改、不能刪（會讓畫面對不上）
function afterMapChange() {   // 存檔後：版本號 +1、還在組隊的房間若選到已關閉／刪除的地圖就換成預設地圖，並通知所有人更新
  STORE.ver++; saveStore();
  const ok = new Set(mapList().map((x) => x.id)), dm = defaultMap();
  for (const r of Object.values(rooms)) { if (!r.started && !ok.has(r.mapId)) r.mapId = dm; try { broadcast(r); } catch (e) { console.error(e); } }
}
function adminApi(q, s, url) {
  const post = q.method === 'POST';
  if (post && !String(q.headers['content-type'] || '').includes('application/json')) return jsonOut(s, 415, { err: '格式不正確' });
  if (url === '/admin/api/login' && post) {
    const ip = clientIp(q), f = FAILS.get(ip) || { n: 0, t: 0 }, fresh = Date.now() - f.t < 600000;
    if (fresh && f.n >= 5) return jsonOut(s, 429, { err: '嘗試次數太多，請 10 分鐘後再試' });
    return readJson(q, (b) => {
      const ok = b && typeof b.password === 'string' && crypto.timingSafeEqual(sha(b.password), sha(ADMIN_PW));
      if (!ok) { FAILS.set(ip, { n: (fresh ? f.n : 0) + 1, t: Date.now() }); return jsonOut(s, 401, { err: '密碼不正確' }); }
      FAILS.delete(ip);
      const tok = crypto.randomBytes(24).toString('hex'); SESS.set(tok, Date.now() + 8 * 3600e3);
      jsonOut(s, 200, { ok: true }, { 'Set-Cookie': 'adm=' + tok + '; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=28800' });
    });
  }
  if (!isAdmin(q)) return jsonOut(s, 401, { err: '請先登入' });
  if (url === '/admin/api/me') return jsonOut(s, 200, { ok: true });
  if (url === '/admin/api/logout' && post) { SESS.delete(getCookie(q, 'adm')); return jsonOut(s, 200, { ok: true }, { 'Set-Cookie': 'adm=; Path=/admin; HttpOnly; Max-Age=0' }); }
  if (url === '/admin/api/maps') {
    const maps = mapEval('MAP.ALL.map(d => ({ id: d.id, name: d.name, desc: d.desc, custom: d.custom, hidden: d.hidden, tiles: d.shape.length }))');
    return jsonOut(s, 200, { maps, busy: [...busyMaps()] });
  }
  if (url === '/admin/api/map') {
    const id = new URL(q.url, 'http://x').searchParams.get('id') || '', d = mapEval('MAP.exportDef(JSON.parse(__a))', id);
    return d ? jsonOut(s, 200, d) : jsonOut(s, 404, { err: '找不到這張地圖' });
  }
  if (!post) return jsonOut(s, 404, { err: 'not found' });
  return readJson(q, (b) => {
    if (!b || typeof b !== 'object') return jsonOut(s, 400, { err: '資料格式不正確' });
    if (url === '/admin/api/toggle') {
      const all = mapEval('MAP.ALL.map(d => d.id)'), id = String(b.id || '');
      if (!all.includes(id)) return jsonOut(s, 404, { err: '找不到這張地圖' });
      const hidden = new Set(STORE.hidden); if (b.enabled) hidden.delete(id); else hidden.add(id);
      if (all.every((x) => hidden.has(x))) return jsonOut(s, 400, { err: '至少要保留一張開放的地圖' });
      STORE.hidden = [...hidden].filter((x) => all.includes(x));
      afterMapChange(); return jsonOut(s, 200, { ok: true });
    }
    if (url === '/admin/api/save') {
      const def = b.def, id = def && String(def.id || '');
      if (!def || typeof def !== 'object') return jsonOut(s, 400, { err: '資料格式不正確' });
      const exists = Object.prototype.hasOwnProperty.call(STORE.custom, id);
      if (b.isNew && (exists || mapEval('MAP.ALL.some(d => d.id === JSON.parse(__a))', id))) return jsonOut(s, 409, { err: '這個地圖代號已經有人用了，請換一個' });
      if (!b.isNew && !exists) return jsonOut(s, 404, { err: '找不到要修改的自訂地圖' });
      if (b.isNew && Object.keys(STORE.custom).length >= 30) return jsonOut(s, 400, { err: '自訂地圖最多 30 張' });
      if (!b.isNew && busyMaps().has(id)) return jsonOut(s, 409, { err: '有進行中的遊戲正在使用這張地圖，請等遊戲結束再修改' });
      const c = mapEval('MAP.check(JSON.parse(__a))', def);
      if (c.errors.length) return jsonOut(s, 400, { err: '地圖有問題，還不能儲存', errors: c.errors });
      STORE.custom[id] = c.clean;
      afterMapChange(); return jsonOut(s, 200, { ok: true, id, warnings: c.warnings });
    }
    if (url === '/admin/api/delete') {
      const id = String(b.id || '');
      if (!Object.prototype.hasOwnProperty.call(STORE.custom, id)) return jsonOut(s, 404, { err: '只能刪除自訂地圖' });
      if (busyMaps().has(id)) return jsonOut(s, 409, { err: '有進行中的遊戲正在使用這張地圖，請等遊戲結束再刪除' });
      delete STORE.custom[id]; STORE.hidden = STORE.hidden.filter((x) => x !== id);
      afterMapChange(); return jsonOut(s, 200, { ok: true });
    }
    jsonOut(s, 404, { err: 'not found' });
  });
}

const srv = http.createServer((q, s) => {
  const url = q.url.split('?')[0], im = url.match(/^\/img\/([pw])(\d+)\.png$/);
  if (url === '/map.js') { s.writeHead(200, { 'Content-Type': 'text/javascript;charset=utf-8', 'Cache-Control': 'no-cache' }); return s.end(mapSrc()); }   // 帶著目前自訂地圖的 map.js
  if (url === '/maps.json') return jsonOut(s, 200, JSON.parse(extraJson()));   // 瀏覽器發現地圖有變動時重新抓這個
  if (url === '/admin' || url === '/admin/') { s.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }); return s.end(rd('admin.html')); }
  if (url.startsWith('/admin/api/')) return adminApi(q, s, url);
  if (im && (im[1] === 'w' || +im[2] < picCount())) {
    let f; try { f = img(+im[2], im[1]); } catch (e) { s.writeHead(404); return s.end('not found'); }
    if (q.headers['if-none-match'] === f.tag) { s.writeHead(304, { ETag: f.tag, 'Cache-Control': 'no-cache' }); return s.end(); }
    s.writeHead(200, { 'Content-Type': 'image/png', ETag: f.tag, 'Cache-Control': 'no-cache' }); return s.end(f.b);
  }
  const sm = url.match(/^\/sound\/([\w.-]+\.mp3)$/);   // 音效檔（支援 Range，Safari 播放需要）
  if (sm) {
    const fp = path.join(__dirname, 'sound', sm[1]);
    fs.stat(fp, (err, st) => {
      if (err || !st.isFile()) { s.writeHead(404); return s.end(); }
      const hd = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400' }, rg = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range || '');
      if (rg && (rg[1] !== '' || rg[2] !== '')) {
        const a = rg[1] === '' ? st.size - +rg[2] : +rg[1], b = rg[1] === '' || rg[2] === '' ? st.size - 1 : Math.min(+rg[2], st.size - 1);
        if (!(a >= 0 && a <= b && a < st.size)) { s.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return s.end(); }
        s.writeHead(206, { ...hd, 'Content-Range': 'bytes ' + a + '-' + b + '/' + st.size, 'Content-Length': b - a + 1 });
        return fs.createReadStream(fp, { start: a, end: b }).pipe(s);
      }
      s.writeHead(200, { ...hd, 'Content-Length': st.size });
      fs.createReadStream(fp).pipe(s);
    });
    return;
  }
  const p = PAGES[url];
  if (!p) { s.writeHead(404); return s.end('not found'); }
  s.writeHead(200, { 'Content-Type': p[1] + ';charset=utf-8' }); s.end(rd(p[0]));
});
const wss = new WebSocketServer({ server: srv });
wss.on('connection', (ws) => {
  ws.on('message', (raw) => { let m; try { m = JSON.parse(raw); } catch { return; } try { handle(ws, m); } catch (e) { console.error(e); } });
  ws.on('close', () => drop(ws));
});
setInterval(() => wss.clients.forEach((c) => c.ping()), 25000);

// 每 150ms：AI 出手、同步狀態、清理空房間
setInterval(() => {
  const now = Date.now();
  for (const r of Object.values(rooms)) {
    const online = r.seats.some((s) => s.ws);
    r.empty = online ? 0 : r.empty || now;
    if (r.empty && now - r.empty > 3600000) { r.seats.forEach((s) => delete byToken[s.token]); delete rooms[r.code]; continue; }
    if (!r.started) continue;
    if (r.draw && now > r.draw.exp) { r.draw = null; notice(r, '平局投票逾時，已取消'); broadcast(r); }
    try {
      if (now - r.lastAI > 800) {
        r.lastAI = now;
        const os = r.seats[+ev(r, 'offer?offer.to:-1')];   // 被提出交易的是 AI／暫離／離線的玩家：由 AI 代為回應
        if (os && (os.ai || os.away || (!os.ws && now - os.off > 20000))) ev(r, os.ai ? 'aiRespond(true)' : 'aiRespond()');
        if (ev(r, '!!auc')) r.seats.forEach((x, k) => { if (x.ai || x.away || (!x.ws && now - x.off > 20000)) ev(r, `aiAuction(${k})`); });   // 拍賣中：AI／代打座位自己決定要不要競標
        const s = r.seats[+ev(r, '(need && need.who >= 0) ? need.who : turn')];   // 湊錢中：由需要付款的座位處理（拍賣得標者不一定是回合玩家）
        if (s && (s.ai || s.away || (!s.ws && now - s.off > 20000))) ev(r, 'aiStep()'); // AI 座位、暫時離開、或離線超過 20 秒：由 AI 代打
      }
      ev(r, 'aucTick()');   // 拍賣：時間到就結算這一時段
      ev(r, 'casinoTick()');   // 賭場：下注時間到就開骰結算
      sync(r);
    } catch (e) { console.error(e); }
  }
}, 150);

const PORT = process.env.PORT || 3000;
srv.listen(PORT, () => console.log('世界大富翁連線版：http://localhost:' + PORT));
