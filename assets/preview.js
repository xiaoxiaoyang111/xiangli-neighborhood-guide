"use strict";

const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const dialogBody = document.querySelector("#dialog-body");
const sandbox = globalThis.xiangliPortfolioSandbox === true;
const storageKey = sandbox ? "xiangli-portfolio-try-v1" : "xiangli-preview-v3";
const live = globalThis.xiangliLive;
const portfolio = live?.portfolio === true;
const publicPages = new Set(["discover", "shop", "offer", "notes", "note", "saved"]);
const categories = ["咖啡", "烘焙", "轻食"];
const districts = ["桥西直街", "小河直街", "大兜路"];
const shopFixtures = [
  { id: "qiaoxi", name: "桥西日咖", category: "咖啡", district: "桥西直街", distance: 280, price: 32, photo: 0, open: true, hours: "09:00–19:00", address: "桥西直街 18 号", about: "靠窗有几张小桌，手冲豆单随季节调整。", ratings: [5, 5, 5, 4, 5] },
  { id: "judeng", name: "橘灯面包房", category: "烘焙", district: "小河直街", distance: 510, price: 26, photo: 1, open: true, hours: "08:00–19:30", address: "小河直街 26 号", about: "可颂和海盐面包早上出炉，下午还有第二批。", ratings: [5, 5, 4] },
  { id: "hebian", name: "河边小食堂", category: "轻食", district: "大兜路", distance: 780, price: 45, photo: 3, open: true, hours: "11:00–20:00", address: "大兜路 31 号", about: "工作日午间有轻食套餐，周末靠河的位置较早坐满。", ratings: [5, 4, 5, 4, 5] },
  { id: "liubai", name: "留白咖啡窗", category: "咖啡", district: "小河直街", distance: 1020, price: 37, photo: 4, open: false, hours: "10:00–17:00", address: "小河直街 9 号", about: "靠街边的咖啡窗口，店内只有吧台座位。", ratings: [5, 4, 5] },
  { id: "xiaoman", name: "小满甜点铺", category: "烘焙", district: "桥西直街", distance: 1150, price: 29, photo: 2, open: true, hours: "10:00–19:00", address: "桥西直街 51 号", about: "糕点以当日柜台为准，门口有两张双人座。", ratings: [5, 4] }
];
const offerFixtures = [
  { id: "pour", shop: "qiaoxi", title: "手冲体验券", price: 1990, stock: 12, time: "09:00–18:30", rules: "可兑换当日指定手冲咖啡一杯。每人限一张，仅限到店核销。" },
  { id: "bread", shop: "judeng", title: "¥5 烘焙抵扣券", price: 0, stock: 20, time: "08:00–19:00", rules: "满 ¥20 可抵扣 ¥5，适用于柜台烘焙商品。每人限一张，仅限到店核销。" },
  { id: "lunch", shop: "hebian", title: "午间轻食券", price: 2990, stock: 8, time: "11:00–14:30", rules: "可兑换指定轻食套餐一份。每人限一张，仅限午间到店核销。" }
];
const authorNames = { amian: "阿眠", xiaolu: "小陆", zhou: "周游", self: "演示访客" };
const noteFixtures = [
  { id: "river", author: "amian", title: "桥西直街，可以坐到日落的咖啡店", body: "下午两点半到店，窗边还有空位。手冲喝到了柑橘和红茶的味道。下次想试试他们的冰手冲。", shop: "qiaoxi", photo: 0, likes: 18 },
  { id: "bakery", author: "xiaolu", title: "小河直街，咸可颂出炉的时间", body: "上午十点经过，第二盘咸可颂刚摆上柜台。周末排队的人多，可以先绕河边走一圈。", shop: "judeng", photo: 1, likes: 12 },
  { id: "lunch", author: "zhou", title: "工作日的大兜路午餐", body: "靠河的位置中午很快坐满。赶时间的话，吧台也可以点轻食套餐。", shop: "hebian", photo: 3, likes: 8 }
];

function daysFromNow(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}

function seed() {
  return {
    loggedIn: true, saved: [], checks: [], following: [], likes: [], vouchers: [], reports: [], reviews: [],
    shops: structuredClone(shopFixtures),
    offers: offerFixtures.map(offer => ({ ...offer, expires: daysFromNow(14), enabled: true })),
    notes: noteFixtures.map((note, index) => ({ ...note, date: daysFromNow(-index - 1), hidden: false })),
    merchant: "judeng"
  };
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return { saved: [], ...(saved || seed()) };
  } catch {
    return seed();
  }
}

let state = live?.state ?? load();
const initialSearch = { query: "", district: "", category: "", open: false, offer: false, budget: "", sort: "distance" };
let search = { ...initialSearch };
let noteTab = "nearby";
let walletTab = "available";
let discoverScroll = 0;
let redeemCode = "";
let redeemChecked = false;
let toastTimer;
let queueTimer;

function save() {
  if (live) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    toast("浏览器未能保存本地演示数据。");
  }
}

function safe(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function id() { return Math.random().toString(36).slice(2, 10); }
function yuan(cents) { return `¥${(cents / 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`; }
function localDate(time) {
  if (live) return Number.isFinite(Number(time)) ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date(time)) : "—";
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function dateTime(time) {
  if (live && !Number.isFinite(Number(time))) return "—";
  return new Date(time).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, ...(live ? { timeZone: "Asia/Shanghai" } : {}) });
}
function shopBy(value) { return state.shops.find(shop => shop.id === value); }
function offerBy(value) { return state.offers.find(offer => offer.id === value); }
function voucherBy(value) { return state.vouchers.find(voucher => voucher.id === value); }
function noteBy(value) { return state.notes.find(note => note.id === value); }
function path() {
  const [page, value, source] = (location.hash.slice(1) || (live && globalThis.xiangliInitialRoute) || "").split("/");
  return { page: portfolio && !publicPages.has(page) ? "discover" : page || "discover", value, source };
}
function push(route) {
  close();
  if (location.hash === `#${route}`) void loadPage(true);
  else location.hash = route;
}
function button(label, action, value = "", style = "", extra = "") {
  return `<button type="button" class="button ${style}" data-action="${action}" data-value="${safe(value)}" ${extra}>${label}</button>`;
}
function link(label, route, style = "") { return `<a href="#${route}" class="button ${style}">${label}</a>`; }
function textLink(label, route) { return `<a class="text-link" href="#${route}">${label}</a>`; }
function empty(text) { return `<div class="empty">${text}</div>`; }
function badge(text, style = "") { return `<span class="badge ${style}">${safe(text)}</span>`; }
function options(choices, selected) {
  return choices.map(([value, name]) => `<option value="${safe(value)}" ${value === selected ? "selected" : ""}>${safe(name)}</option>`).join("");
}
function field(label, name, value = "", props = "") {
  return `<label class="field"><span>${label}</span><input name="${name}" value="${safe(value)}" ${props}></label>`;
}
function selectField(label, name, choices, selected) {
  return `<label class="field"><span>${label}</span><select name="${name}" aria-label="${label}">${options(choices, selected)}</select></label>`;
}
function chip(label, action, value, selected) {
  return `<button class="chip" type="button" data-action="${action}" data-value="${safe(value)}" aria-pressed="${selected}">${label}</button>`;
}
function photo(item, classes = "") {
  const imageId = live && item.images?.[0];
  const file = imageId && /^[0-9a-f-]{36}$/.test(imageId) ? "/api/note-images/" + imageId
    : item.image?.match(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/) ? item.image : "";
  return `<div class="photo ${file ? "custom" : `t${item.photo ?? 0}`} ${classes}" aria-hidden="true" ${file ? `style="background-image:url('${file}')"` : item.photo === -1 ? 'style="background-image:none"' : ""}></div>`;
}

function toast(text) {
  const element = document.querySelector("#toast");
  element.textContent = text;
  element.hidden = false;
  if (element.showPopover && !element.matches(":popover-open")) element.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (element.hidePopover && element.matches(":popover-open")) element.hidePopover();
    element.hidden = true;
  }, 2600);
}
function open(title, content) {
  document.querySelector("#dialog-title").textContent = title;
  dialogBody.innerHTML = content;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("[autofocus], button").focus();
}
function close() { if (dialog.open) dialog.close(); }
function requireLogin() {
  if (live ? state.viewer?.role === "CONSUMER" : state.loggedIn) return true;
  open("演示登录", `<div class="stack"><p>登录后可以领券、发表手记、关注和签到。</p>${button("登录演示账号", "login", "", "primary")}</div>`);
  return false;
}

function icon(name) {
  return `<i class="glyph i-${name}" aria-hidden="true"></i>`;
}

