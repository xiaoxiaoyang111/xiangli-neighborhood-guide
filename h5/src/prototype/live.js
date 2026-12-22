import { clearSession, message, portfolioMode, request, viewer } from "../api.ts";
import { listShops, loadOffers, loadShop, time } from "./catalog.js";
import { asNote, community } from "./community.js";
import { commerce } from "./commerce.js";

let ui;
let position;
let favorites = [];
const state = { saved: [], checks: [], following: [], likes: [], vouchers: [], reports: [], reviews: [],
  shops: [], discovery: [], offers: [], notes: [], districts: [], categories: [], merchant: "", merchantShops: [],
  authorNames: {}, merchantOffers: [], feed: [], writingShops: [] };

function favoriteKey() { return "xiangli-live-favorites:" + (viewer.value?.id ?? "guest"); }

function syncFavorites() {
  try {
    const stored = JSON.parse(localStorage.getItem(favoriteKey()) || "[]");
    favorites = Array.isArray(stored) ? stored.filter(id => /^\d+$/.test(id)) : [];
  } catch { favorites = []; }
  state.saved = favorites;
}

function merge(current, items) {
  const indexed = new Map(current.map(item => [item.id, item]));
  for (const item of items.filter(Boolean)) indexed.set(item.id, item);
  return [...indexed.values()];
}

function login(next = location.pathname + location.search + location.hash) {
  location.assign("/login?next=" + encodeURIComponent(next || "/"));
}

function requireCustomer() {
  if (viewer.value?.role === "CONSUMER") return true;
  ui.open("登录", '<div class="stack"><p>登录后可以领券、发表手记、关注和签到。</p>' +
    ui.button("登录演示账号", "login", "", "primary") + "</div>");
  return false;
}

async function discover() {
  const [options, shops] = await Promise.all([request("/catalog/filters"), listShops(position)]);
  const offers = (await Promise.all(shops.filter(shop => shop.hasVoucher).map(shop => loadOffers(shop.id)))).flat();
  return {
    shops: merge(state.shops, shops), discovery: shops,
    districts: options.districts.map(item => item.name), categories: options.categories.map(item => item.name),
    options, offers: merge(state.offers.filter(offer => !shops.some(shop => shop.id === offer.shop)), offers)
  };
}

async function saved() {
  const shops = (await Promise.all(favorites.map(loadShop))).filter(Boolean);
  const offers = (await Promise.all(shops.filter(shop => shop.hasVoucher).map(shop => loadOffers(shop.id)))).flat();
  return { shops: merge(state.shops, shops), offers: merge(state.offers, offers) };
}

async function shop(id) {
  const detail = await loadShop(id);
  if (!detail) return { shops: state.shops.filter(item => item.id !== id) };
  const [offers, report, blogs] = await Promise.all([
    loadOffers(id), request("/shops/" + id + "/reviews"), request("/blogs?shop=" + id)
  ]);
  const notes = blogs.map(asNote);
  const names = Object.fromEntries(notes.map(note => [note.author, note.nickname]));
  return {
    shops: merge(state.shops, [detail]), offers: merge(state.offers.filter(item => item.shop !== id), offers),
    reviews: report.map(review => ({ shop: id, score: review.rating, nickname: review.nickname,
      body: review.content, verified: review.verified })),
    notes: merge(state.notes.filter(note => note.shop !== id), notes), authorNames: { ...state.authorNames, ...names }
  };
}

const discussion = community(state, () => ui, merge, requireCustomer);
const vouchers = commerce(state, () => ui, merge, requireCustomer);

async function platform() {
  if (viewer.value?.role !== "PLATFORM") return { reports: [] };
  const reports = await request("/platform/reports");
  const notes = (await Promise.all(reports.filter(report => report.targetType === "BLOG").map(async report => {
    try { return asNote(await request("/blogs/" + report.targetId)); }
    catch (error) { if (error.status === 404) return null; throw error; }
  }))).filter(Boolean);
  return {
    notes: merge(state.notes, notes),
    reports: reports.map(report => ({
      id: String(report.id), note: report.targetType === "BLOG" ? String(report.targetId) : null, reason: report.reason,
      title: ({ BLOG: "手记", COMMENT: "评论", REVIEW: "评价" })[report.targetType] + " #" + report.targetId,
      result: ({ PENDING: "", DISMISSED: "维持展示", REMOVED: "已下架" })[report.status],
      comment: report.decisionNote, time: time(report.resolvedAt)
    }))
  };
}

