// 瀏覽器端：畫面沿用 engine.js 的 render()，狀態由伺服器推送，動作送回伺服器執行。
let MAPS_BUSY = false, ROOM_MAP = null;   // 後台改了地圖（版本號不同）時，重新抓 /maps.json；ROOM_MAP＝房間目前的地圖代號
let SRVOFF = 0, ws, ROOM = null, SEATS = [], HOST = 0, STARTED = false, DRAW = null, LRULES = {};
const token = localStorage.wm_token || (localStorage.wm_token = Math.random().toString(36).slice(2) + Date.now().toString(36));
const tx = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify({ token, ...o }));
const rpc = (fn, ...args) => tx({ t: 'act', fn, args });
qty = Object.fromEntries(RK.map((r) => [r, 1]));

roll = () => rpc('roll'); pick = (to) => rpc('pick', to); stayYes = () => rpc('stayYes'); stayNo = () => rpc('stayNo'); forkBack = () => rpc('forkBack'); buyLand = () => rpc('buyLand'); buyout = () => rpc('buyout');
upgradeAt = (id) => rpc('upgradeAt', id); investAt = (id, amt) => rpc('investAt', id, amt); endTurn = () => rpc('endTurn'); flipAt = (k) => rpc('flipAt', k); cardOk = () => rpc('cardOk');
askPick = (k) => rpc('askPick', k); askSkip = () => rpc('askSkip');
allocOk = () => tx({ t: 'act', fn: 'allocOk', args: [], vals: alloc.vals });
trade = (r, s) => tx({ t: 'act', fn: 'trade', args: [r, s], q: qty[r] });
offerMake = (to, want, give, cash) => rpc('offerMake', to, want, give, cash); offerAccept = () => rpc('offerAccept');
offerDecline = () => rpc('offerDecline'); offerCancel = () => rpc('offerCancel');
sellStock = (r, n) => rpc('sellStock', r, n); sellEnough = (r) => rpc('sellEnough', r); sellLand = (id) => rpc('sellLand', id); aucBid = () => rpc('aucBid');
closeExtra = () => rpc('closeExtra'); lottoBuy = (ns) => rpc('lottoBuy', ns);
casinoOpen = () => rpc('casinoOpen'); casinoClose = () => rpc('casinoClose'); casinoBet = (k, c) => rpc('casinoBet', k, c);
casinoUndo = () => rpc('casinoUndo'); casinoClear = () => rpc('casinoClear'); casinoAgain = () => rpc('casinoAgain');
confirmNeed = () => rpc('confirmNeed'); cancelNeed = () => rpc('cancelNeed');

