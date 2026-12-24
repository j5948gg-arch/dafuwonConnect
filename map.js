// 世界大富翁：地圖（可選擇）與走位規則。瀏覽器與 Node 皆可使用。
// 座標 (x,y)：x 向右、y 向上。每張地圖定義在 DEFS：tiles（第一格必須是起點）、links（相鄰格子的座標配對）、tris（三角岔路，可省略）、
// bounds（格子座標的範圍，畫面用來置中）。（panels 欄位已不使用：股價圖與持有數改放在畫面右下角的資訊區，可切換。）
(function () {
  const REGIONS = {
    africa:  { name: '非洲',   color: '#f3dfb5' },
    oceania: { name: '大洋洲', color: '#cde6fb' },
    asia:    { name: '亞洲',   color: '#f6c9c9' },
    america: { name: '美洲',   color: '#cfeccf' },
    europe:  { name: '歐洲',   color: '#e0d4f5' },
  };
  const GEMS = {
    ruby:     { name: '紅寶石', color: '#e0314b' },
    sapphire: { name: '藍寶石', color: '#2f5fd0' },
    emerald:  { name: '綠寶石', color: '#1fa971' },
    topaz:    { name: '黃寶石', color: '#f2c200' }, // 非地名，之後有用處
  };
  // 地價 ≤2000、末位 0 或 50、且每格不重複；過路費 = 地價的 10%
  const L = (name, x, y, region, price) => ({ name, x, y, type: 'land', region, price, toll: Math.round(price / 10) });
  const S = (x, y) => ({ name: '股市', x, y, type: 'stock' });
  const G = (gem, x, y, region) => ({ name: GEMS[gem].name, x, y, type: 'gem', gem, region: null }); // 所有寶石格的標籤一律顯示「特殊」
  const BL = (name, x, y, icon, sub) => ({ name, x, y, type: 'blank', icon, sub });   // 空格（之後再加特殊玩法）：目前踩到沒有任何效果
  const FATE = (x, y) => ({ name: '命運', x, y, type: 'fate', icon: '🔮', sub: '隨機發生牌效果' });   // 命運格：停下就從 49 張牌隨機發生一張的效果（不翻牌、可重複；規則見 engine.js 的 fate()）
  // ======== 公司系統：四間公司（規則見 engine.js 的「公司」區）========
  // metric＝收費依據：flips 累積翻牌數／houses 持有土地的房屋等級總數／lands 持有土地數量／stocks 股票總市值（不含自家股票）
  // 想換公司名稱、圖示、收費單價，只改這張表；地圖上用 CO(代號,x,y) 放公司格。
  const COMPANIES = {
    JEW: { code: 'JEW', name: '白林珠寶', stock: '白林股', icon: '💎', color: '#c2417c', metric: 'flips', rate: 300, rule: '每張翻牌 300 元' },
    HOU: { code: 'HOU', name: '宏韋房屋', stock: '宏韋股', icon: '🏠', color: '#d9772b', metric: 'houses', rate: 200, rule: '每級房屋 200 元（E=1 … S=6）' },
    LAN: { code: 'LAN', name: '萬鎮建設', stock: '萬鎮股', icon: '🏗️', color: '#2f7f6f', metric: 'lands', rate: 500, rule: '每塊土地 500 元' },
    SEC: { code: 'SEC', name: '明睿證券', stock: '明睿股', icon: '🏦', color: '#3b5fb5', metric: 'stocks', rate: 0.05, rule: '股票總市值 5%（不含自家股票）' },
  };
  const CO = (key, x, y) => ({ name: COMPANIES[key].name, x, y, type: 'company', co: key, icon: COMPANIES[key].icon, sub: '公司' });   // 公司格：停下要付營業費給公司
  const START = (x, y) => ({ name: '起點', x, y, type: 'start' });
  const LOT = (x, y) => ({ name: '樂透', x, y, type: 'lotto', icon: '🎟️', sub: '每號 500 元' });   // 樂透格：停下可選號（規則見 engine.js 的樂透區）
  const REST = (x, y) => ({ name: '休', x, y, type: 'rest', icon: '💤', sub: '停留免收過路費' });  // 休息格：停在這格期間，自己的土地別人踩到免付過路費

  // ======== 地圖一：經典（27 格） ========
  const RING = [
    L('印度', -3, 3, 'asia', 1400), L('中國', -2, 3, 'asia', 1650), L('日本', -1, 3, 'asia', 1900),
    S(0, 3),
    L('澳洲', 1, 3, 'oceania', 1800), L('斐濟', 2, 3, 'oceania', 1550), L('帛琉', 3, 3, 'oceania', 1700),
    G('topaz', 3, 2, null), L('紐西蘭', 3, 1, 'oceania', 1550),
    L('義大利', 3, -1, 'europe', 1500), G('emerald', 3, -2, 'europe'), L('德國', 3, -3, 'europe', 1750),
    L('法國', 2, -3, 'europe', 1600), L('英國', 1, -3, 'europe', 1850),
    S(0, -3),
    L('美國', -1, -3, 'america', 2000), L('墨西哥', -2, -3, 'america', 1350), L('巴西', -3, -3, 'america', 1300),
    G('sapphire', -3, -2, 'america'), L('加拿大', -3, -1, 'america', 1450),
    L('泰國', -3, 1, 'asia', 1950), G('ruby', -3, 2, 'asia'),
  ];
  const CENTER = [
    L('南非', -2, 0, 'africa', 1250), L('奈及利亞', -1, 0, 'africa', 1400),
    START(0, 0),
    L('埃及', 1, 0, 'africa', 1800), L('肯亞', 2, 0, 'africa', 1450),
  ];
  const CLASSIC = {
    id: 'classic', name: '經典', desc: '27 格：外圈加一條中線，兩端是三角岔路', bounds: { x0: -3, x1: 3, y0: -3, y1: 3 }, panels: 'center',
    tiles: [CENTER[2], ...RING, ...CENTER.filter((t) => t.type !== 'start')],
    links: [
      ...RING.map((t, i) => [t.x, t.y, RING[(i + 1) % RING.length].x, RING[(i + 1) % RING.length].y]),
      ...CENTER.slice(1).map((t, i) => [CENTER[i].x, CENTER[i].y, t.x, t.y]),
      // 中線兩端各接到外圈的兩個岔路點
      [-2, 0, -3, 1], [-2, 0, -3, -1], [2, 0, 3, 1], [2, 0, 3, -1],
    ],
    // 兩個「三角岔路」：(南非,泰國,加拿大) 與 (肯亞,紐西蘭,義大利)。每個三角形的格子各有一條對外的「主幹」。
    //  - 從主幹進入某格：可選往另外兩格之一。
    //  - 從三角形內的另一格進入：視為已選定方向，只能走這格的主幹（不能再轉向第三格）。
    tris: [['南非', '泰國', '加拿大'], ['肯亞', '紐西蘭', '義大利']],
  };

  // ======== 地圖二：愛心（29 格） ========
  // 9×9 方格圖（欄 0~8、列 0~8，列 0 在最上面；程式內 y = 8 − 列）。
  //   外圈 24 格：沿愛心輪廓繞一圈（起點在上方凹口）；中線 5 格：由起點一路連到下方的股市。
  //   起點與股市各有三個方向（外圈兩側＋中線），走到那裡要選方向。樂透、休：見 engine.js 的規則說明。
  const hy = (row) => 8 - row;
  const H_ = (col, row) => [col, hy(row)];
  const HEART_RING = [
    L('帛琉', 3, hy(1), 'oceania', 1700), L('紐西蘭', 2, hy(0), 'oceania', 1550), L('斐濟', 1, hy(1), 'oceania', 1550),
    G('ruby', 1, hy(2), null), L('澳洲', 0, hy(2), 'oceania', 1800),
    LOT(0, hy(3)), L('埃及', 0, hy(4), 'africa', 1800),
    G('emerald', 1, hy(5), null), L('肯亞', 1, hy(6), 'africa', 1450),
    L('奈及利亞', 2, hy(7), 'africa', 1400), L('南非', 3, hy(8), 'africa', 1250),
    S(4, hy(8)),
    L('美國', 5, hy(8), 'america', 2000), L('墨西哥', 6, hy(7), 'america', 1350), L('加拿大', 7, hy(6), 'america', 1450),
    G('topaz', 7, hy(5), null), L('巴西', 8, hy(4), 'america', 1300),
    LOT(8, hy(3)), L('泰國', 8, hy(2), 'asia', 1950),
    G('sapphire', 7, hy(2), null), L('印度', 7, hy(1), 'asia', 1400),
    L('日本', 6, hy(0), 'asia', 1900), L('中國', 5, hy(1), 'asia', 1650),
  ];
  const HEART_MID = [
    L('英國', 4, hy(3), 'europe', 1850), L('法國', 4, hy(4), 'europe', 1600), REST(4, hy(5)),
    L('德國', 4, hy(6), 'europe', 1750), L('義大利', 4, hy(7), 'europe', 1500),
  ];
  const HEART_START = START(4, hy(2));
  // 順序：起點 → 外圈（由帛琉起順時針…依上面列的順序，最後回到中國再接起點）→ 中線
  const HEART_LOOP = [HEART_START, ...HEART_RING];   // 外圈首尾相接成環：…中國 → 起點 → 帛琉 → 紐西蘭…
  const HEART = {
    id: 'heart', name: '愛心', desc: '29 格：愛心外圈＋中線；起點與股市各有三岔口；含樂透（1–49 號共用、每 10 輪開獎）與休（停留時己地免過路費）', bounds: { x0: 0, x1: 8, y0: 0, y1: 8 }, panels: 'heart',
    tiles: [HEART_START, ...HEART_RING, ...HEART_MID],
    links: [
      ...HEART_LOOP.map((t, i) => [t.x, t.y, HEART_LOOP[(i + 1) % HEART_LOOP.length].x, HEART_LOOP[(i + 1) % HEART_LOOP.length].y]),
      [4, hy(2), 4, hy(3)], ...HEART_MID.slice(1).map((t, i) => [HEART_MID[i].x, HEART_MID[i].y, t.x, t.y]), [4, hy(7), 4, hy(8)],   // 中線：起點 → 英國 → 法國 → 休 → 德國 → 義大利 → 股市
    ],
    tris: [],
  };

  // ======== 地圖三：箭矢（29 格） ========
  // 8×7 方格圖（欄 0~7、列 0~6，列 0 在最上面；程式內 y = 6 − 列）。起點在中間，連出左右兩個迴圈：
  //   左邊是箭尾（12 格含起點、含休），右邊是箭頭（18 格含起點、含股市與兩個樂透）。起點有四個方向（走到那裡要選方向）。
  const ay = (row) => 6 - row;
  const AR_START = START(3, ay(3));
  const AR_TAIL = [   // 箭尾：起點 → 帛琉 → 紐西蘭 → 寶石 → 斐濟 → 澳洲 → 休（在第 1 欄） → 美國 → 墨西哥 → 寶石 → 巴西 → 加拿大 → 回起點
    L('帛琉', 2, ay(2), 'oceania', 1700), L('紐西蘭', 2, ay(1), 'oceania', 1550), G('ruby', 1, ay(1), null),
    L('斐濟', 0, ay(1), 'oceania', 1550), L('澳洲', 0, ay(2), 'oceania', 1800),
    REST(1, ay(3)),   // 休往右挪一格，與帛琉、澳洲、加拿大、美國相連（見下方 links）
    L('美國', 0, ay(4), 'america', 2000), L('墨西哥', 0, ay(5), 'america', 1350), G('sapphire', 1, ay(5), null),
    L('巴西', 2, ay(5), 'america', 1300), L('加拿大', 2, ay(4), 'america', 1450),
  ];
  const AR_HEAD = [   // 箭頭：起點 → 中國 → 日本 → 寶石 → 印度 → 泰國 → 樂透 → 英國 → 法國 → 股市 → 德國 → 義大利 → 樂透 → 南非 → 埃及 → 寶石 → 肯亞 → 奈及利亞 → 回起點
    L('中國', 4, ay(2), 'asia', 1650), L('日本', 4, ay(1), 'asia', 1900), G('emerald', 5, ay(1), null),
    L('印度', 5, ay(0), 'asia', 1400), L('泰國', 6, ay(0), 'asia', 1950), LOT(7, ay(0)),
    L('英國', 7, ay(1), 'europe', 1850), L('法國', 7, ay(2), 'europe', 1600),
    S(6, ay(3)),
    L('德國', 7, ay(4), 'europe', 1750), L('義大利', 7, ay(5), 'europe', 1500), LOT(7, ay(6)),
    L('南非', 6, ay(6), 'africa', 1250), L('埃及', 5, ay(6), 'africa', 1800), G('topaz', 5, ay(5), null),
    L('肯亞', 4, ay(5), 'africa', 1450), L('奈及利亞', 4, ay(4), 'africa', 1400),
  ];
  const loopLinks = (a) => a.map((t, i) => [t.x, t.y, a[(i + 1) % a.length].x, a[(i + 1) % a.length].y]);
  const ARROW = {
    id: 'arrow', name: '箭矢', desc: '29 格：起點在中間，左邊是箭尾、右邊是箭頭，兩個迴圈相連；起點有四個方向，含兩個樂透、休、股市', bounds: { x0: 0, x1: 7, y0: 0, y1: 6 }, panels: 'center',
    tiles: [AR_START, ...AR_TAIL, ...AR_HEAD],
    links: [...loopLinks([AR_START, ...AR_TAIL]), ...loopLinks([AR_START, ...AR_HEAD]),
      [1, ay(3), 2, ay(2)], [1, ay(3), 2, ay(4)],   // 休 ↔ 帛琉、加拿大（休 ↔ 澳洲、美國 已在外圈順序裡）
      [7, ay(2), 7, ay(4)],                          // 法國 ↔ 德國（另外保留各自與股市的連線）
    ],
    tris: [],
  };

  // ======== 地圖四：子彈（30 格） ========
  // 7×7 方格圖（欄 0~6、列 0~6，列 0 在最上面；程式內 y = 6 − 列）。上下對稱，有「上、下兩個起點」。
  //   左半：外弧（奈及利亞→肯亞→寶石→命運→寶石→中國→日本）＋中線（起點→美國→墨西哥→休→加拿大→巴西→起點）圍成左迴圈。
  //   上、下兩條橫線各貫穿到右邊角落：奈及利亞→起點→埃及→南非→斐濟→寶石（上）、日本→起點→印度→泰國→英國→寶石（下）。
  //   右半（彈頭）：上角寶石→紐西蘭→帛琉→澳洲→樂透（尖端），下角寶石→義大利→德國→法國→樂透；中間橫線：休→股市→樂透。
  //   命運格：停下時從 49 張牌隨機發生一張的效果（顯示圖卡、確認後執行；規則見 engine.js 的 fate()）。
  const uy = (row) => 6 - row;
  const BU_START = START(2, uy(0));            // 上方起點（編號 0：玩家出生點）
  const BU_TILES = [
    L('奈及利亞', 1, uy(0), 'africa', 1400), BU_START, L('埃及', 3, uy(0), 'africa', 1800), L('南非', 4, uy(0), 'africa', 1250), L('斐濟', 5, uy(0), 'oceania', 1550), G('ruby', 6, uy(0), null),
    L('肯亞', 0, uy(1), 'africa', 1450), L('美國', 2, uy(1), 'america', 2000), L('紐西蘭', 6, uy(1), 'oceania', 1550),
    G('emerald', 0, uy(2), null), L('墨西哥', 2, uy(2), 'america', 1350), L('澳洲', 5, uy(2), 'oceania', 1800), L('帛琉', 6, uy(2), 'oceania', 1700),
    FATE(0, uy(3)), REST(2, uy(3)), S(3, uy(3)), LOT(4, uy(3)),
    G('sapphire', 0, uy(4), null), L('加拿大', 2, uy(4), 'america', 1450), L('法國', 5, uy(4), 'europe', 1600), L('德國', 6, uy(4), 'europe', 1750),
    L('中國', 0, uy(5), 'asia', 1650), L('巴西', 2, uy(5), 'america', 1300), L('義大利', 6, uy(5), 'europe', 1500),
    L('日本', 1, uy(6), 'asia', 1900), START(2, uy(6)), L('印度', 3, uy(6), 'asia', 1400), L('泰國', 4, uy(6), 'asia', 1950), L('英國', 5, uy(6), 'europe', 1850), G('topaz', 6, uy(6), null),
  ];
  const BULLET = {
    id: 'bullet', name: '子彈', desc: '30 格：上下各一個起點，左邊是外弧加中線的迴圈，右邊是彈頭（尖端是樂透）；含樂透、休、股市與命運（隨機發生牌效果）', bounds: { x0: 0, x1: 6, y0: 0, y1: 6 }, panels: 'center',
    tiles: [BU_START, ...BU_TILES.filter((t) => t !== BU_START)],   // 第一格必須是起點
    links: [
      // 上、下兩條橫線（一路連到右邊的角落寶石）
      ...[1, 2, 3, 4, 5].map((x) => [x, uy(0), x + 1, uy(0)]),
      ...[1, 2, 3, 4, 5].map((x) => [x, uy(6), x + 1, uy(6)]),
      // 中線（第 2 欄）：上起點 → 美國 → 墨西哥 → 休 → 加拿大 → 巴西 → 下起點
      ...[0, 1, 2, 3, 4, 5].map((r) => [2, uy(r), 2, uy(r + 1)]),
      // 中間橫線：休 → 股市 → 樂透
      [2, uy(3), 3, uy(3)], [3, uy(3), 4, uy(3)],
      // 左外弧：奈及利亞 → 肯亞 → 寶石 → 命運 → 寶石 → 中國 → 日本
      [1, uy(0), 0, uy(1)], [0, uy(1), 0, uy(2)], [0, uy(2), 0, uy(3)], [0, uy(3), 0, uy(4)], [0, uy(4), 0, uy(5)], [0, uy(5), 1, uy(6)],
      // 右上彈頭：寶石 → 紐西蘭 → 帛琉 → 澳洲 → 樂透
      [6, uy(0), 6, uy(1)], [6, uy(1), 6, uy(2)], [6, uy(2), 5, uy(2)], [5, uy(2), 4, uy(3)],
      // 右下彈頭：寶石 → 義大利 → 德國 → 法國 → 樂透
      [6, uy(6), 6, uy(5)], [6, uy(5), 6, uy(4)], [6, uy(4), 5, uy(4)], [5, uy(4), 4, uy(3)],
    ],
    tris: [],
  };

  // ======== 地圖五：蝴蝶（33 格） ========
  // 7×9 方格圖（欄 0~6、列 0~8，列 0 在最上面；程式內 y = 8 − 列）。起點在第 3 列正中央，只有一個起點。
  //   上半是左右兩個大翅膀：外框＝上緣（寶石→南非→奈及利亞→股市→澳洲→紐西蘭→寶石）＋左右兩側＋第 3 列橫線（樂透→美國→墨西哥→起點→巴西→加拿大→命運）；
  //     中間一條直線（起點→休→股市）把外框分成左右兩個翅膀；股市在上緣中間的凹口，斜接奈及利亞與澳洲。
  //   下半是一個 14 格的環（下翅膀）：起點下方的休接出左右兩邊，往外繞過泰國／印度／寶石／中國／命運／日本，到底部股市，再由英國／樂透／義大利／寶石／德國／法國回到休。
  //   特殊格各兩個：股市、休、樂透、命運；樂透共用同一個彩池，命運停下時隨機發生一張牌的效果（見 engine.js）。
  //   排列（第 0~8 列）：
  //     寶石 南非 奈及利亞 ·    澳洲 紐西蘭 寶石
  //     埃及 ·    ·       股市  ·    ·     帛琉
  //     肯亞 ·    ·       休    ·    ·     斐濟
  //     樂透 美國 墨西哥   起點  巴西 加拿大 命運
  //     ·    ·    ·       休    ·    ·     ·
  //     ·    印度 泰國     ·    法國 德國   ·
  //     ·    寶石 ·       ·    ·    寶石   ·
  //     ·    中國 命運     ·    樂透 義大利 ·
  //     ·    ·    日本     股市  英國 ·     ·
  const fy = (row) => 8 - row;
  const BF_START = START(3, fy(3));
  const BF_TILES = [
    G('ruby', 0, fy(0), null), L('南非', 1, fy(0), 'africa', 1250), L('奈及利亞', 2, fy(0), 'africa', 1400), L('澳洲', 4, fy(0), 'oceania', 1800), L('紐西蘭', 5, fy(0), 'oceania', 1550), G('emerald', 6, fy(0), null),
    L('埃及', 0, fy(1), 'africa', 1800), S(3, fy(1)), L('帛琉', 6, fy(1), 'oceania', 1700),
    L('肯亞', 0, fy(2), 'africa', 1450), REST(3, fy(2)), L('斐濟', 6, fy(2), 'oceania', 1550),
    LOT(0, fy(3)), L('美國', 1, fy(3), 'america', 2000), L('墨西哥', 2, fy(3), 'america', 1350), L('巴西', 4, fy(3), 'america', 1300), L('加拿大', 5, fy(3), 'america', 1450), FATE(6, fy(3)),
    REST(3, fy(4)),
    L('印度', 1, fy(5), 'asia', 1400), L('泰國', 2, fy(5), 'asia', 1950), L('法國', 4, fy(5), 'europe', 1600), L('德國', 5, fy(5), 'europe', 1750),
    G('sapphire', 1, fy(6), null), G('topaz', 5, fy(6), null),
    L('中國', 1, fy(7), 'asia', 1650), FATE(2, fy(7)), LOT(4, fy(7)), L('義大利', 5, fy(7), 'europe', 1500),
    L('日本', 2, fy(8), 'asia', 1900), S(3, fy(8)), L('英國', 4, fy(8), 'europe', 1850),
  ];
  const rowLinks = (pts) => pts.slice(1).map((p, i) => [pts[i][0], fy(pts[i][1]), p[0], fy(p[1])]);   // 依序把 (欄, 列) 一格接一格
  const BUTTERFLY = {
    id: 'butterfly', name: '蝴蝶', desc: '33 格：上半是左右兩個大翅膀（共用中間一條直線），下半是一個環；只有一個起點，股市、休、樂透、命運各兩個', bounds: { x0: 0, x1: 6, y0: 0, y1: 8 }, panels: 'center',
    tiles: [BF_START, ...BF_TILES],
    links: [
      // 上半外框：左上寶石 → 南非 → 奈及利亞 → 股市 → 澳洲 → 紐西蘭 → 右上寶石 → 帛琉 → 斐濟 → 命運 → 加拿大 → 巴西 → 起點 → 墨西哥 → 美國 → 樂透 → 肯亞 → 埃及 → 左上寶石
      ...rowLinks([[0, 0], [1, 0], [2, 0], [3, 1], [4, 0], [5, 0], [6, 0], [6, 1], [6, 2], [6, 3], [5, 3], [4, 3], [3, 3], [2, 3], [1, 3], [0, 3], [0, 2], [0, 1], [0, 0]]),
      // 中間直線：起點 → 休 → 股市（把上半分成左右兩個翅膀）
      ...rowLinks([[3, 3], [3, 2], [3, 1]]),
      // 起點 → 下方的休
      ...rowLinks([[3, 3], [3, 4]]),
      // 下半的環：休 → 泰國 → 印度 → 寶石 → 中國 → 命運 → 日本 → 股市 → 英國 → 樂透 → 義大利 → 寶石 → 德國 → 法國 → 休
      ...rowLinks([[3, 4], [2, 5], [1, 5], [1, 6], [1, 7], [2, 7], [2, 8], [3, 8], [4, 8], [4, 7], [5, 7], [5, 6], [5, 5], [4, 5], [3, 4]]),
    ],
    tris: [],
  };

  // ======== 地圖六：盾牌（31 格） ========
  // 7×7 方格圖（欄 0~6、列 0~6，列 0 在最上面；程式內 y = 6 − 列）。左右對稱，像一面盾牌：左右各一個圈，中間用三座「橋」連起來。
  //   左圈（14 格）：寶石→埃及→肯亞→命運→法國→德國→寶石→義大利→英國→中國→起點→印度→奈及利亞→南非→回到寶石。
  //   右圈（14 格）：寶石→加拿大→墨西哥→命運→澳洲→紐西蘭→寶石→斐濟→帛琉→日本→起點→泰國→巴西→美國→回到寶石。
  //   三座橋（第 3 欄）：上＝奈及利亞→股市→巴西、中＝起點→樂透→起點、下＝英國→股市→帛琉。
  //   起點與樂透只有上下左右的直線連接，沒有斜線；斜線只出現在圈的圓角（南非↔奈及利亞、德國↔寶石、美國↔巴西、紐西蘭↔寶石）。
  //   有「左、右兩個起點」（編號 0＝左起點，玩家出生點）。排列（第 0~6 列）：
  //     寶石 南非 ·       ·    ·    美國 寶石
  //     埃及 ·    奈及利亞 股市  巴西  ·    加拿大
  //     肯亞 ·    印度     ·    泰國  ·    墨西哥
  //     命運 ·    起點     樂透  起點  ·    命運
  //     法國 ·    中國     ·    日本  ·    澳洲
  //     德國 ·    英國     股市  帛琉  ·    紐西蘭
  //     ·    寶石 義大利   ·    斐濟  寶石  ·
  const hy6 = (row) => 6 - row;
  const hcLinks = (pts) => pts.slice(1).map((p, i) => [pts[i][0], hy6(pts[i][1]), p[0], hy6(p[1])]);   // 依序把 (欄, 列) 一格接一格
  const HC_START = START(2, hy6(3));
  const HC_TILES = [
    HC_START,
    G('ruby', 0, hy6(0), null), L('南非', 1, hy6(0), 'africa', 1250), L('美國', 5, hy6(0), 'america', 2000), G('emerald', 6, hy6(0), null),
    L('埃及', 0, hy6(1), 'africa', 1800), L('奈及利亞', 2, hy6(1), 'africa', 1400), S(3, hy6(1)), L('巴西', 4, hy6(1), 'america', 1300), L('加拿大', 6, hy6(1), 'america', 1450),
    L('肯亞', 0, hy6(2), 'africa', 1450), L('印度', 2, hy6(2), 'asia', 1400), L('泰國', 4, hy6(2), 'asia', 1950), L('墨西哥', 6, hy6(2), 'america', 1350),
    FATE(0, hy6(3)), LOT(3, hy6(3)), START(4, hy6(3)), FATE(6, hy6(3)),
    L('法國', 0, hy6(4), 'europe', 1600), L('中國', 2, hy6(4), 'asia', 1650), L('日本', 4, hy6(4), 'asia', 1900), L('澳洲', 6, hy6(4), 'oceania', 1800),
    L('德國', 0, hy6(5), 'europe', 1750), L('英國', 2, hy6(5), 'europe', 1850), S(3, hy6(5)), L('帛琉', 4, hy6(5), 'oceania', 1700), L('紐西蘭', 6, hy6(5), 'oceania', 1550),
    G('sapphire', 1, hy6(6), null), L('義大利', 2, hy6(6), 'europe', 1500), L('斐濟', 4, hy6(6), 'oceania', 1550), G('topaz', 5, hy6(6), null),
  ];
  const SHIELD = {
    id: 'shield', name: '盾牌', desc: '31 格：左右各一個起點、各一個圈，中間用股市／樂透／股市三座橋連成盾牌；起點與樂透只有直線連接，含命運', bounds: { x0: 0, x1: 6, y0: 0, y1: 6 }, panels: 'center',
    tiles: HC_TILES,   // 第一格必須是起點
    links: [
      // 左圈
      ...hcLinks([[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 6], [2, 6], [2, 5], [2, 4], [2, 3], [2, 2], [2, 1], [1, 0], [0, 0]]),
      // 右圈
      ...hcLinks([[6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5], [5, 6], [4, 6], [4, 5], [4, 4], [4, 3], [4, 2], [4, 1], [5, 0], [6, 0]]),
      // 三座橋
      ...hcLinks([[2, 1], [3, 1], [4, 1]]), ...hcLinks([[2, 3], [3, 3], [4, 3]]), ...hcLinks([[2, 5], [3, 5], [4, 5]]),
    ],
    tris: [],
  };

  // ======== 地圖七：經典2（29 格） ========
  // 7×7 方格圖（欄 0~6、列 0~6，列 0 在最上面；程式內 y = 6 − 列）。
  //   外圈 24 格：上下兩排各 7 格（四角是寶石），左右兩側各 4 格；左右兩側正中間各向內凹一格（左＝命運、右＝樂透），凹口與上下兩格以斜線相連。
  //   兩個凹口各和上下兩格組成「三角」（日本—命運—法國、斐濟—樂透—美國，上下兩格之間也有直線），走法同經典地圖的三角岔路。
  //   中線 5 格：命運 → 南非 → 奈及利亞 → 起點 → 埃及 → 肯亞 → 樂透，把左右兩個凹口接起來（起點在正中央，只有上下兩個方向）。
  //   排列（第 0~6 列）：
  //     寶石 印度 中國   股市 帛琉 澳洲 寶石
  //     泰國 ·    ·      ·    ·    ·    紐西蘭
  //     日本 ·    南非   奈及利亞 ·  ·    斐濟
  //     ·    命運 ·      起點  ·    樂透 ·
  //     法國 ·    ·      埃及  肯亞 ·    美國
  //     德國 ·    ·      ·    ·    ·    加拿大
  //     寶石 英國 義大利 休    巴西 墨西哥 寶石
  const C2_TILES = [
    START(3, hy6(3)),
    G('ruby', 0, hy6(0), null), L('印度', 1, hy6(0), 'asia', 1400), L('中國', 2, hy6(0), 'asia', 1650), S(3, hy6(0)), L('帛琉', 4, hy6(0), 'oceania', 1700), L('澳洲', 5, hy6(0), 'oceania', 1800), G('emerald', 6, hy6(0), null),
    L('泰國', 0, hy6(1), 'asia', 1950), L('紐西蘭', 6, hy6(1), 'oceania', 1550),
    L('日本', 0, hy6(2), 'asia', 1900), L('南非', 2, hy6(2), 'africa', 1250), L('奈及利亞', 3, hy6(2), 'africa', 1400), L('斐濟', 6, hy6(2), 'oceania', 1550),
    FATE(1, hy6(3)), LOT(5, hy6(3)),
    L('法國', 0, hy6(4), 'europe', 1600), L('埃及', 3, hy6(4), 'africa', 1800), L('肯亞', 4, hy6(4), 'africa', 1450), L('美國', 6, hy6(4), 'america', 2000),
    L('德國', 0, hy6(5), 'europe', 1750), L('加拿大', 6, hy6(5), 'america', 1450),
    G('sapphire', 0, hy6(6), null), L('英國', 1, hy6(6), 'europe', 1850), L('義大利', 2, hy6(6), 'europe', 1500), REST(3, hy6(6)), L('巴西', 4, hy6(6), 'america', 1300), L('墨西哥', 5, hy6(6), 'america', 1350), G('topaz', 6, hy6(6), null),
  ];
  const CLASSIC2 = {
    id: 'classic2', name: '經典2', desc: '29 格：方形外圈，左右各有一個三角岔路（命運、樂透在凹口），中線由命運連到樂透、起點在正中央；含股市、休、樂透、命運', bounds: { x0: 0, x1: 6, y0: 0, y1: 6 }, panels: 'center',
    tiles: C2_TILES,   // 第一格必須是起點
    links: [
      // 外圈（順時針）：左上寶石 → 上排 → 右上寶石 → 右側 → 樂透（凹口）→ 右側 → 右下寶石 → 下排 → 左下寶石 → 左側 → 命運（凹口）→ 左側 → 左上寶石
      ...hcLinks([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [6, 1], [6, 2], [5, 3], [6, 4], [6, 5], [6, 6], [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6], [0, 5], [0, 4], [1, 3], [0, 2], [0, 1], [0, 0]]),
      // 中線：命運 → 南非 → 奈及利亞 → 起點 → 埃及 → 肯亞 → 樂透
      ...hcLinks([[1, 3], [2, 2], [3, 2], [3, 3], [3, 4], [4, 4], [5, 3]]),
      // 兩個凹口的「三角」第三條邊：日本—法國、斐濟—美國（與經典地圖的三角岔路相同）
      ...hcLinks([[0, 2], [0, 4]]), ...hcLinks([[6, 2], [6, 4]]),
    ],
    // 兩個三角岔路：(日本,命運,法國) 與 (斐濟,樂透,美國)；各格的主幹＝泰國／南非／德國 與 紐西蘭／肯亞／加拿大。
    //  從主幹進入三角：可選往另外兩格之一；從三角內的另一格進入：只能走這格的主幹（例如日本→命運後只能接南非，不能拐去法國；返程同理）。
    tris: [['日本', '命運', '法國'], ['斐濟', '樂透', '美國']],
  };

  // ======== 地圖：公司（34 格） ========
  // 8×7 方格圖（欄 0~7、列 0~6，列 0 在最上面；程式內 y = 6 − 列）。外圈 28 格繞一圈（四個角落是四間公司），
  //   中線：上方起點 → 美國 → 墨西哥 → 休 → 加拿大 → 巴西 → 下方起點；休再往右接股市 → 樂透（樂透接到右側缺口的澳洲、法國）。
  const cy6 = (row) => 6 - row;
  const CP_LOOP = [
    START(2, cy6(0)),                                                                  // 第一格必須是起點（上方）
    L('埃及', 3, cy6(0), 'africa', 1800), L('南非', 4, cy6(0), 'africa', 1250), G('ruby', 5, cy6(0), null),
    L('紐西蘭', 6, cy6(0), 'oceania', 1550), L('斐濟', 7, cy6(0), 'oceania', 1550),
    CO('LAN', 7, cy6(1)),                                                              // 右上角：萬鎮建設
    L('帛琉', 6, cy6(2), 'oceania', 1700), L('澳洲', 5, cy6(2), 'oceania', 1800), LOT(4, cy6(3)),
    L('法國', 5, cy6(4), 'europe', 1600), L('德國', 6, cy6(4), 'europe', 1750),
    CO('JEW', 7, cy6(5)),                                                              // 右下角：白林珠寶
    L('英國', 7, cy6(6), 'europe', 1850), L('義大利', 6, cy6(6), 'europe', 1500), G('emerald', 5, cy6(6), null),
    L('泰國', 4, cy6(6), 'asia', 1950), L('印度', 3, cy6(6), 'asia', 1400),
    START(2, cy6(6)),                                                                  // 下方起點
    L('日本', 1, cy6(6), 'asia', 1900),
    CO('SEC', 0, cy6(6)),                                                              // 左下角：明睿證券
    L('中國', 0, cy6(5), 'asia', 1650), G('sapphire', 0, cy6(4), null), FATE(0, cy6(3)), G('topaz', 0, cy6(2), null),
    L('肯亞', 0, cy6(1), 'africa', 1450),
    CO('HOU', 0, cy6(0)),                                                              // 左上角：宏韋房屋
    L('奈及利亞', 1, cy6(0), 'africa', 1400),
  ];
  const CP_SPINE = [
    L('美國', 2, cy6(1), 'america', 2000), L('墨西哥', 2, cy6(2), 'america', 1350), REST(2, cy6(3)),
    L('加拿大', 2, cy6(4), 'america', 1450), L('巴西', 2, cy6(5), 'america', 1300),
  ];
  const CP_STOCK = S(3, cy6(3));
  const CP_CHAIN = [[2, cy6(0)], ...CP_SPINE.map((t) => [t.x, t.y]), [2, cy6(6)]];
  const COMPANY_MAP = {
    id: 'company', name: '公司', desc: '34 格：外圈四個角落是四間公司（白林珠寶、宏韋房屋、萬鎮建設、明睿證券），踩到要付營業費；含兩個起點、休、股市、樂透、命運',
    bounds: { x0: 0, x1: 7, y0: 0, y1: 6 }, panels: 'center',
    tiles: [...CP_LOOP, ...CP_SPINE, CP_STOCK],
    links: [
      ...CP_LOOP.map((t, i) => [t.x, t.y, CP_LOOP[(i + 1) % CP_LOOP.length].x, CP_LOOP[(i + 1) % CP_LOOP.length].y]),
      ...CP_CHAIN.slice(1).map((c, i) => [CP_CHAIN[i][0], CP_CHAIN[i][1], c[0], c[1]]),
      [2, cy6(3), 3, cy6(3)], [3, cy6(3), 4, cy6(3)],   // 休 → 股市 → 樂透
    ],
    tris: [],
  };
  const DEFS = { classic: CLASSIC, classic2: CLASSIC2, heart: HEART, arrow: ARROW, bullet: BULLET, butterfly: BUTTERFLY, shield: SHIELD, company: COMPANY_MAP };

  // ======== 自訂地圖（後台地圖編輯器存的資料）========
  // 伺服器會在 map.js 前面注入 __MAPS_EXTRA = { custom: { 代號: 地圖資料 }, hidden: [被關閉的地圖代號], ver: 版本號 }。
  // 地圖資料格式（編輯器格式）：{ id, name, desc, tiles:[{type,x,y,name?,region?,price?,gem?}], links:[[x1,y1,x2,y2],…] }
  // type：land 土地（要 name、region、price）、start 起點、stock 股市、gem 寶石（要 gem）、lotto 樂透、rest 休、fate 命運。
  const EXTRA = typeof __MAPS_EXTRA !== 'undefined' ? __MAPS_EXTRA : null;
  const BUILTIN = Object.keys(DEFS);
  const HIDDEN = new Set();
  const TILE_TYPES = ['land', 'start', 'stock', 'gem', 'lotto', 'rest', 'fate', 'company'];
  const LAND_COUNT = 4;   // 每個地區固定 4 塊土地（台灣地名版、指數、獨佔規則都以此為前提）
  // 檢查（並整理）一份地圖資料：回傳 { errors, warnings, clean }。編輯器與伺服器共用同一份規則。
  function check(def) {
    const E = [], W = [], isInt = Number.isInteger, d = def && typeof def === 'object' ? def : {};
    const id = String(d.id || ''), name = String(d.name || '').trim(), desc = String(d.desc || '').trim();
    if (!/^[a-z0-9_]{1,24}$/.test(id)) E.push('地圖代號只能是 1～24 個小寫英文字母、數字或底線');
    else if (BUILTIN.includes(id)) E.push('地圖代號和內建地圖重複');
    if (!name || name.length > 10) E.push('地圖名稱需要 1～10 個字');
    if (desc.length > 80) E.push('說明最多 80 個字');
    const raw = Array.isArray(d.tiles) ? d.tiles : [], tiles = [], at2 = {};
    if (raw.length < 8) E.push('至少要有 8 個格子');
    if (raw.length > 60) E.push('最多 60 個格子');
    raw.slice(0, 60).forEach((t) => {
      if (!t || !TILE_TYPES.includes(t.type) || !isInt(t.x) || !isInt(t.y) || t.x < 0 || t.y < 0 || t.x > 29 || t.y > 29) { E.push('有格子的資料不正確'); return; }
      const k = t.x + ',' + t.y;
      if (at2[k] !== undefined) { E.push('座標 (' + t.x + ',' + t.y + ') 有兩個格子'); return; }
      const c = { type: t.type, x: t.x, y: t.y };
      if (t.type === 'land') {
        c.name = String(t.name || '').trim(); c.region = t.region; c.price = t.price;
        if (!c.name || c.name.length > 6) E.push('土地名稱需要 1～6 個字（座標 ' + k + '）');
        if (!REGIONS[c.region]) E.push('土地「' + c.name + '」還沒有選地區');
        if (!isInt(c.price) || c.price < 100 || c.price > 3000 || c.price % 10) E.push('土地「' + c.name + '」的地價需要是 100～3000 之間、個位數為 0 的整數');
      }
      if (t.type === 'gem') { c.gem = t.gem; if (!GEMS[c.gem]) E.push('有寶石格沒有選顏色'); }
      if (t.type === 'company') { c.co = t.co; if (!COMPANIES[c.co]) E.push('有公司格沒有選公司'); }
      at2[k] = tiles.length; tiles.push(c);
    });
    const label = (t) => (t.type === 'land' ? t.name : t.type === 'gem' ? (GEMS[t.gem] || {}).name || '寶石' : (t.type === 'company' ? (COMPANIES[t.co] || {}).name || '公司' : { start: '起點', stock: '股市', lotto: '樂透', rest: '休', fate: '命運' }[t.type])) + '(' + t.x + ',' + t.y + ')';
    // 連線：兩格之間最多相隔 3 格（內建地圖有些會跳過一個空位連線）
    const adj = tiles.map(() => new Set()), seenL = new Set(), links = [];
    (Array.isArray(d.links) ? d.links : []).slice(0, 600).forEach((l) => {
      if (!Array.isArray(l) || l.length !== 4 || !l.every(isInt)) { E.push('有連線的資料不正確'); return; }
      const a = at2[l[0] + ',' + l[1]], b = at2[l[2] + ',' + l[3]];
      if (a === undefined || b === undefined || a === b) { E.push('有連線接到不存在的格子'); return; }
      if (Math.max(Math.abs(l[0] - l[2]), Math.abs(l[1] - l[3])) > 3) { E.push('連線太長（最多跨 3 格）：' + label(tiles[a]) + ' ↔ ' + label(tiles[b])); return; }
      const k = Math.min(a, b) + '-' + Math.max(a, b);
      if (seenL.has(k)) return;
      seenL.add(k); adj[a].add(b); adj[b].add(a); links.push([l[0], l[1], l[2], l[3]]);
    });
    tiles.forEach((t, i) => { if (adj[i].size < 2) E.push(label(t) + ' 只有 ' + adj[i].size + ' 條連線（每格至少要連 2 格，否則走到這裡會卡住）'); });
    if (tiles.length) {   // 全部連成一塊
      const seen = new Set([0]), q = [0];
      while (q.length) { const u = q.pop(); adj[u].forEach((v) => { if (!seen.has(v)) { seen.add(v); q.push(v); } }); }
      if (seen.size < tiles.length) E.push('地圖沒有全部連在一起（有 ' + (tiles.length - seen.size) + ' 格走不到）');
    }
    const cnt = (f) => tiles.filter(f).length;
    const ns = cnt((t) => t.type === 'start');
    if (ns < 1) E.push('需要至少 1 個起點'); else if (ns > 4) E.push('起點最多 4 個');
    Object.keys(REGIONS).forEach((r) => { const n = cnt((t) => t.type === 'land' && t.region === r); if (n !== LAND_COUNT) E.push(REGIONS[r].name + ' 需要剛好 ' + LAND_COUNT + ' 塊土地（目前 ' + n + '）'); });
    const lnames = tiles.filter((t) => t.type === 'land').map((t) => t.name);
    if (new Set(lnames).size !== lnames.length) E.push('土地名稱不能重複');
    Object.keys(GEMS).forEach((g) => { const n = cnt((t) => t.type === 'gem' && t.gem === g); if (n !== 1) E.push(GEMS[g].name + ' 需要剛好 1 顆（目前 ' + n + '）'); });
    Object.keys(COMPANIES).forEach((k) => { if (cnt((t) => t.type === 'company' && t.co === k) > 1) E.push(COMPANIES[k].name + ' 只能放 1 個公司格'); });
    if (!cnt((t) => t.type === 'stock')) W.push('沒有股市格：玩家只能在經過起點、抽到牌時買賣股票');
    if (!cnt((t) => t.type === 'lotto')) W.push('沒有樂透格');
    if (E.length > 40) E.length = 40;
    // 整理：座標平移到從 0 開始
    const mx = tiles.length ? Math.min(...tiles.map((t) => t.x)) : 0, my = tiles.length ? Math.min(...tiles.map((t) => t.y)) : 0;
    const ct = tiles.map((t) => ({ ...t, x: t.x - mx, y: t.y - my })), cl = links.map((l) => [l[0] - mx, l[1] - my, l[2] - mx, l[3] - my]);
    const bounds = { x0: 0, x1: ct.length ? Math.max(...ct.map((t) => t.x)) : 0, y0: 0, y1: ct.length ? Math.max(...ct.map((t) => t.y)) : 0 };
    return { errors: E, warnings: W, clean: { id, name, desc, tiles: ct, links: cl, bounds } };
  }
  // 編輯器格式 → 遊戲用的地圖定義（第一格一定是起點）
  function fromData(d) {
    const mk = (t) => {
      switch (t.type) {
        case 'land': return L(t.name, t.x, t.y, t.region, t.price);
        case 'start': return START(t.x, t.y);
        case 'stock': return S(t.x, t.y);
        case 'gem': return G(t.gem, t.x, t.y, null);
        case 'lotto': return LOT(t.x, t.y);
        case 'rest': return REST(t.x, t.y);
        case 'fate': return FATE(t.x, t.y);
        case 'company': return CO(t.co, t.x, t.y);
        default: throw new Error('bad tile type');
      }
    };
    const tiles = d.tiles.map(mk), si = tiles.findIndex((t) => t.type === 'start');
    if (si > 0) tiles.unshift(...tiles.splice(si, 1));
    return { id: d.id, name: d.name, desc: d.desc || '', bounds: d.bounds, panels: 'center', tiles, links: d.links, tris: [], custom: true };
  }
  // 遊戲裡的地圖 → 編輯器格式（座標平移到從 0 開始；三角岔路規則編輯器不支援，會被略過）
  function exportDef(id) {
    const d = DEFS[id]; if (!d) return null;
    const mx = Math.min(...d.tiles.map((t) => t.x)), my = Math.min(...d.tiles.map((t) => t.y));
    return {
      id: d.id, name: d.name, desc: d.desc, builtin: BUILTIN.includes(id), hasTris: !!(d.tris && d.tris.length),
      tiles: d.tiles.map((t) => ({ type: t.type, x: t.x - mx, y: t.y - my, ...(t.type === 'land' ? { name: t.name, region: t.region, price: t.price } : {}), ...(t.type === 'gem' ? { gem: t.gem } : {}), ...(t.type === 'company' ? { co: t.co } : {}) })),
      links: d.links.map((l) => [l[0] - mx, l[1] - my, l[2] - mx, l[3] - my]),
    };
  }
  // 載入／更新自訂地圖與「哪些地圖被關閉」，並重建地圖清單（LIST＝開放中的；ALL＝全部，含已關閉的）
  function registerExtra(ex) {
    Object.keys(DEFS).forEach((k) => { if (!BUILTIN.includes(k)) delete DEFS[k]; });
    HIDDEN.clear();
    if (ex) {
      Object.values(ex.custom || {}).forEach((def) => { try { const c = check(def); if (!c.errors.length) DEFS[c.clean.id] = fromData(c.clean); } catch (e) { /* 壞掉的自訂地圖略過 */ } });
      (ex.hidden || []).forEach((h) => HIDDEN.add(h));
    }
    const info = (d) => ({ id: d.id, name: d.name, desc: d.desc, bounds: d.bounds, custom: !!d.custom, hidden: HIDDEN.has(d.id), shape: d.tiles.map((t) => ({ x: t.x, y: t.y, type: t.type })) });
    MAP.ALL = Object.values(DEFS).map(info);
    MAP.LIST = MAP.ALL.filter((x) => !x.hidden);
    MAP.extraVer = ex ? ex.ver : undefined;
  }

  // ---- 台灣地名版：就地改地區名稱與土地名稱（依各區土地在地圖定義中的順序對應）----
  const TW = {
    regions: { africa: '台北市', oceania: '新北市', asia: '台南市', america: '高雄市', europe: '台中市' },
    lands: {
      africa:  ['士林區', '大安區', '萬華區', '信義區'],
      america: ['左營區', '鼓山區', '苓雅區', '旗津區'],
      asia:    ['白河區', '安平區', '永康區', '玉井區'],
      europe:  ['北屯區', '西屯區', '沙鹿區', '清水區'],
      oceania: ['板橋區', '淡水區', '土城區', '新店區'],
    },
  };
  const TILES = [], ADJ = [], TRIS = [], BY = {};   // 換地圖時就地更新內容（引擎只保存這幾個陣列的參照）
  const ORIGR = Object.fromEntries(Object.keys(REGIONS).map((r) => [r, REGIONS[r].name]));
  let ORIG = { tiles: [] };
  function setLocale(tw) {
    Object.keys(REGIONS).forEach((r) => (REGIONS[r].name = tw ? TW.regions[r] : ORIGR[r]));
    const cnt = {};
    TILES.forEach((t) => { if (t.type === 'land') { const k = (cnt[t.region] = (cnt[t.region] || 0) + 1) - 1; t.name = tw ? TW.lands[t.region][k] : ORIG.tiles[t.id]; } });
  }
  const key = (x, y) => x + ',' + y;
  const at = (x, y) => BY[key(x, y)];
  const link = (a, b) => {
    if (a === undefined || b === undefined || a === b || ADJ[a].includes(b)) return;
    ADJ[a].push(b); ADJ[b].push(a);
  };
  const nameId = (n) => TILES.find((t) => t.name === n).id;
  function use(id) {
    const d = DEFS[id] || CLASSIC;
    TILES.length = 0; d.tiles.forEach((t, i) => TILES.push({ ...t, id: i }));
    Object.keys(BY).forEach((k) => delete BY[k]); TILES.forEach((t) => (BY[key(t.x, t.y)] = t.id));
    ADJ.length = 0; TILES.forEach(() => ADJ.push([]));
    d.links.forEach(([x1, y1, x2, y2]) => link(at(x1, y1), at(x2, y2)));
    TRIS.length = 0; (d.tris || []).forEach((g) => TRIS.push(g.map(nameId)));
    ORIG = { tiles: TILES.map((t) => t.name) };
    MAP.id = d.id; MAP.B = d.bounds; MAP.panels = d.panels;
  }

  // 從 pos 出發的可選方向。prev = 上一格（來向）。
  // atTurnStart 且在起點：所有方向皆可選；其餘情況不可回頭。三角岔路（若有）見上面的說明。
  function options(pos, prev, atTurnStart) {
    if (TILES[pos].type === 'start' && atTurnStart) return ADJ[pos].slice();
    const tri = TRIS.find((g) => g.includes(pos));
    if (tri) {
      const stem = ADJ[pos].find((n) => !tri.includes(n));
      return tri.includes(prev) ? [stem] : tri.filter((n) => n !== pos);
    }
    return ADJ[pos].filter((n) => n !== prev);
  }

  // ---- 經濟規則 ----
  const LEVELS = ['E', 'D', 'C', 'B', 'A', 'S'];
  const LEVEL_NAMES = ['平地', '樓房', '公寓', '大樓', '住宅區', '商業區'];
  const STOCK_REF = 225;                       // 股價基準（初始 150~300 的中間值）
  const TOLL_MULT = [3, 9, 30, 80, 150, 250]; // 各等級 E,D,C,B,A,S 的過路費倍率（標準股價下，A 級：最便宜的地 10500、最貴的地 30000）
  const UP_RATE = [0.30, 0.40, 0.55, 0.75, 1.00]; // 升到下一級的費用 = 地價 × 此比率
  const r10 = (n) => Math.max(10, Math.round(n / 10) * 10);
  // 過路費 = 地價 10% × 等級倍率 × (該區股價 / 基準)
  const tollOf = (t, lv, sp) => r10(t.price * 0.1 * TOLL_MULT[lv] * sp / STOCK_REF);
  // 升級費 = 地價 × 等級比率 × (該區股價 / 基準)
  const upCost = (t, lv, sp) => r10(t.price * UP_RATE[lv] * sp / STOCK_REF);
  const GEM_KEYS = Object.keys(GEMS);
  const gemBonus = (level) => 3000 * level;     // 集滿四寶石經過起點的獎金（玩家等級從 1 開始）
  const WIN_ASSETS = 200000;   // 預設的獲勝總資產；實際門檻由房主在規則區選（RULES.win，見 engine.js 的 winA()）
  const BUYOUT_MULT = 5;                        // 強制併購 = 原始地價 × 5
  // 棋子圖片：img/p0.png、p1.png…（張數沒有上限）。名稱只用在提示文字；張數由伺服器依 img 資料夾告知（setPicCount），這裡先放目前的 36 張。
  // 走路動畫（精靈圖）：img/w<棋子圖編號>.png ＋ 同名設定檔 w<編號>.json（棋子 9 ＝ p8.png ＝ w8.png／w8.json）。
  // 設定與張數一樣由伺服器掃描 img 資料夾後告知（setWalk），放進去就生效，不必改程式；用 tools/make_walk.py 可以從壓縮檔直接產生這兩個檔。
  // 設定檔欄位：n 影格數、cols 欄數、w／h 每格大小（精靈圖像素）、fps 播放速度（每秒幾格）、sw／sh 靜態圖在精靈圖座標下的大小、ox／oy 格子左上角相對靜態圖左上角的位移。
  // 圖中角色預設朝左，往右走時程式會自動鏡像。
  const WALK = {};
  const setWalk = (o) => { for (const k of Object.keys(WALK)) delete WALK[k]; Object.assign(WALK, o || {}); };
  const PIC_NAMES = [];
  const PIC_REAL = ['葉舒皇','陳柏翰','龍承昊','盧秀秀','賀姝圃','徐明娟','路常樂','虞美凌','賴涔凝','洪瑞芯','朴始賢','俞祥璿','羅晟原','王以太','王椽季','魏菱瀅','張桓恆','李婕茹','華城武','嚴清寬','洪千惠','習海禾','汪芯惠','譚甯詠','黃琇絢','袁楷泰','陳柏楊','林嫣薇','葉惠美','魏玥霞','沈瑀彤','邱浩倫','黎子瑄','倪永孝','劉筱恩','陌桑織'];   // 棋子本名（依圖片順序）；玩家 ID 選「(無)」時沿用；超出清單的棋子顯示「棋子 N」
  const setPicCount = (n) => { PIC_NAMES.length = 0; for (let k = 0; k < n; k++) PIC_NAMES.push(PIC_REAL[k] || '棋子 ' + (k + 1)); };
  setPicCount(36);
  const PALETTE = [{ n: '紅', c: '#e74c3c' }, { n: '藍', c: '#3498db' }, { n: '綠', c: '#2ecc71' }, { n: '黃', c: '#e6a800' },
    { n: '紫', c: '#8e44ad' }, { n: '粉', c: '#ff7eb6' }, { n: '橘', c: '#f26d1b' }, { n: '棕', c: '#8d5524' }]; // 玩家代表色（房間內不可重複）
  const PIC_VER = 4;                            // 換圖時把這個數字加 1，瀏覽器就會重新下載
  const BUYOUT_MAX_LV = 0;                      // 僅限等級 E(0) 的土地可被強制併購
  // 股價隨行為浮動的幅度（比例）
  const IMPACT = { buyLand: 0.02, upgrade: 0.015, sellLand: 0.05, buyout: 0.02, toll: 0.02, perShare: 0.0005 };

  const MAP = { id: '', B: null, panels: 'center', LIST: Object.values(DEFS).map((d) => ({ id: d.id, name: d.name, desc: d.desc, bounds: d.bounds, shape: d.tiles.map((t) => ({ x: t.x, y: t.y, type: t.type })) })), use, setLocale, TW, REGIONS, GEMS, TILES, ADJ, TRIS, at, options, LEVELS, LEVEL_NAMES, STOCK_REF, tollOf, upCost, GEM_KEYS, gemBonus, WIN_ASSETS, BUYOUT_MULT, BUYOUT_MAX_LV, IMPACT, PIC_NAMES, setPicCount, WALK, setWalk, PIC_VER, PALETTE };
  Object.assign(MAP, { COMPANIES, check, exportDef, setExtra: registerExtra, BUILTIN, TILE_TYPES, LAND_COUNT });
  registerExtra(EXTRA);
  use(typeof __MAPID === 'string' ? __MAPID : 'classic');   // 伺服器為每一局指定地圖（__MAPID）；瀏覽器預設經典，進房間後依房間設定切換
  if (typeof module !== 'undefined') module.exports = MAP;
  else window.MAP = MAP;
})();