function navigation(active, className) {
  const items = [["discover","发现","compass"],["notes","手记","notebook-pen"]];
  if (portfolio) items.push(["saved", "收藏", "bookmark"]);
  else items.push(["me", "我的", "user-round"]);
  return `<nav class="${className}" aria-label="用户导航">${items.map(([value, name, glyph]) =>
    `<a href="#${value}" ${active === value ? 'aria-current="page"' : ""}>${icon(glyph)}${name}</a>`).join("")}</nav>`;
}

function demoBanner() {
  if (sandbox) return '<div class="portfolio-banner"><span>模拟体验 · 操作只保存在当前浏览器</span><a href="/" class="text-link">返回公开展站</a></div>';
  if (portfolio) return '<div class="portfolio-banner"><span>作品集 · 虚构门店与优惠</span><a href="/try" class="text-link">体验领券与核销</a></div>';
  return "";
}

function customer(active, content) {
  return `<header class="top"><div class="shell top-inner">
    <a class="brand" href="#discover"><span class="mark">${icon("map")}</span>巷里指南</a>
    ${navigation(active, "desktop-nav")}
    <div class="header-actions">
      ${portfolio ? '<a href="/try">开始模拟体验</a>' : `${path().page === "me" ? "" : `<a href="#wallet">${icon("ticket")}我的券包</a>`}<a href="#merchant/redeem">${icon("store")}商户端</a>`}
    </div>
  </div></header><main id="main" class="shell" tabindex="-1">${demoBanner()}${content}</main>${navigation(active, "mobile-nav")}`;
}


function heading(title, back, label = "返回") {
  return `<div class="between"><h1>${title}</h1>${back ? link(label, back, "compact") : ""}</div>`;
}

function voucherStatus(voucher) {
  if (live) return voucher.status;
  if (voucher.status === "available" && Date.now() > voucher.expires) return "expired";
  if (["queued", "unpaid"].includes(voucher.status) && Date.now() > (voucher.payBy || voucher.expires)) return "cancelled";
  if (voucher.status === "queued" && Date.now() >= voucher.readyAt) return "unpaid";
  return voucher.status;
}
const statusNames = { available: "可使用", used: "已核销", expired: "已过期", queued: "排队中", unpaid: "待付款", cancelled: "已取消", paid: "已付款", refunded: "已退款", failed: "抢购失败" };
function remaining(offer) {
  if (live) return offer.stock ?? 0;
  return Math.max(0, offer.stock - state.vouchers.filter(voucher => voucher.offer === offer.id && voucherStatus(voucher) !== "cancelled").length);
}
function offerStatus(offer) {
  if (live && offer.availability) return offer.availability;
  if (live && offer.salesEnd && Date.now() >= offer.salesEnd) return "已结束";
  if (Date.now() > offer.expires) return "已结束";
  if (!offer.enabled) return "已暂停";
  if (!remaining(offer)) return "已领完";
  return "";
}
function findOffer(shop) {
  const offers = state.offers.filter(offer => offer.shop === shop.id && !offer.historyOnly);
  return live ? offers.find(offer => !offerStatus(offer)) || offers[0] : offers[0];
}
function shopScore(shop) {
  if (live) return shop.rating === null ? null : shop.rating;
  const scores = [...shop.ratings, ...state.reviews.filter(review => review.shop === shop.id).map(review => review.score)];
  return (scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1);
}
function distance(shop) {
  const meters = !live && search.district && search.district !== shop.district ? shop.distance + 220 : shop.distance;
  return meters < 1000 ? `${meters} 米` : `${(meters / 1000).toFixed(1)} 公里`;
}
function listShops() {
  const key = search.query.trim().toLowerCase();
  return (live ? state.discovery : state.shops).filter(shop => {
    const offer = findOffer(shop);
    return (!key || [shop.name, shop.category, shop.district, shop.address].some(value => value.toLowerCase().includes(key)))
      && (!search.district || shop.district === search.district)
      && (!search.category || shop.category === search.category)
      && (!search.open || shop.open)
      && (!search.offer || (offer && !offerStatus(offer)))
      && (!search.budget || shop.price <= Number(search.budget));
  }).sort((a, b) => search.sort === "score" ? (shopScore(b) ?? -1) - (shopScore(a) ?? -1) : search.sort === "price" ? a.price - b.price : a.distance - b.distance);
}
function offerRoute(offer) { return `offer/${offer.id}${live ? "/" + offer.shop : ""}`; }
function voucherRoute(voucher) { return `${voucher.type === "order" ? "order" : "voucher"}/${voucher.id}`; }
function offerLabel(offer) {
  return offer.price ? `${yuan(offer.price)} · ${offer.title}` : `${portfolio ? "免费券" : "免费领"} · ${offer.title}`;
}

const locations = {
  qiaoxi: [32, 30], judeng: [40, 65], hebian: [74, 74], liubai: [21, 84], xiaoman: [69, 20]
};
function pinLocation(shop) { return locations[shop.id] ?? shop.location ?? [50, 50]; }
let showMap = false;
let selectedShop = "";
let mapScale = 1;

function favoriteButton(shop) {
  const saved = state.saved.includes(shop.id);
  return button(icon("bookmark"), "favorite", shop.id, "bookmark",
    `aria-label="${saved ? "取消收藏" : "收藏"}${safe(shop.name)}" aria-pressed="${saved}" title="${saved ? "取消收藏" : "收藏门店"}"`);
}

function shopRow(shop) {
  const offer = findOffer(shop);
  const score = shopScore(shop) === null ? null : Number(shopScore(shop));
  const time = shop.open ? `营业至 ${shop.hours.split(/[–—-]/).at(-1)}` : "已打烊";
  return `<li class="shop-row" data-shop="${shop.id}">
    <a href="#shop/${shop.id}" class="shop-image" aria-label="查看${safe(shop.name)}">${photo(shop)}</a>
    <div class="shop-copy">
      <h3><a href="#shop/${shop.id}">${safe(shop.name)}</a></h3>
      <div class="rating"><span class="stars" aria-hidden="true" style="--rating:${(score ?? 0) * 20}%"></span>
        <strong>${score === null ? "暂无评分" : score.toFixed(1)}</strong><span>人均 ¥${shop.price}</span></div>
      <div class="meta">${safe(shop.category)}<span>${safe(shop.district)}</span>
        <button type="button" class="distance" data-action="locate-shop" data-value="${shop.id}" aria-label="在地图上查看${safe(shop.name)}">${icon("map-pin")}${distance(shop)}</button>
      </div>
      ${offer && !offerStatus(offer) ?
        `<a class="coupon-link" href="#${offerRoute(offer)}">${icon("ticket")}${safe(offerLabel(offer))}${icon("chevron-right")}</a>` :
        `<span class="business-hours">${shop.open ? "营业中" : "已打烊"} · ${safe(shop.hours)}</span>`}
    </div>
    <div class="shop-actions">${favoriteButton(shop)}${offer && !offerStatus(offer) ? `<span class="${shop.open ? "is-open" : ""}">${safe(time)}</span>` : ""}</div>
  </li>`;
}

function shopResults() {
  const result = listShops();
  if (!result.some(item => item.id === selectedShop)) selectedShop = "";
  const filtered = search.category || search.query || search.open || search.offer || search.budget || search.district;
  return `<div class="listing">
    <header class="results-heading"><h1>${search.query.trim() ? "搜索结果" : "附近店铺"}</h1>
      <span class="small muted" aria-live="polite">${result.length} 家门店</span>
      ${filtered ? button("重置筛选", "reset-search", "", "plain") : ""}
      ${button(icon(showMap ? "list" : "map") + (showMap ? "列表" : "地图"), "toggle-map", "", "view-switch")}
    </header>
    ${result.length ? `<ul class="shop-list">${result.map(shopRow).join("")}</ul>` :
      `<div class="stack no-results">${empty("没有符合条件的门店")}${button("清除搜索和筛选", "reset-search", "", "compact")}</div>`}
    </div>
    <aside class="district-map" aria-label="附近门店示意图">
      <div class="map-art"><canvas aria-hidden="true"></canvas>
        ${result.map(shop => `<a href="#shop/${shop.id}" class="pin" data-shop="${shop.id}"
          style="left:${pinLocation(shop)[0]}%;top:${pinLocation(shop)[1]}%" aria-label="地图 · ${safe(shop.name)}">
          <span>${icon(({咖啡:"coffee", 烘焙:"croissant", 轻食:"utensils", 甜品:"croissant"})[shop.category] || "store")}</span>
          <b>${safe(shop.name)}</b></a>`).join("")}
      </div>
      <div class="map-key">${icon("map")}运河街区示意图</div>
      <div class="zoom">${button(icon("plus"), "zoom", "1", "plain", 'aria-label="放大地图"')}${button(icon("minus"), "zoom", "-1", "plain", 'aria-label="缩小地图"')}${button(icon("locate-fixed"), "zoom", "0", "plain", 'aria-label="重置地图"')}</div>
    </aside>`;
}