const localActions = {
  ...discussion.actions, ...vouchers.actions,
  recommend() {
    const { category, budget } = ui.getSearch();
    ui.open("帮我挑店", `<form class="stack" data-form="recommend">
      ${ui.selectField("想找什么", "category", [["", "不限品类"], ...state.categories.map(item => [item, item])], category)}
      ${ui.selectField("人均预算", "budget", [["", "不限预算"], ["30", "¥30 内"], ["40", "¥40 内"], ["50", "¥50 内"]], budget)}
      <button class="button primary" type="submit">查看营业中的结果</button></form>`);
  },
  "review-report"(id) {
    const report = state.reports.find(item => item.id === id);
    if (!report || report.result) return;
    const note = ui.noteBy(report.note);
    ui.open("处理举报", `<form class="stack" data-form="review-report" data-id="${id}">
      <div><strong>${ui.safe(note?.title || report.title)}</strong>
      ${note ? '<p class="small muted">' + ui.safe(note.body) + '</p>' : ""}<p>举报原因 · ${ui.safe(report.reason)}</p></div>
      ${ui.selectField("处理结果", "result", [["维持展示", "维持展示"], ["已下架", "下架内容"]], "维持展示")}
      ${ui.field("处理说明", "comment", "", 'required maxlength="100"')}
      <p class="error" data-error aria-live="polite"></p><button type="submit" class="button primary">记录结果</button></form>`);
  },
  login: () => login(),
  logout: async () => {
    await request("/auth/logout", "POST");
    clearSession();
    location.assign("/");
  },
  favorite: id => {
    if (!state.shops.some(item => item.id === id)) return;
    const saved = favorites.includes(id);
    const next = saved ? favorites.filter(item => item !== id) : [...favorites, id];
    try { localStorage.setItem(favoriteKey(), JSON.stringify(next)); }
    catch { ui.toast("当前浏览器无法保存收藏，请检查存储设置"); return; }
    state.saved = favorites = next;
    ui.render();
    ui.focusFavorite(id);
    ui.toast(saved ? "已取消收藏" : "已收藏到我的门店");
  },
  "use-location": () => {
    if (!navigator.geolocation) return ui.toast("当前浏览器无法定位，请手动选择街区");
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        position = { lng: coords.longitude, lat: coords.latitude };
        ui.setDistrict("");
        ui.close();
        await ui.refresh();
      },
      () => ui.toast("定位未授权或暂不可用，请手动选择街区"),
      { timeout: 7000, maximumAge: 30000 }
    );
  },
  "clear-location": async () => { position = undefined; ui.close(); await ui.refresh(); }
};

const loaders = { discover, saved, shop, platform, ...discussion.loaders, ...vouchers.loaders };
const apiForms = {
  ...discussion.forms, ...vouchers.forms,
  async recommend(_form, data) {
    const search = ui.getSearch();
    search.category = String(data.get("category")); search.budget = String(data.get("budget"));
    search.open = true; search.query = "";
    const selected = state.options?.categories.find(item => item.name === search.category);
    const district = state.options?.districts.find(item => item.name === search.district);
    const here = position || { lng: 120.138, lat: 30.318 };
    try {
      const result = await request("/assistant/recommend", "POST", {
        ...here, category: selected?.id, district: district?.id,
        budget: search.budget ? Number(search.budget) * 100 : undefined, open: true, voucher: search.offer
      });
      if (result.status === "RESULTS") {
        ui.toast(result.cards.map(card => card.name).join("、"));
      } else if (result.message) ui.toast(result.message);
    } catch (error) { ui.toast(error.message); }
    ui.close();
    ui.render();
  },
  async "review-report"(form, data) {
    const reason = String(data.get("comment")).trim();
    await request("/platform/reports/" + form.dataset.id + "/resolve", "POST",
      { remove: data.get("result") === "已下架", reason });
    ui.close();
    await ui.refresh();
    ui.toast("处理结果已记录");
  }
};
const localControls = new Set([
  "toggle-map", "zoom", "locate-shop", "close", "location", "set-district", "category", "open-only",
  "offers-only", "reset-search", "wallet-tab", "copy-code", "review", "report"
]);

export const live = {
  state,
  get portfolio() { return portfolioMode.value; },
  start(context) {
    ui = context;
    state.loggedIn = !!viewer.value;
    state.viewer = viewer.value;
    state.authorNames.self = viewer.value?.nickname;
    syncFavorites();
    addEventListener("storage", event => {
      if (event.key === favoriteKey()) { syncFavorites(); ui.render(); }
    });
  },
  async load({ page, value, source }) {
    const patch = await loaders[page]?.(value, source);
    if (page === "merchant" && patch?.merchant) {
      const code = sessionStorage.getItem("xiangli-redemption-prefill");
      if (code) { sessionStorage.removeItem("xiangli-redemption-prefill"); ui.setCode(code); }
    }
    return patch;
  },
  action(name, id) {
    if (Object.hasOwn(localActions, name)) return localActions[name](id);
    return localControls.has(name);
  },
  form(form, data) {
    if (portfolioMode.value && !["recommend", "search"].includes(form.dataset.form)) return true;
    const submit = apiForms[form.dataset.form];
    return submit ? submit(form, data) : form.dataset.form === "search";
  },
  report(error) { ui.toast(message(error)); }
};