const setRule = (k, v) => tx({ t: 'rules', rules: { ...LRULES, [k]: v } });
function applyState(s) {
  ({ stayAsk, fk, P, owner, lv, inv, chg, winner, base, tollMod, landMod, traded, ask, alloc, sf, deck, upUsed, upIds, flipUsed, justBought, lastCard, stock, extraOn, turn, phase, left, dice, rollSeq, first, choices, busy, logs, need, co, sfx, sfxSeq, mfx, mfxSeq, auc, offer, offerN, hist, shist, cardShow, RULES, kl, kc, pot, aidPot, chest, skull, roundNo, lotto, lottoUsed, landSeq, casino } = s);
  applyLocale();   // 台灣地名版：依伺服器的規則切換地名
}
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => tx({ t: 'hello' });
  ws.onclose = () => { const e = $('#st'); if (e) e.textContent = '連線中斷，重新連線中…'; setTimeout(connect, 1500); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'err') return alert(m.msg);
    if (m.t === 'notice') return toast(m.msg);
    if (m.t === 'none') { ROOM = null; STARTED = false; DRAW = null; return view(); }
    DRAW = m.draw || null;
    if (m.map) ROOM_MAP = m.map;
    if (m.mver !== undefined && m.mver !== MAP.extraVer && !MAPS_BUSY) {   // 管理者在後台新增／修改／開關了地圖：抓最新的地圖資料，重畫畫面
      MAPS_BUSY = true;
      fetch('/maps.json').then((r) => r.json()).then((ex) => {
        MAP.setExtra(ex); MAPS_BUSY = false;
        if (ROOM_MAP && MAP.id !== ROOM_MAP && MAP.ALL.some((d) => d.id === ROOM_MAP)) { MAP.use(ROOM_MAP); relayout(); const bd = $('#bd'); if (bd) bd.innerHTML = ''; }
        view();
      }).catch(() => { MAPS_BUSY = false; });
    }
    if (m.map && MAP.id !== m.map && MAP.ALL.some((d) => d.id === m.map)) { MAP.use(m.map); relayout(); const bd = $('#bd'); if (bd) bd.innerHTML = ''; }   // 房間選的地圖（換地圖後重畫棋盤）
    if (m.walks) MAP.setWalk(m.walks);   // 有走路動畫的棋子與設定，以伺服器 img 資料夾為準
    if (m.pics && MAP.PIC_NAMES.length !== m.pics) MAP.setPicCount(m.pics);   // 棋子圖片張數以伺服器 img 資料夾為準
    if (m.now) SRVOFF = m.now - Date.now();   // 伺服器與本機的時間差（拍賣倒數用）
    ROOM = m.code; SEATS = m.seats; HOST = m.host; ME = m.you; STARTED = m.started; LRULES = m.rules || {};
    NAMES = m.seats.map((s) => s.name); AWAY = m.seats.map((s) => !!s.away); PIC = m.seats.map((s) => s.pic);
    C = m.seats.map((s) => MAP.PALETTE[s.color].c);
    if (m.s) applyState(m.s);
    view();
  };
}
function lobbyHtml() {
  if (!ROOM) {
    return `<div class="box"><b>輸入你的 ID</b><br><input type="text" id="nm" maxlength="8" placeholder="5 個中文字，或 8 個英數字" value="${localStorage.wm_none ? '' : (localStorage.wm_name || '')}" ${localStorage.wm_none ? 'disabled' : ''}>
      <label style="white-space:nowrap"><input type="checkbox" id="nmNone" ${localStorage.wm_none ? 'checked' : ''} onchange="$('#nm').disabled=this.checked"> (無)</label>
      <div style="font-size:12px;margin-top:3px">ID 限 5 個中文字，或 8 個英文字母／數字。選「(無)」就沿用你所選棋子的名稱。</div>
      <div style="margin-top:8px"><button class="big" onclick="mk('create')">開房間</button></div>
      <hr><input type="text" id="cd" maxlength="4" size="6" placeholder="房號"> <button onclick="mk('join')">加入房間</button></div>`;
  }
  const rows = [0, 1, 2, 3].map((i) => {
    const s = SEATS[i];
    return `<div class="seat">${s ? `<span class="sw2" style="background:${MAP.PALETTE[s.color].c}"></span><img src="/img/p${s.pic}.png?v=${MAP.PIC_VER}" alt="">` : ''}<span>${i + 1}. ${s ? `${i === HOST ? '👑 ' : ''}<b>${esc(s.name)}</b>${s.ai && !/^AI/.test(s.name) ? '（AI）' : ''}${i === ME ? '（你）' : ''}${s.online ? '' : '（離線）'}` : '<span style="opacity:.5">空位</span>'}</span></div>`;
  }).join('');
  const picker = `<div class="box"><b>選擇你的棋子</b>（不可與其他玩家重複）<div class="pk">${MAP.PIC_NAMES.map((n, k) => {
    const by = SEATS.findIndex((s) => s.pic === k), mine = by === ME, taken = by >= 0 && !mine;
    return `<button class="pkb${mine ? ' sel' : ''}" ${taken ? 'disabled' : ''} title="${n}${taken ? '（' + esc(SEATS[by].name) + ' 使用中）' : ''}" onclick="tx({t:'pic',i:${k}})"><img src="/img/p${k}.png?v=${MAP.PIC_VER}" alt="${n}"></button>`;
  }).join('')}</div></div>`;
  const cpick = `<div class="box"><b>選擇你的代表色</b>（不可與其他玩家重複）<div class="cp">${MAP.PALETTE.map((p, k) => {
    const by = SEATS.findIndex((s) => s.color === k), mine = by === ME, taken = by >= 0 && !mine;
    return `<button class="cb${mine ? ' sel' : ''}" ${taken ? 'disabled' : ''} style="background:${p.c};color:${ink(p.c)}" title="${p.n}${taken ? '（' + esc(SEATS[by].name) + ' 使用中）' : ''}" onclick="tx({t:'color',i:${k}})">${mine ? '✓' : p.n}</button>`;
  }).join('')}</div><div style="font-size:12px;margin-top:4px">進遊戲後行動順序仍是隨機排序，代表色不變。</div></div>`;
  const full = SEATS.length === 4, isHost = ME === HOST;
  const ctl = isHost
    ? `<button onclick="tx({t:'ai'})" ${full ? 'disabled' : ''}>加入 1 個 AI</button><button onclick="tx({t:'aipro'})" ${full ? 'disabled' : ''}>加入高階 AI</button><button onclick="tx({t:'fillai'})" ${full ? 'disabled' : ''}>補滿 AI</button><button onclick="tx({t:'rmai'})">移除 AI</button><br>
       <button class="big" onclick="tx({t:'start'})" ${full ? '' : 'disabled'}>開始遊戲</button>${full ? '' : '<div style="font-size:12px">需滿 4 人才能開始，不足的位置可用 AI 補滿</div>'}`
    : '<div class="hint">等待房主開始遊戲…</div>';
  const curMap = (MAP.ALL.find((d) => d.id === MAP.id) || {}).name || '';
  const mapBox = `<details class="box" ${MAP_OPEN ? 'open' : ''} ontoggle="MAP_OPEN=this.open"><summary style="cursor:pointer"><b>地圖：${curMap}</b>${isHost ? '（房主選擇；點此展開／收起）' : '（由房主決定；點此展開查看）'}</summary>`
    + MAP.LIST.map((d) => `<label style="display:flex;gap:8px;align-items:flex-start;margin-top:4px"><input type="radio" name="mp" ${MAP.id === d.id ? 'checked' : ''} ${isHost ? '' : 'disabled'} onchange="tx({t:'map',id:'${d.id}'})"> <span style="flex:1;min-width:0"><b>${d.name}</b><div style="font-size:12px">${d.desc}</div></span>${mapShape(d)}</label>`).join('') + `</details>`;
  const winSel = `<select ${isHost ? '' : 'disabled'} onchange="setRule('win',+this.value)">${WIN_CHOICES.map((v) => `<option value="${v}" ${(+LRULES.win || WIN_CHOICES[0]) === v ? 'selected' : ''}>${v.toLocaleString()}${v === WIN_CHOICES[0] ? '（預設）' : ''}</option>`).join('')}</select>`;
  const cashSel = `<select ${isHost ? '' : 'disabled'} onchange="setRule('cash',+this.value)">${CASH_CHOICES.map((v) => `<option value="${v}" ${(+LRULES.cash || START_CASH) === v ? 'selected' : ''}>${v.toLocaleString()}${v === START_CASH ? '（預設）' : ''}</option>`).join('')}</select>`;
  const cashWinBox = `<div class="box"><div style="display:flex;gap:16px;flex-wrap:wrap"><label><b>起始金額</b><br>${cashSel}</label><label><b>獲勝條件</b><br>${winSel}</label></div><div style="font-size:12px;margin-top:4px">${isHost ? '房主決定' : '由房主決定'}。起始金額＝每位玩家開局的現金；獲勝＝經過或停在起點時，總資產達到該數額。</div></div>`;
  const nRules = RULE_DEFS.filter((d) => LRULES[d.k]).length;
  const rulesBox = `<details class="box" ${RULES_OPEN ? 'open' : ''} ontoggle="RULES_OPEN=this.open"><summary style="cursor:pointer"><b>特殊規則</b>（已開啟 ${nRules} 項）${isHost ? '（房主可勾選；點此展開／收起）' : '（由房主決定；點此展開查看）'}</summary>`
    + [...new Set(RULE_DEFS.map((d) => d.grp))].map((g) => `<div style="margin-top:6px;font-weight:700;font-size:12px;opacity:.7">${g}</div>`
      + RULE_DEFS.filter((d) => d.grp === g).map((d) => {
        const dis = !isHost || (d.need && !LRULES[d.need]);
        return `<label><input type="checkbox" ${LRULES[d.k] ? 'checked' : ''} ${dis ? 'disabled' : ''} onchange="setRule('${d.k}',this.checked)"> <b>${d.name}</b></label><div style="font-size:12px;margin:0 0 4px 22px">${d.desc}</div>`;
      }).join('')).join('') + `</details>`;
  // 最右欄：四個座位的棋子大圖（自己與其他玩家都看得到；空位顯示問號），隨玩家換棋子／換色即時更新
  const pcards = [0, 1, 2, 3].map((i) => {
    const s = SEATS[i];
    if (!s) return `<div class="pcard empty"><div class="pimg">?</div><div class="pn">空位</div><div class="pt"></div></div>`;
    const col = MAP.PALETTE[s.color].c, tags = [i === HOST ? '👑 房主' : '', i === ME ? '你' : '', s.ai ? (s.pro ? '高階AI' : 'AI') : '', s.online ? '' : '離線'].filter(Boolean);
    return `<div class="pcard${i === ME ? ' me' : ''}" style="border-color:${col}">${lobWalk(s.pic)}<div class="pn"><span class="sw2" style="background:${col}"></span><b>${esc(s.name)}</b></div><div class="pcn">棋子：${esc(MAP.PIC_NAMES[s.pic] || '')}</div><div class="pt">${tags.map((t) => `<i>${t}</i>`).join('')}</div></div>`;
  }).join('');
  const pieces = `<div class="lobp"><div class="box"><b>玩家棋子</b> <button onclick="toggleLobAnim()" title="只影響你自己的畫面">預覽：${LOB_ANIM ? '動態' : '靜態'}（點此切換）</button><div class="pgrid">${pcards}</div></div></div>`;
  // 左欄：房號、座位、選代表色與棋子、開始／離開；中欄：特殊規則；右欄：玩家棋子大圖（寬螢幕並排，不必往下捲才選得到角色；窄螢幕自動換行）
  return `<div class="lobwrap"><div class="lobl"><div class="box">房號<div class="code">${ROOM}</div><div style="font-size:12px">把房號給朋友，他們輸入 ID 與房號即可加入</div></div>${rows}${cpick}${picker}<div class="box">${ctl}</div><button onclick="tx({t:'leave'})">離開房間</button></div><div class="lobr">${mapBox}${cashWinBox}${rulesBox}</div>${pieces}</div>`;
}
const NAME_OK = (n) => /^[\u4e00-\u9fff]{1,5}$/.test(n) || /^[A-Za-z0-9]{1,8}$/.test(n);   // 和伺服器同一條規則
// 房間內的棋子預覽：有走路動畫的棋子播放走路（精靈圖，和遊戲裡同一份設定與位置算法）；沒有就顯示靜態圖
let LOB_ANIM = !localStorage.wm_still;   // 房間內棋子預覽：動態（走路動畫）／靜態圖，只影響自己的畫面，會記住
function toggleLobAnim() { LOB_ANIM = !LOB_ANIM; if (LOB_ANIM) localStorage.removeItem('wm_still'); else localStorage.wm_still = '1'; $('#lobby').innerHTML = lobbyHtml(); }
function lobWalk(pic) {
  const W = MAP.WALK && MAP.WALK[pic], alt = MAP.PIC_NAMES[pic] || '';
  const still = `<img src="/img/p${pic}.png?v=${MAP.PIC_VER}" alt="${alt}">`;
  if (!W || !LOB_ANIM || (typeof WALK_OFF !== 'undefined' && WALK_OFF)) return still;
  const sw = W.sw || W.w, sh = W.sh || W.h, ox = W.ox || 0, oy = W.oy || 0;
  const x0 = Math.min(0, ox), y0 = Math.min(0, oy), x1 = Math.max(sw, ox + W.w), y1 = Math.max(sh, oy + W.h), rows = Math.ceil(W.n / W.cols);
  return `<svg class="lobwk" data-pic="${pic}" viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${alt}"><svg class="lwc" x="${ox}" y="${oy}" width="${W.w}" height="${W.h}" viewBox="0 0 ${W.w} ${W.h}"><image href="/img/w${pic}.png?v=${MAP.PIC_VER}" width="${W.cols * W.w}" height="${rows * W.h}"/></svg></svg>`;
}
function lobWalkTick(now) {
  document.querySelectorAll('.lobwk').forEach((el) => {
    const W = MAP.WALK && MAP.WALK[+el.dataset.pic]; if (!W) return;
    const f = Math.floor(now * W.fps / 1000) % W.n, c = el.firstElementChild;
    if (el._f !== f) { el._f = f; c.setAttribute('viewBox', `${f % W.cols * W.w} ${Math.floor(f / W.cols) * W.h} ${W.w} ${W.h}`); }
  });
  requestAnimationFrame(lobWalkTick);
}
requestAnimationFrame(lobWalkTick);
function mk(t) {
  const none = $('#nmNone').checked, name = none ? '' : $('#nm').value.trim();
  if (!none && !name) return alert('請輸入 ID，或勾選「(無)」');
  if (!none && !NAME_OK(name)) return alert('ID 只能是 1～5 個中文字，或 1～8 個英文字母／數字（也可以選「(無)」沿用棋子名稱）');
  if (none) localStorage.wm_none = '1'; else { localStorage.removeItem('wm_none'); localStorage.wm_name = name; }
  tx({ t, name, code: t === 'join' ? $('#cd').value : undefined });
}
function toast(msg) {
  let e = $('#toast'); if (!e) { e = document.createElement('div'); e.id = 'toast'; document.body.appendChild(e); }
  e.textContent = msg; e.style.display = 'block'; clearTimeout(e._t); e._t = setTimeout(() => (e.style.display = 'none'), 4500);
}
const doForce = () => confirm('確定要強制關閉遊戲，讓所有人回到組隊房間嗎？') && tx({ t: 'forceclose' });
const doDraw = () => confirm('要發起平局投票嗎？所有真人玩家過半數（含剛好一半）同意即平局，並回到組隊房間。') && tx({ t: 'drawstart' });
const doLeave = () => confirm('要暫時離開嗎？離開期間由 AI 代為操作，你隨時可以回來按「接手操作」繼續玩。') && tx({ t: 'leave' });
const away = () => !!(SEATS[ME] && SEATS[ME].away);
const casinoBtn = () => (typeof RULES !== 'undefined' && RULES && RULES.casino && phase !== 'over' && P[ME] && P[ME].alive && !away() && ME !== turn)
  ? (casino && casino.users[ME] ? '<button onclick="CS_MIN=false;casinoRender()">🎰 賭場</button>' : '<button onclick="casinoOpen()">🎰 開啟賭場</button>') : '';