function discover() {
  return `<div class="explore">
    <div class="finder">
      <div class="search-line">
        ${button(icon("map-pin") + (search.district || "杭州 · 运河街区") + icon("chevron-down"), "location", "", "area-button", 'aria-label="切换街区"')}
        <form class="search" data-form="search">
          ${icon("search")}<input type="search" name="query" value="${safe(search.query)}" aria-label="搜索店铺" placeholder="搜店名、品类或街区" maxlength="50">
          <button type="submit" class="button primary">搜索</button>
        </form>
        ${button(icon("sliders-horizontal") + "帮我挑店", "recommend", "", "plain picker")}
      </div>
      <div class="filter-row">
        <div class="filters types" aria-label="门店分类"${live ? ' tabindex="0"' : ""}>${[["","layout-grid"],...(live ? state.categories : categories).map(name => [name, ({咖啡:"coffee",烘焙:"croissant",轻食:"utensils",甜品:"croissant"})[name] || "store"])].map(([name, symbol]) =>
          chip(icon(symbol) + (safe(name) || "全部品类"), "category", name, search.category === name)).join("")}</div>
        <div class="filters limits">
          ${chip("营业中", "open-only", "", search.open)}${chip("有券", "offers-only", "", search.offer)}
          <select name="budget" aria-label="人均预算">${options([["", "不限人均"], ["30", "¥30 内"], ["40", "¥40 内"], ["50", "¥50 内"]], search.budget)}</select>
          <select name="sort" aria-label="排序">${options([["distance", "距离优先"], ["score", "评分优先"], ["price", "人均优先"]], search.sort)}</select>
        </div>
      </div>
    </div>
    <section class="results ${showMap && listShops().length ? "map-view" : ""}" id="results" aria-label="门店结果">${shopResults()}</section>
  </div>`;
}

function savedPage() {
  const saved = state.saved.map(shopBy).filter(Boolean);
  return `<div class="page narrow stack">${portfolio ? heading("收藏的门店", "discover", "返回发现") : heading("收藏的门店", "me", "返回我的")}
    ${saved.length ? `<ul class="shop-list">${saved.map(shopRow).join("")}</ul>` : empty("还没有收藏门店")}</div>`;
}

function updateMapFocus(value) {
  const map = document.querySelector(".district-map");
  if (!map) return;
  for (const element of document.querySelectorAll("[data-shop]")) {
    element.classList.toggle("focused", element.dataset.shop === value);
  }
  const preferred = shopBy(selectedShop);
  const [x, y] = preferred ? pinLocation(preferred) : [50, 50];
  const art = map.querySelector(".map-art");
  art.style.transformOrigin = `${x}% ${y}%`;
  art.style.transform = `scale(${mapScale})`;
  art.style.setProperty("--counter-scale", 1 / mapScale);
  map.querySelector('[data-value="-1"]').disabled = mapScale <= 1;
  map.querySelector('[data-value="1"]').disabled = mapScale >= 1.6;
}

// Local diagram, with shop positions and street geometry in the same coordinate space.
function drawDistrict() {
  const canvas = document.querySelector(".map-art canvas");
  if (!canvas) return;
  canvas.width = 1200;
  canvas.height = 1440;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  function line(path, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(new Path2D(path));
  }
  function area(path, color) {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
  }
  ctx.fillStyle = "#f2efe6";
  ctx.fillRect(0,0,600,720);
  ctx.save();
  ctx.translate(62, -80);
  ctx.rotate(0.19);
  for (let row = 0; row < 13; row++) {
    for (let col = -1; col < 10; col++) {
      const x = col * 84 + (row % 3 === 0 ? 20 : 0);
      const y = row * 71;
      ctx.fillStyle = "#fdfcf8";
      ctx.fillRect(x, y, 84, 71);
      ctx.fillStyle = "#ece9e1";
      ctx.beginPath();
      ctx.roundRect(x+2,y+2,79,66,6);
      ctx.fill();
      ctx.fillStyle = "#e4e1d8";
      ctx.fillRect(x+9,y+10,42,18);
      ctx.fillRect(x+56,y+10,17,44);
      ctx.fillRect(x+10,y+34,30,23);
    }
  }
  ctx.restore();
  area("M0 190 L71 207 L100 277 L63 320 L0 294Z M310 535 L375 539 L390 648 L299 615Z M410 300 L531 269 L554 362 L435 387Z M45 509 L106 525 L90 565 L20 567Z M412 13 L478 21 L473 68 L393 57Z", "#d2e6c8");
  const canal = "M256 -20 C252 126 335 141 320 261 S295 396 363 460 S468 604 449 765";
  line(canal, 115, "#d2e5c8");
  line(canal, 78, "#afe0ed");
  line("M-15 418 Q134 438 188 384 T320 337", 30, "#b2dfea");
  line("M328 255 Q463 204 620 208", 22, "#b2dfea");
  const roads = [
    "M-30 342 L330 276 L632 240", "M-40 89 L187 136 L330 78 L620 124",
    "M103 -30 L130 147 L171 354 L149 488 L79 754", "M16 735 L44 473 L215 489 L291 449 L345 641 L628 661",
    "M475 -24 L462 247 L500 470 L572 736", "M-20 561 L261 604 L423 545 L634 473",
    "M-50 180 L152 202 L244 188", "M-20 481 L197 516 L297 488",
    "M393 10 L368 245 L395 381 L493 433 L617 420"
  ];
  roads.forEach((road, index) => {
    line(road, index < 6 ? 15 : 9, "#e2ded3");
    line(road, index < 6 ? 12 : 7, index === 4 ? "#fff1cd" : "#fffefa");
  });
  function label(text, x, y, angle, color = "#838779", size = 14) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(angle);
    ctx.font = `${size}px "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#ffffff77";
    ctx.strokeText(text,0,0);
    ctx.fillStyle = color;
    ctx.fillText(text,0,0);
    ctx.restore();
  }
  label("京 杭 大 运 河",332,399,1.02,"#497e99",17);
  label("拱 宸 桥",325,282,-0.15);
  label("小 河 路",143,430,-1.4);
  label("桥 西 直 街",150,136,.2);
  label("大 兜 路",497,396,1.4);
  label("运河广场",477,333,0,"#64835a");
  label("丽 水 路",468,202,-.05);
  label("小河公园",61,550,0,"#62845a");
  label("湖 墅 北 路",186,598,.15);
  label("长 征 桥",418,552,-.33);
  updateMapFocus(selectedShop);
}


function locationDialog() {
  open("选择街区", `<div class="stack">${live ? `${button("使用当前位置", "use-location", "", "primary")}${button("使用运河街区默认位置", "clear-location", "", "compact")}` : button("模拟定位到桥西直街", "set-district", "桥西直街", "primary")}
    <div class="row">${["", ...(live ? state.districts : districts)].map(name => chip(safe(name) || "全部街区", "set-district", name, search.district === name)).join("")}</div></div>`);
}

function shopPage(shop) {
  if (!shop) return `<div class="page narrow stack">${heading("找不到门店", "discover", "返回发现")}</div>`;
  const offers = live ? state.offers.filter(offer => offer.shop === shop.id && !offer.historyOnly) : [findOffer(shop)].filter(Boolean);
  const reviews = state.reviews.filter(review => review.shop === shop.id);
  const notes = state.notes.filter(note => note.shop === shop.id && !note.hidden);
  return `<div class="page narrow stack shop-detail">${heading("门店详情", "discover", "返回发现")}
    <section class="panel detail-intro">${photo(shop)}<div class="stack">
      <div class="row"><h2>${safe(shop.name)}</h2>${favoriteButton(shop)}${badge(shop.open ? "营业中" : "已打烊", shop.open ? "open" : "")}</div>
      <p><span class="score">${shopScore(shop) === null ? "暂无评分" : `${Number(shopScore(shop)).toFixed(1)} 分`}</span> · 人均 ¥${shop.price} · ${distance(shop)}</p><p class="small">${safe(shop.district)} · ${safe(shop.address)}</p>
      <p class="muted small">营业时间 ${safe(shop.hours)}</p>
    </div></section>
    <section class="panel stack shop-deal"><h2>到店优惠</h2>${offers.length ? offers.map(offer => `<div class="offer-card">
      <div class="offer-info"><strong>${safe(offerLabel(offer))}</strong><p class="small muted">核销时段 ${safe(offer.time)}<br>有效期至 ${localDate(offer.expires)}</p></div>
      ${link(offerStatus(offer) || "查看优惠", offerRoute(offer), "primary compact")}</div>`).join("") : empty("暂无到店优惠")}</section>
    <p class="shop-about">${safe(shop.about)}</p>
    <section class="panel stack reviews"><div class="between"><h2>门店评价</h2>${portfolio ? "" : button("写评价", "review", shop.id, "compact")}</div>
      ${reviews.length ? reviews.map(review => `<div class="note-row"><div class="row"><strong>${safe(review.nickname || "演示访客")}</strong>${badge(`${review.score} 分`)}${review.verified ? badge("已消费", "open") : ""}</div><p>${safe(review.body)}</p></div>`).join("") : '<p class="small muted">暂无文字评价</p>'}</section>
    <section class="panel stack"><h2>相关手记</h2>
      ${notes.length ? notes.map(note => `<div class="row between">${textLink(safe(note.title), `note/${note.id}/shop`)}<span class="small muted">${safe(authorName(note.author))}</span></div>`).join("") : empty("还没有关联手记")}</section>
  </div>`;
}

function activeClaim(offerId) {
  return state.vouchers.find(voucher => voucher.offer === offerId && !["cancelled", "failed", "refunded"].includes(voucherStatus(voucher)));
}
function offerPage(offer) {
  if (!offer || offer.historyOnly) return `<div class="page narrow stack">${heading("找不到优惠", "discover", "返回发现")}</div>`;
  const shop = shopBy(offer.shop);
  if (!shop) return `<div class="page narrow stack">${heading("找不到门店", "discover", "返回发现")}</div>`;
  const claim = activeClaim(offer.id);
  const status = offerStatus(offer);
  return `<div class="page narrow stack ticket-page">${heading("券详情", `shop/${shop.id}`, "返回门店")}
    <section class="panel stack"><div class="between"><div><h2>${safe(offer.title)}</h2><p class="muted small">${safe(shop.name)}</p></div>
      <strong class="price available-offer">${offer.price ? yuan(offer.price) : "免费领取"}</strong></div>
      <hr><dl class="about"><dt>适用门店</dt><dd>${safe(shop.name)} · ${safe(shop.address)}</dd>
        <dt>有效期</dt><dd>至 ${localDate(offer.expires)}（含当日）</dd><dt>核销时段</dt><dd>${safe(offer.time)}</dd>
        <dt>使用规则</dt><dd>${safe(offer.rules)}</dd><dt>剩余库存</dt><dd>${remaining(offer)} 张</dd></dl>
      ${status ? `<p class="notice">${status}</p>` : ""}
      ${portfolio ? '<a href="/try" class="button primary full">体验领取与核销</a>' :
        claim ? link("查看我的券", voucherRoute(claim), "primary full") : button(offer.price ? "抢购体验券" : "免费领券", "claim", offer.id, "primary full", status ? "disabled" : "")}
    </section></div>`;
}

function walletPage(active) {
  const tabs = [["available", "可使用"], ["pending", "待处理"], ["used", "已核销"], ["expired", "已过期"]];
  if (live && state.vouchers.some(item => item.status === "refunded")) tabs.push(["refunded", "已退款"]);
  const selection = tabs.some(([value]) => value === active) ? active : walletTab;
  const list = state.vouchers.filter(voucher => selection === "pending" ? ["queued", "unpaid"].includes(voucherStatus(voucher)) :
    voucherStatus(voucher) === selection);
  return `<div class="page narrow stack">${heading("我的券包", "me", "返回我的")}
    <div class="row" aria-label="券状态">${tabs.map(([value, label]) => chip(label, "wallet-tab", value, selection === value)).join("")}</div>
    ${list.length ? list.map(voucher => {
      const offer = offerBy(voucher.offer) || voucher;
      return `<section class="panel offer-card wallet-ticket">
        <div class="offer-info"><strong>${safe(offer.title)}</strong><p class="muted small">${safe(shopBy(voucher.shop)?.name || voucher.shopName || "")}${voucher.expires ? ` · ${localDate(voucher.expires)} 前可用` : ""}</p>
          <div>${badge(statusNames[voucherStatus(voucher)], voucherStatus(voucher) === "available" ? "open" : "")}</div></div>
        ${link("查看券", voucherRoute(voucher), "compact")}</section>`;
    }).join("") : `<div class="panel stack">${empty("当前没有这类券")}${link("去发现门店", "discover", "primary")}</div>`}
    ${state.vouchers.some(item => voucherStatus(item) === "cancelled") ? `<section class="panel stack"><h2>已取消的券单</h2>${state.vouchers.filter(item => voucherStatus(item) === "cancelled").map(item => textLink(safe(offerBy(item.offer)?.title || item.title), voucherRoute(item))).join("")}</section>` : ""}
  </div>`;
}

function voucherPage(voucher) {
  if (!voucher) return `<div class="page narrow stack">${heading("找不到券", "wallet", "返回券包")}</div>`;
  const offer = offerBy(voucher.offer) || voucher;
  const shop = shopBy(voucher.shop) || { name: voucher.shopName || "—", address: "" };
  const code = live ? voucher.pin?.code : voucher.code;
  const status = voucherStatus(voucher);
  if (status === "queued") queueTimer = live ? setTimeout(loadPage, 1000)
    : setTimeout(render, Math.max(25, voucher.readyAt - Date.now() + 30));
  const walletSection = ["unpaid", "queued"].includes(status) ? "pending" : status === "cancelled" ? "available" : status;
  return `<div class="page narrow stack ticket-page">${heading("券单详情", `wallet/${walletSection}`, "返回券包")}
    <section class="panel stack">
      <div class="between"><h2>${safe(offer.title)}</h2>${badge(statusNames[status], status === "available" ? "open" : status === "unpaid" ? "warn" : "")}</div>
      <dl class="about"><dt>适用门店</dt><dd>${safe(shop.name)} · ${safe(shop.address)}</dd><dt>券到期日</dt><dd>${localDate(voucher.expires ?? offer.expires)}</dd>
        <dt>核销时段</dt><dd>${safe(offer.time)}</dd><dt>使用规则</dt><dd>${safe(offer.rules)}</dd></dl>
      ${status === "queued" ? '<p class="notice" role="status">已受理，正在分配库存。离开后可从券包的「待处理」回来查看。</p>' : ""}
      ${status === "unpaid" ? `<p class="notice">模拟支付 ${yuan(voucher.paidPrice)} · 不会扣款。请在 ${dateTime(voucher.payBy)} 前完成。</p>
        ${button("确认模拟付款", "pay", voucher.id, "primary full")} ${button("取消券单", "cancel-voucher", voucher.id)}` : ""}
      ${status === "available" ? `<div class="code-panel stack"><div><p class="small muted">请向店员出示核销码</p><p class="code">${safe(code || "—")}</p></div>
        ${code ? button("复制券码", "copy-code", code, "compact") : ""}</div>${button("前往商户核销", "open-merchant", voucher.id, "compact")} ${live ? button("刷新券状态", "refresh-voucher", "", "compact") : ""}` : ""}
      ${status === "used" ? `<p class="notice">已于 ${dateTime(voucher.usedAt)} 在 ${safe(shop.name)} 核销。</p>` : ""}
      ${status === "expired" ? '<p class="notice">券已过期，当前无法核销。</p>' : ""}
      ${status === "cancelled" ? '<p class="notice">券单已取消，库存已释放。</p>' : ""}
      ${status === "paid" && voucher.heldId ? link("查看已发放的券", "voucher/" + voucher.heldId, "primary full") : ""}
      ${status === "refunded" ? '<p class="notice">券单已退款，当前无法核销。</p>' : ""}
      ${status === "failed" ? '<p class="notice">抢购未成功，请返回活动页面查看。</p>' : ""}
      ${status === "available" && voucher.refundOrder ? button("模拟退款", "refund", voucher.refundOrder, "compact") : ""}
    </section>
  </div>`;
}

function claimOffer(offerId) {
  if (!requireLogin()) return;
  const offer = offerBy(offerId);
  if (!offer) return;
  const existing = activeClaim(offerId);
  if (existing) return push(`voucher/${existing.id}`);
  if (offerStatus(offer)) return toast("活动当前不可领取。");
  const time = Date.now();
  const voucher = {
    id: id(), offer: offer.id, shop: offer.shop, created: time, price: offer.price,
    paidPrice: offer.price, status: offer.price ? "queued" : "available",
    readyAt: time + 1400, payBy: time + 15 * 60 * 1000, expires: offer.expires,
    code: `XL${String(state.vouchers.length + 1).padStart(6, "0")}`, usedAt: 0
  };
  state.vouchers.unshift(voucher);
  save();
  walletTab = offer.price ? "pending" : "available";
  push(`voucher/${voucher.id}`);
  toast(offer.price ? "抢购已受理" : "领券成功");
}

function authorName(id) { return (live ? state.authorNames[id] : authorNames[id]) || "街区用户"; }

const sharedAuthors = { amian: ["xiaolu", "zhou"], xiaolu: ["amian"], zhou: ["amian", "xiaolu"] };

function followButton(author) {
  if (portfolio) return "";
  if (author === "self") return "";
  const following = state.following.includes(author);
  return button(following ? "已关注" : "关注", "follow", author, following ? "compact" : "primary compact",
    `aria-pressed="${following}"`);
}

function noteCard(note) {
  const shop = shopBy(note.shop) || { id: note.shop, name: note.shopName || "门店", district: "" };
  const liked = live ? note.liked : state.likes.includes(note.id);
  return `<article class="panel stack">
    <div class="between"><div class="row">${portfolio ? safe(authorName(note.author)) : textLink(safe(authorName(note.author)), `author/${note.author}`)}<span class="muted small">${dateTime(note.date)}</span></div>${followButton(note.author)}</div>
    <div class="note-thumb"><div class="stack"><h3>${textLink(safe(note.title), `note/${note.id}`)}</h3>
      <p class="small">${safe(note.body.slice(0, 86))}${note.body.length > 86 ? "…" : ""}</p><span class="small muted">${safe(shop.name)} · ${safe(shop.district)}</span></div>
      ${note.photo !== undefined || note.image || note.images?.length ? photo(note) : ""}</div>
    <div class="row">${portfolio ? `<span class="small muted">${note.likes} 人点赞</span>` : button(`${liked ? "已点赞" : "点赞"} ${note.likes + (live ? 0 : Number(liked))}`, "like", note.id, "compact", `aria-pressed="${liked}"`)}
      ${link("查看手记", `note/${note.id}`, "compact")}</div>
  </article>`;
}

function notesPage() {
  const list = live ? state.feed.map(noteBy).filter(Boolean) : state.notes.filter(note => !note.hidden && (noteTab === "nearby" || state.following.includes(note.author)));
  return `<div class="page narrow stack"><div class="between"><h1>街区手记</h1>${portfolio ? "" : button("发手记", "write-note", "", "primary")}</div>
    <nav class="row" aria-label="手记分类">${chip("附近", "note-tab", "nearby", noteTab === "nearby")}${portfolio ? "" : chip("关注动态", "note-tab", "following", noteTab === "following")}</nav>
    ${list.length ? list.map(noteCard).join("") : portfolio ? empty("暂无手记") : `<section class="panel stack">${empty("关注作者后，可在这里查看动态")}${button("看看附近手记", "note-tab", "nearby", "compact")}</section>`}
  </div>`;
}
function commentsPanel(note) {
  return `<section class="panel stack"><h2>评论</h2>
    ${note.comments?.length ? note.comments.map(item => `<div class="note-row"><strong>${safe(item.nickname)}</strong><p>${safe(item.content)}</p></div>`).join("") : empty("暂无评论")}
    ${portfolio ? "" : `<form class="stack" data-form="comment" data-id="${note.id}"><label class="field"><span>写评论</span><textarea name="body" rows="2" maxlength="500" required></textarea></label>
      <p class="error" data-error aria-live="polite"></p><button type="submit" class="button compact">发表评论</button></form>`}
  </section>`;
}
function notePage(note, source) {
  if (!note || note.hidden) return `<div class="page narrow stack">${heading("手记暂不可查看", "notes", "返回手记")}</div>`;
  const shop = shopBy(note.shop) || { id: note.shop, name: note.shopName || "门店", district: "" };
  const liked = live ? note.liked : state.likes.includes(note.id);
  return `<div class="page narrow stack">${heading("手记详情", source === "shop" ? `shop/${note.shop}` : "notes", source === "shop" ? "返回门店" : "返回手记")}
    <article class="panel stack"><div class="between"><div class="row">${portfolio ? safe(authorName(note.author)) : textLink(safe(authorName(note.author)), `author/${note.author}`)}<span class="small muted">${dateTime(note.date)}</span></div>${followButton(note.author)}</div>
      <h2>${safe(note.title)}</h2><p class="note-body">${safe(note.body)}</p>
      ${note.photo !== undefined || note.image || note.images?.length ? photo(note, "note-photo") : ""}
      ${textLink(`关联门店 · ${safe(shop.name)}`, `shop/${shop.id}`)}
      <hr><div class="row">${portfolio ? `<span class="small muted">${note.likes} 人点赞</span>` : button(`${liked ? "已点赞" : "点赞"} ${note.likes + (live ? 0 : Number(liked))}`, "like", note.id, "compact", `aria-pressed="${liked}"`)}
      ${portfolio ? "" : note.author !== "self" ? button("举报手记", "report", note.id, "compact") : live ? button("删除手记", "remove-note", note.id, "compact") : ""}</div>
    </article>${live ? commentsPanel(note) : ""}</div>`;
}
function authorPage(author) {
  const name = live ? state.authorNames[author] : authorNames[author];
  if (!name) return `<div class="page narrow stack">${heading("找不到作者", "notes", "返回手记")}</div>`;
  const list = live ? (state.authorFeed || []).map(noteBy).filter(Boolean) : state.notes.filter(note => !note.hidden && note.author === author);
  const common = live ? state.commonAuthors || [] : (sharedAuthors[author] || []).filter(other => state.following.includes(other)).map(authorName);
  return `<div class="page narrow stack">${heading("作者主页", "notes", "返回手记")}
    <section class="panel stack"><div class="between"><h2>${safe(name)}</h2>${followButton(author)}</div>
      ${author === "self" ? "" : `<p class="small muted">共同关注${common.length ? ` · ${common.map(safe).join("、")}` : " · 暂无"}</p>`}</section>
    <h2>${author === "self" ? "我的手记" : "发布的手记"}</h2>${list.length ? list.map(noteCard).join("") : empty("还没有发布手记")}
  </div>`;
}
function editNotePage() {
  return `<div class="page narrow stack">${heading("发布手记", "notes", "返回手记")}
    <form class="panel stack" data-form="note">
      ${field("标题", "title", "", 'required maxlength="50"')}
      ${selectField("关联门店", "shop", (live ? state.writingShops : state.shops).map(shop => [shop.id, shop.name]), (live ? state.writingShops : state.shops)[0]?.id)}
      <label class="field"><span>正文</span><textarea name="body" rows="6" maxlength="800" required placeholder="写下你的到店体验"></textarea></label>
      <label class="field"><span>配图（选填，500 KB 以内）</span><input name="image" type="file" accept="image/jpeg,image/png${live ? "" : ",image/webp"}"></label>
      <p class="error" data-error aria-live="polite"></p><button type="submit" class="button primary">发布手记</button>
    </form></div>`;
}

function streak() {
  if (live) return state.sign?.streak ?? 0;
  const today = new Date();
  if (!state.checks.includes(localDate(today))) today.setDate(today.getDate() - 1);
  let count = 0;
  while (state.checks.includes(localDate(today))) {
    count++;
    today.setDate(today.getDate() - 1);
  }
  return count;
}
function checkinPage() {
  const checked = live ? state.sign?.signed : state.checks.includes(localDate(Date.now()));
  return `<div class="page narrow stack">${heading("每日签到", "me", "返回我的")}
    <section class="panel stack"><div class="between"><div><h2>连续签到 ${streak()} 天</h2><p class="small muted">${live ? "本机记录" : "累计签到"} ${state.checks.length} 天</p></div>
      ${button(checked ? "今日已签到" : "立即签到", "checkin", "", "primary", checked ? "disabled" : "")}</div></section>
    <section class="panel stack"><h2>签到记录</h2>${state.checks.length ? [...state.checks].reverse().map(day => `<p>${day} ${badge("已签到", "open")}</p>`).join("") : empty("还没有签到记录")}</section>
  </div>`;
}
function activityPanel() {
  const notices = state.notifications || [], reports = state.myReports || [];
  if (!notices.length && !reports.length) return "";
  const labels = { VOUCHER_ISSUED: "优惠券已到账", VOUCHER_REDEEMED: "优惠券已核销",
    VOUCHER_REFUNDED: "优惠券已退款", REPORT_RESOLVED: "举报已有处理结果",
    PENDING: "待处理", DISMISSED: "维持展示", REMOVED: "已下架" };
  return `<section class="panel stack"><h2>通知与举报进度</h2>
    ${notices.map(item => `<p>${safe(labels[item.eventType] || "业务通知")}</p>`).join("")}
    ${reports.map(item => `<p>${safe(item.reason)} · ${safe(labels[item.status])}${item.decisionNote ? " · " + safe(item.decisionNote) : ""}</p>`).join("")}
  </section>`;
}
function mePage() {
  return `<div class="page narrow stack">${heading("我的")}
    <section class="panel between"><div><h2>${state.loggedIn ? safe(live ? state.viewer?.nickname : "演示访客") : "未登录"}</h2>
      ${state.loggedIn ? '<p class="muted small">本地演示账号</p>' : ""}</div>
      ${button(state.loggedIn ? "退出登录" : "登录演示账号", state.loggedIn ? "logout" : "login", "", "compact")}</section>
    <section class="panel">
      <div class="profile-row between">${textLink("我的券包", "wallet")}<span class="muted small">${state.loggedIn ? live ? state.walletCount || 0 : state.vouchers.filter(item => voucherStatus(item) === "available").length : 0} 张可用</span></div>
      <div class="profile-row between">${textLink("每日签到", "checkin")}<span class="muted small">${state.loggedIn ? `连续 ${streak()} 天` : "登录后可签到"}</span></div>
      <div class="profile-row between">${textLink("我的关注", "following")}<span class="muted small">${state.loggedIn ? state.following.length : 0} 位作者</span></div>
      <div class="profile-row">${textLink("收藏的门店", "saved")}</div>
      <div class="profile-row">${textLink("我的手记", "author/self")}</div>
      ${live && state.viewer?.role !== "PLATFORM" ? '<div class="profile-row"><a class="text-link" href="/merchant/apply">商户入驻</a></div>' : ""}
      ${live && state.viewer?.role === "PLATFORM" ? '<div class="profile-row"><a class="text-link" href="#platform">平台待办</a></div>' : ""}
    </section>${live ? activityPanel() : ""}</div>`;
}
function followingPage() {
  return `<div class="page narrow stack">${heading("我的关注", "me", "返回我的")}
    <section class="panel stack">${state.following.length ? state.following.map(author => `<div class="between profile-row">
      ${textLink(safe(authorName(author)), `author/${author}`)}${followButton(author)}</div>`).join("") :
      `${empty("还没有关注的作者")}${link("发现手记", "notes", "compact")}`}</section></div>`;
}
function authPage(title) {
  return `<div class="page narrow stack">${heading(title, "me", "返回我的")}
    <section class="panel stack">${empty("请登录演示账号后继续。")}${button("登录演示账号", "login", "", "primary")}</section></div>`;
}

function workFrame(content, page, platform = false) {
  return `<header class="top work-top"><div class="shell top-inner"><a class="brand" href="#${platform ? "platform" : "merchant/redeem"}">
    <span class="mark" aria-hidden="true">巷</span>${platform ? "平台待办" : live ? '<h1 style="font:inherit">商户工作台</h1>' : "商户工作台"}</a>
    <div class="header-actions">${link(platform ? "商户端" : "平台端", platform ? "merchant/redeem" : "platform", "compact")}
      ${link("返回顾客端", "discover", "compact")}</div></div></header>
    <main class="shell page stack" tabindex="-1" id="main">
      ${demoBanner()}
      ${platform ? live ? '<nav class="work-tabs"><a class="chip" href="/platform/onboarding">入驻审核</a><a class="chip" href="/platform/operations">门店与运行记录</a></nav>' : "" : `<div class="panel between"><div><h1>${safe(shopBy(state.merchant)?.name)}</h1><p class="small muted">${live ? "授权经营门店" : "本地商户演示"}</p></div>
        ${selectField(live ? "授权门店" : "演示门店", "merchant", (live ? state.merchantShops : state.shops).map(shop => [shop.id, shop.name]), state.merchant)}</div>
        <nav class="work-tabs" aria-label="商户导航">${[["redeem", "到店核销"], ["offers", "券活动"], ["orders", "券订单"], ["profile", "门店资料"]].map(([id, label]) =>
          `<a class="chip" href="#merchant/${id}" ${page === id ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`}
      ${content}
    </main>`;
}
function dataTable(columns, rows, fallback) {
  return rows.length ? `<div class="table-scroll" tabindex="0" aria-label="${columns[0]}数据表"><table>
    <thead><tr>${columns.map(column => `<th scope="col">${column}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(value => `<td>${value}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : empty(fallback);
}
function redeemCheck() {
  if (live) {
    if (state.redeemError) return { error: state.redeemError };
    const item = state.redeemResult;
    if (!item || item.status !== "USABLE") return {};
    return { voucher: { id: item.id, offer: String(item.voucherId), code: item.code, title: item.title,
      shop: String(item.shopId), expires: Date.parse(item.usableUntil) } };
  }
  const code = redeemCode.trim().toUpperCase();
  if (!/^XL[0-9]{6}$/.test(code)) return { error: "请输入完整的券码，例如 XL000001。" };
  const voucher = state.vouchers.find(item => item.code === code);
  if (!voucher) return { error: "找不到该券，请核对券码。" };
  if (voucher.shop !== state.merchant) return { error: `该券限 ${shopBy(voucher.shop).name} 使用，请核对适用门店。` };
  const status = voucherStatus(voucher);
  if (status === "used") return { error: `该券已于 ${dateTime(voucher.usedAt)} 核销，无需重复操作。` };
  if (status !== "available") return { error: `当前状态为「${statusNames[status]}」，无法核销。` };
  return { voucher };
}
function redeemPage() {
  const records = state.vouchers.filter(voucher => voucher.shop === state.merchant && voucher.status === "used");
  const result = redeemChecked ? redeemCheck() : null;
  return `<div class="work-grid">
    <section class="panel stack"><h2>到店核销</h2>
      <form class="stack" data-form="redeem-check">
        ${field("券码", "code", redeemCode, 'required maxlength="24" autocomplete="off" autocapitalize="characters" placeholder="输入顾客券详情中的券码"')}
        <button type="submit" class="button primary">校验券码</button>
      </form>
      ${result?.error ? `<p class="notice" role="status">${safe(result.error)}</p>` : ""}
      ${result?.voucher ? `<div class="stack" id="valid-voucher"><hr><div class="between"><strong>${safe(offerBy(result.voucher.offer)?.title || result.voucher.title)}</strong>${badge("可核销", "open")}</div>
        <p class="small muted">${safe(result.voucher.code)} · ${safe(shopBy(result.voucher.shop)?.name)} · ${localDate(result.voucher.expires)} 前可用</p>
        ${button("确认核销", "redeem", result.voucher.id, "primary full")}</div>` : ""}
    </section>
    <section class="panel stack"><div class="between"><h2>核销记录</h2><span class="small muted">${records.length} 张</span></div>
      ${dataTable(["券码", "券名", "核销时间"], records.map(voucher => [safe(voucher.code || "—"), safe(offerBy(voucher.offer)?.title || voucher.title), dateTime(voucher.usedAt)]), "暂无核销记录")}
    </section>
  </div>`;
}
function merchantOffersPage() {
  const offers = live ? state.merchantOffers : state.offers.filter(offer => offer.shop === state.merchant);
  return `<section class="panel stack">${live ? '<div class="between"><h2>券活动</h2><a href="/merchant/manage" class="button compact">发布活动</a></div>' : "<h2>券活动</h2>"}${dataTable(["活动", "售价", "库存 / 剩余", "状态", "操作"], offers.map(offer => [
    safe(offer.title), offer.price ? yuan(offer.price) : "免费", `${offer.stock} / ${remaining(offer)}`,
    badge(offerStatus(offer) || "开放领取", offerStatus(offer) ? "warn" : "open"),
    button("编辑库存", "offer-edit", offer.id, "compact")
  ]), "当前门店没有优惠活动")}</section>`;
}
function merchantOrdersPage() {
  const list = state.vouchers.filter(voucher => voucher.shop === state.merchant);
  return `<section class="panel stack"><h2>券订单</h2>${dataTable(["券", "申请时间", "金额", "状态"], list.map(voucher => [
    safe(offerBy(voucher.offer)?.title || voucher.title), dateTime(voucher.created), voucher.price ? yuan(voucher.price) : "免费",
    badge(statusNames[voucherStatus(voucher)])
  ]), "暂无券订单")}</section>`;
}
function merchantProfilePage() {
  const shop = shopBy(state.merchant);
  return `<section class="panel narrow stack"><h2>门店资料</h2>
    <form class="stack" data-form="shop">
      ${field("门店地址", "address", shop.address, 'required maxlength="60"')}
      ${field("营业时间", "hours", shop.hours, 'required maxlength="24"')}
      <label class="field"><span>到店信息</span><textarea name="about" rows="3" maxlength="200">${safe(shop.about)}</textarea></label>
      <label><input type="checkbox" name="open" ${(live ? shop.status === "PUBLISHED" : shop.open) ? "checked" : ""}> 显示营业中</label>
      <p class="error" data-error aria-live="polite"></p><button type="submit" class="button primary">保存门店资料</button>
    </form></section>`;
}
function platformPage() {
  return workFrame(`<section class="panel stack"><h1>举报待办</h1>
    ${dataTable(["举报对象", "举报原因", "状态", "处理时间", "操作"], state.reports.map(report => [
      safe(noteBy(report.note)?.title || report.title), safe(report.reason), badge(report.result || "待处理", report.result ? "" : "warn"),
      report.time ? dateTime(report.time) : "—",
      report.result ? safe(report.comment) : button("查看举报", "review-report", report.id, "compact")
    ]), live ? "暂无举报" : "暂无举报。可从顾客端手记详情提交一条演示举报。")}
    </section>`, "platform", true);
}

let loadingPage = 0;
async function loadPage(resetScroll = false) {
  if (!live) return render(resetScroll);
  clearTimeout(queueTimer);
  const generation = ++loadingPage;
  const current = path();
  try {
    const patch = await live.load(current);
    if (generation !== loadingPage) return;
    Object.assign(state, patch);
    render(resetScroll);
  } catch (error) {
    if (generation !== loadingPage) return;
    app.innerHTML = customer("discover", `<div class="page narrow stack" role="alert">${empty(safe(error.message))}
      ${button("重新加载", "reload", "", "compact")}</div>`);
  }
}

function render(resetScroll = false) {
  clearTimeout(queueTimer);
  const { page, value, source } = path();
  if (live && page === "merchant" && !state.merchant) {
    app.innerHTML = customer("me", authPage("商户工作台"));
  } else if (live && page === "platform" && state.viewer?.role !== "PLATFORM") {
    app.innerHTML = customer("me", authPage("平台待办"));
  } else if (page === "platform") app.innerHTML = platformPage();
  else if (page === "merchant") {
    const pages = { redeem: redeemPage, offers: merchantOffersPage, orders: merchantOrdersPage, profile: merchantProfilePage };
    const workPage = Object.hasOwn(pages, value) ? value : "redeem";
    app.innerHTML = workFrame(pages[workPage](), workPage);
  } else {
    const contents = {
      discover, saved: savedPage, shop: () => shopPage(shopBy(value)), offer: () => offerPage(offerBy(value)),
      order: () => state.loggedIn ? voucherPage(voucherBy(value)) : authPage("券单详情"),
      voucher: () => state.loggedIn ? voucherPage(voucherBy(value)) : authPage("券单详情"),
      wallet: () => state.loggedIn ? walletPage(value) : authPage("我的券包"),
      notes: notesPage, note: () => notePage(noteBy(value), source),
      author: () => value !== "self" || state.loggedIn ? authorPage(value) : authPage("我的手记"),
      write: () => state.loggedIn ? editNotePage() : authPage("发布手记"),
      checkin: () => state.loggedIn ? checkinPage() : authPage("每日签到"),
      following: () => state.loggedIn ? followingPage() : authPage("我的关注"), me: mePage
    };
    const active = ["notes", "note", "author", "write"].includes(page) ? "notes" :
      ["wallet", "voucher", "order", "me", "saved", "checkin", "following"].includes(page) ? "me" : "discover";
    app.innerHTML = customer(active, (Object.hasOwn(contents, page) ? contents[page] : discover)());
  }
  if (page === "discover") drawDistrict();
  if (resetScroll) window.scrollTo(0, page === "discover" ? discoverScroll : 0);
}

function formError(form, message) {
  form.querySelector("[data-error]").textContent = message;
}
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", reject);
    reader.readAsDataURL(file);
  });
}
function updateSearch() {
  const result = document.querySelector("#results");
  if (!result) return;
  result.innerHTML = shopResults();
  result.classList.toggle("map-view", showMap && Boolean(result.querySelector(".shop-row")));
  drawDistrict();
}
function filterClick(update, action, value = "") {
  update();
  render();
  [...document.querySelectorAll(`[data-action="${action}"]`)].find(control => (control.dataset.value || "") === value)?.focus({ preventScroll: true });
}
function submitRedemption(expectedId) {
  state = load();
  const checked = redeemCheck();
  if (!redeemChecked || checked.error || checked.voucher.id !== expectedId) {
    render();
    return toast(checked.error || "券状态已变化，请重新校验。");
  }
  checked.voucher.status = "used";
  checked.voucher.usedAt = Date.now();
  save();
  redeemChecked = false;
  redeemCode = "";
  render();
  toast("核销成功，券包已更新");
}

const actions = {
  "toggle-map": () => {
    showMap = !showMap;
    mapScale = 1;
    render();
  },
  "zoom": value => {
    mapScale = Number(value) ? Math.min(1.6, Math.max(1, mapScale + Number(value) * .3)) : 1;
    updateMapFocus(selectedShop);
  },
  "locate-shop": value => {
    selectedShop = value;
    showMap = true;
    mapScale = 1;
    if (path().page !== "discover") {
      search = { ...initialSearch };
      push("discover");
      return;
    }
    render();
    const map = document.querySelector(".district-map");
    if (window.matchMedia("(max-width:880px)").matches) map.scrollIntoView({ block: "center" });
    map.querySelector(".focused")?.focus({ preventScroll: true });
  },
  "favorite": value => {
    if (!requireLogin() || !shopBy(value)) return;
    const saved = state.saved.includes(value);
    state.saved = saved ? state.saved.filter(item => item !== value) : [...state.saved, value];
    save();
    render();
    toast(saved ? "已取消收藏" : "已收藏到我的门店");
  },
  close,
  "location": locationDialog,
  "set-district": value => { search.district = value; close(); render(); },
  "category": value => filterClick(() => { search.category = value; }, "category", value),
  "open-only": () => filterClick(() => { search.open = !search.open; }, "open-only"),
  "offers-only": () => filterClick(() => { search.offer = !search.offer; }, "offers-only"),
  "reset-search": () => { search = { ...initialSearch }; render(); },
  "recommend": () => open("帮我挑店", `<form class="stack" data-form="recommend">
    ${selectField("想找什么", "category", [["", "不限品类"], ...categories.map(name => [name, name])], search.category)}
    ${selectField("人均预算", "budget", [["", "不限预算"], ["30", "¥30 内"], ["40", "¥40 内"], ["50", "¥50 内"]], search.budget)}
    <button class="button primary" type="submit">查看营业中的结果</button></form>`),
  "claim": claimOffer,
  "pay": value => {
    if (!requireLogin()) return;
    const voucher = voucherBy(value);
    if (!voucher || voucherStatus(voucher) !== "unpaid") return toast("付款状态已变化，请重新查看。");
    voucher.status = "available";
    walletTab = "available";
    save();
    render();
    toast("模拟付款成功");
  },
  "cancel-voucher": value => {
    if (!requireLogin()) return;
    const voucher = voucherBy(value);
    if (!voucher || !["queued", "unpaid"].includes(voucherStatus(voucher))) return;
    voucher.status = "cancelled";
    save();
    render();
    toast("券单已取消");
  },
  "wallet-tab": value => { walletTab = value; push(`wallet/${value}`); },
  "copy-code": async value => {
    try {
      await navigator.clipboard.writeText(value);
      toast("已复制券码");
    } catch {
      const code = document.querySelector(".code");
      if (!code) return;
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      toast("券码已选中，可手动复制");
    }
  },
  "open-merchant": value => {
    const voucher = voucherBy(value);
    if (!voucher) return;
    state.merchant = voucher.shop;
    redeemCode = voucher.code;
    redeemChecked = false;
    save();
    push("merchant/redeem");
  },
  "redeem": submitRedemption,
  "offer-edit": value => {
    const offer = offerBy(value);
    if (!offer || offer.shop !== state.merchant) return;
    open("编辑券活动", `<form class="stack" data-form="offer" data-id="${offer.id}">
      ${field("总库存", "stock", offer.stock, 'type="number" min="0" max="500" required')}
      <label><input type="checkbox" name="enabled" ${offer.enabled ? "checked" : ""}> 开放领取</label>
      <p class="error" data-error aria-live="polite"></p><button class="button primary" type="submit">保存活动</button></form>`);
  },
  "note-tab": value => { noteTab = value; render(); },
  "write-note": () => { if (requireLogin()) push("write"); },
  "like": value => {
    if (!requireLogin() || !noteBy(value) || noteBy(value).hidden) return;
    state.likes = state.likes.includes(value) ? state.likes.filter(item => item !== value) : [...state.likes, value];
    save();
    render();
  },
  "follow": value => {
    if (!requireLogin() || value === "self" || !Object.hasOwn(authorNames, value)) return;
    const active = state.following.includes(value);
    state.following = active ? state.following.filter(author => author !== value) : [...state.following, value];
    save();
    render();
    toast(active ? "已取消关注" : `已关注${authorNames[value]}`);
  },
  "checkin": () => {
    if (!requireLogin()) return;
    const today = localDate(Date.now());
    if (!state.checks.includes(today)) state.checks.push(today);
    save();
    render();
    toast("今日签到成功");
  },
  "login": () => { state.loggedIn = true; close(); save(); render(); toast("已登录演示账号"); },
  "logout": () => { state.loggedIn = false; save(); render(); },
  "review": value => {
    if (!requireLogin()) return;
    open("发布门店评价", `<form class="stack" data-form="review" data-id="${value}">
      ${selectField("评分", "score", [5, 4, 3, 2, 1].map(score => [String(score), `${score} 分`]), "5")}
      <label class="field"><span>到店评价</span><textarea name="body" rows="3" maxlength="240" required></textarea></label>
      <p class="error" data-error aria-live="polite"></p><button class="button primary" type="submit">发布评价</button></form>`);
  },
  "report": value => {
    if (!requireLogin()) return;
    open("举报手记", `<form class="stack" data-form="report" data-id="${value}">
      ${selectField("原因", "reason", [["内容不实", "内容不实"], ["广告或垃圾信息", "广告或垃圾信息"], ["其他", "其他"]], "内容不实")}
      ${field("补充说明", "extra", "", 'maxlength="100"')}
      <button type="submit" class="button primary">提交举报</button></form>`);
  },
  "review-report": value => {
    const report = state.reports.find(item => item.id === value);
    if (!report || report.result) return;
    const note = noteBy(report.note);
    open("处理举报", `<form class="stack" data-form="review-report" data-id="${value}">
      <div><strong>${safe(note.title)}</strong><p class="small muted">${safe(note.body)}</p><p>举报原因 · ${safe(report.reason)}</p></div>
      ${selectField("处理结果", "result", [["维持展示", "维持展示"], ["已下架", "下架手记"]], "维持展示")}
      ${field("处理说明", "comment", "", 'required maxlength="100"')}
      <p class="error" data-error aria-live="polite"></p><button type="submit" class="button primary">记录结果</button></form>`);
  }
};

const forms = {
  "search": (_form, data) => {
    search.query = data.get("query");
    updateSearch();
  },
  "recommend": (_form, data) => {
    search.category = data.get("category");
    search.budget = data.get("budget");
    search.open = true;
    search.query = "";
    close();
    render();
  },
  "redeem-check": (_form, data) => {
    redeemCode = data.get("code").trim().toUpperCase();
    redeemChecked = true;
    render();
  },
  "offer": (form, data) => {
    const offer = offerBy(form.dataset.id);
    if (!offer || offer.shop !== state.merchant) return;
    const stock = Number(data.get("stock"));
    const issued = state.vouchers.filter(voucher => voucher.offer === offer.id && voucherStatus(voucher) !== "cancelled").length;
    if (stock < issued) return formError(form, `库存不能低于已发放或已锁定的 ${issued} 张。`);
    offer.stock = stock;
    offer.enabled = data.has("enabled");
    close();
    save();
    render();
    toast("活动已更新");
  },
  "shop": (form, data) => {
    const shop = shopBy(state.merchant);
    const address = data.get("address").trim();
    const hours = data.get("hours").trim();
    if (!address || !hours) return formError(form, "请填写地址和营业时间。");
    Object.assign(shop, { address, hours, about: data.get("about").trim(), open: data.has("open") });
    save();
    render();
    toast("门店资料已保存");
  },
  "note": async (form, data) => {
    if (!requireLogin()) return;
    const title = data.get("title").trim();
    const body = data.get("body").trim();
    if (!title || !body) return formError(form, "请填写标题和正文。");
    const file = data.get("image");
    let image;
    if (file.size) {
      if (file.size > 512000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        return formError(form, "请选择不大于 500 KB 的 JPG、PNG 或 WebP 图片。");
      }
      const submit = form.querySelector("button[type=submit]");
      submit.disabled = true;
      try { image = await readImage(file); }
      catch { return formError(form, "读取图片失败，请重新选择。"); }
      finally { submit.disabled = false; }
      if (!form.isConnected) return;
    }
    const note = { id: id(), author: "self", title, body, shop: data.get("shop"), image, likes: 0, date: Date.now(), hidden: false };
    state.notes.unshift(note);
    noteTab = "nearby";
    save();
    push(`note/${note.id}`);
    toast("手记已发布");
  },
  "review": (form, data) => {
    if (!requireLogin()) return;
    const body = data.get("body").trim();
    if (!body) return formError(form, "请填写评价内容。");
    state.reviews.unshift({ shop: form.dataset.id, score: Number(data.get("score")), body, time: Date.now() });
    close();
    save();
    render();
    toast("评价已发布");
  },
  "report": (form, data) => {
    if (!requireLogin() || !noteBy(form.dataset.id)) return;
    const reason = [data.get("reason"), data.get("extra").trim()].filter(Boolean).join(" · ");
    state.reports.unshift({ id: id(), note: form.dataset.id, reason, result: "", time: 0 });
    close();
    save();
    toast("举报已提交");
  },
  "review-report": (form, data) => {
    const report = state.reports.find(item => item.id === form.dataset.id);
    if (!report || report.result) return;
    const comment = data.get("comment").trim();
    if (!comment) return formError(form, "请输入处理说明。");
    Object.assign(report, { result: data.get("result"), comment, time: Date.now() });
    if (report.result === "已下架") noteBy(report.note).hidden = true;
    close();
    save();
    render();
    toast("处理结果已记录");
  }
};

for (const type of ["pointerover", "focusin"]) {
  document.addEventListener(type, event => {
    const item = event.target.closest("[data-shop]");
    if (!item || item.contains(event.relatedTarget)) return;
    updateMapFocus(item.dataset.shop);
  });
}
for (const type of ["pointerout", "focusout"]) {
  document.addEventListener(type, event => {
    const item = event.target.closest("[data-shop]");
    if (item && !item.contains(event.relatedTarget)) updateMapFocus(selectedShop);
  });
}

document.addEventListener("click", event => {
  const control = event.target.closest("[data-action]");
  if (!control || control.disabled) return;
  const name = control.dataset.action, value = control.dataset.value || "";
  if (name === "reload" && live) return void loadPage();
  if (!live) return actions[name]?.(value);
  void Promise.resolve().then(() => live.action(name, value))
    .then(result => { if (result === true) return actions[name]?.(value); })
    .catch(live.report);
});
document.querySelector(".skip").addEventListener("click", event => {
  event.preventDefault();
  document.querySelector("#main")?.focus();
});
document.addEventListener("submit", event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const data = new FormData(form);
  if (!live) return forms[form.dataset.form]?.(form, data);
  const submit = form.querySelector('[type="submit"]');
  if (submit?.disabled) return;
  if (submit) submit.disabled = true;
  void Promise.resolve().then(() => live.form(form, data))
    .then(result => { if (result === true) return forms[form.dataset.form]?.(form, data); })
    .catch(error => form.querySelector("[data-error]") ? formError(form, error.message) : live.report(error))
    .finally(() => { if (submit) submit.disabled = false; });
});
document.addEventListener("input", event => {
  const input = event.target;
  if (input.form?.dataset.form === "redeem-check") {
    redeemCode = input.value;
    redeemChecked = false;
    document.querySelector("#valid-voucher")?.remove();
    input.form.parentElement.querySelector(".notice")?.remove();
  }
  if (input.form?.dataset.form !== "search" || input.name !== "query") return;
  search.query = input.value;
  updateSearch();
});
document.addEventListener("change", event => {
  const select = event.target;
  if (select.name === "merchant") {
    state.merchant = select.value;
    redeemChecked = false;
    if (live) { state.redeemResult = null; state.redeemError = ""; redeemCode = ""; }
    save();
    if (live) void loadPage();
    else render();
  }
  if (["sort", "budget"].includes(select.name) && path().page === "discover" && !dialog.open) {
    search[select.name] = select.value;
    updateSearch();
  }
});
window.addEventListener("hashchange", event => {
  close();
  const previous = new URL(event.oldURL).hash;
  if (!previous || previous === "#discover") discoverScroll = window.scrollY;
  void loadPage(true);
});
window.addEventListener("storage", event => {
  if (live || event.key !== storageKey) return;
  state = load();
  close();
  render();
});
live?.start({
  render, refresh: loadPage, open, close, toast, button, link, safe, push, path, requireLogin, shopBy, offerBy, voucherBy, noteBy,
  field, selectField, formError, focusFavorite: id => document.querySelector(`[data-action="favorite"][data-value="${CSS.escape(id)}"]`)?.focus(),
  setDistrict: district => { search.district = district; },
  setNoteTab: tab => { noteTab = tab; },
  getNoteTab: () => noteTab,
  setCode: code => { redeemCode = code; },
  getSearch: () => search,
  checkCode: code => { redeemCode = code; redeemChecked = true; },
  resetCode: () => { redeemCode = ""; redeemChecked = false; }
});
if (live) document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !dialog.open && ["note", "voucher", "wallet", "platform"].includes(path().page)) {
    void loadPage();
  }
});
void loadPage();