function topButtons() {
  if (away()) return '<button class="big" onclick="tx({t:\'resume\'})">關閉 AI，接手操作</button>' + (ME === HOST ? '<button class="danger" onclick="doForce()">強制關閉</button>' : '');
  return casinoBtn() + (ME === HOST ? '<button class="danger" onclick="doForce()">強制關閉</button>' : '') +
    (phase !== 'over' ? `<button onclick="doDraw()" ${DRAW ? 'disabled' : ''}>發起平局</button>` : '') +
    '<button onclick="doLeave()">離開</button>';
}
function voteHtml() {
  const d = DRAW; if (!d) return '';
  const head = `<b>${esc(d.by)} 發起了平局投票</b><p>需要 ${d.need} 位真人同意（共 ${d.humans} 位真人）。已同意 ${d.yes.length}、已反對 ${d.no.length}，${d.left} 秒後逾時取消。</p>`;
  const body = d.mine ? `<p class="hint">你已投「${d.mine === 'yes' ? '同意' : '不同意'}」，等待其他玩家…</p>`
    : SEATS[ME] && !SEATS[ME].ai && !SEATS[ME].away ? '<button class="big" onclick="tx({t:\'drawvote\',yes:true})">同意平局</button><button onclick="tx({t:\'drawvote\',yes:false})">不同意</button>' : '';
  return `<div class="md" style="z-index:8"><div class="box">${head}${body}</div></div>`;
}
function view() {
  const inGame = STARTED && typeof P !== 'undefined' && P;
  $('#lobby').style.display = inGame ? 'none' : 'block';
  $('#game').style.display = inGame ? 'block' : 'none';
  if (!inGame) { clearTokens(); $('#vt').innerHTML = ''; $('#lobby').innerHTML = lobbyHtml(); return; }
  $('#tb').innerHTML = topButtons(); $('#vt').innerHTML = voteHtml();
  const mine = turn === ME && !away();
  const inOffer = offer && (ME === offer.to || ME === offer.from) && !away();   // 交易進行中：只有交易雙方能在彈窗上操作
  document.querySelectorAll('.wrap').forEach((e) => e.classList.toggle('wait', offer || auc ? true : !mine));
  const modalMine = need ? need.who === ME && !away() : mine;   // 賣股票補差額的視窗：只有需要付款的人能操作（拍賣得標者不一定是回合玩家）
  document.querySelectorAll('#md').forEach((e) => e.classList.toggle('wait', auc ? false : offer ? !inOffer : !modalMine));   // 拍賣：所有人都能在彈窗上按競標
  $('#st').innerHTML = `房號 ${ROOM}｜你是 <b style="color:${C[ME]}">${pn(ME)}</b>｜` +
    (phase === 'over' ? '遊戲結束 ' + (ME === HOST ? '<button onclick="tx({t:\'rematch\'})">回到大廳再來一局</button>' : '')
      : away() ? '<b class="hint">你已暫時離開，AI 正在代打。準備好了就按右邊的「關閉 AI，接手操作」</b>'
      : mine ? '<b class="hint">輪到你了</b>' : `等待 <b style="color:${C[turn]}">${pnA(turn)}</b> 操作…`);
  render();
}
setInterval(() => { if (typeof auc !== 'undefined' && auc) aucTimer(); casinoTimer(); }, 200);
connect();

let RULES_OPEN = false, MAP_OPEN = false;   // 大廳的地圖選項平常收起，自己展開後重畫也保持展開（只影響自己的畫面）

// 大廳選地圖時的小地圖形狀預覽（只畫格子位置，不含文字）
function mapShape(d) {
  const B = d.bounds, u = 12, g = 2, w = (B.x1 - B.x0 + 1) * u, h = (B.y1 - B.y0 + 1) * u;
  const col = { start: '#ff9f1a', stock: '#8a96a8', gem: '#d6457f', lotto: '#e6b800', rest: '#9b8fd0', fate: '#3fa9a0', company: '#2f7f6f' };
  const r = d.shape.map((t) => `<rect x="${(t.x - B.x0) * u}" y="${(B.y1 - t.y) * u}" width="${u - g}" height="${u - g}" rx="2" fill="${col[t.type] || '#999'}"/>`).join('');
  return `<svg viewBox="-1 -1 ${w + 2} ${h + 2}" style="flex:none;width:${Math.min(84, w * 2)}px;height:auto;max-height:84px" aria-hidden="true">${r}</svg>`;
}
