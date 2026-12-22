import { lastOrder, rememberOrder, request, RequestError, viewer } from "../api.ts";
import { asOffer, asShop, listShops, loadOffers, loadShop, time } from "./catalog.js";

const STATES = {
  USABLE: "available", REDEEMED: "used", EXPIRED: "expired", ACCEPTED: "queued",
  AWAITING_PAYMENT: "unpaid", PAID: "paid", CANCELLED: "cancelled", REFUNDED: "refunded", FAILED: "failed"
};
const uuid = /^[0-9a-f-]{36}$/;

function heldView(held) {
  return {
    id: held.id, offer: String(held.voucherId), shop: String(held.shopId), title: held.title, shopName: held.shopName,
    rules: held.rules, expires: time(held.usableUntil), usedAt: time(held.redeemedAt), status: STATES[held.status]
  };
}
function orderView(result) {
  const order = result.order || result;
  return {
    id: result.id, offer: String(result.voucherId), shop: order.shopId && String(order.shopId), type: "order",
    title: order.title || "限时抢购", status: STATES[result.status] || "failed", reason: result.reason,
    created: time(order.acceptedAt), heldId: order.heldId, payBy: time(order.payBy), paidPrice: order.priceCents,
    price: order.priceCents
  };
}

export function commerce(state, context, merge, requireCustomer) {
  async function voucherPatch(items) {
    const missing = [...new Set(items.map(item => item.shop).filter(Boolean))].filter(id => !state.shops.some(shop => shop.id === id));
    const shops = (await Promise.all(missing.map(loadShop))).filter(Boolean);
    const references = items.filter(item => !state.offers.some(offer => offer.id === item.offer)).map(item => ({
      id: item.offer, shop: item.shop, title: item.title, rules: item.rules || "请查看活动详情",
      time: "门店营业时间内", historyOnly: true
    }));
    return { vouchers: items, shops: merge(state.shops, shops), offers: merge(state.offers, references) };
  }

  async function campaign(offerId, shopId) {
    const previous = state.offers.find(item => item.id === offerId && !item.historyOnly);
    const id = /^\d+$/.test(shopId ?? "") ? shopId : previous?.shop;
    if (id) {
      const shop = await loadShop(id);
      if (!shop) return { offers: state.offers.filter(item => item.id !== offerId) };
      const offers = await loadOffers(id);
      return { shops: merge(state.shops, [shop]), offers: merge(state.offers.filter(item => item.shop !== id), offers) };
    }
    const shops = await listShops();
    const offers = (await Promise.all(shops.filter(shop => shop.hasVoucher).map(shop => loadOffers(shop.id)))).flat();
    return { shops: merge(state.shops, shops), offers: merge(state.offers, offers) };
  }

  async function wallet() {
    if (viewer.value?.role !== "CONSUMER") return { vouchers: [] };
    const [held, orders] = await Promise.all([request("/me/vouchers"), request("/voucher-orders")]);
    const results = [...held.map(heldView), ...orders.map(orderView)];
    const last = lastOrder();
    if (last && !results.some(item => item.id === last)) {
      const pending = await orderStatus(last);
      if (pending) results.push(pending);
    }
    return voucherPatch(results);
  }

  async function orderStatus(id) {
    if (!uuid.test(id ?? "") || viewer.value?.role !== "CONSUMER") return null;
    try { return orderView(await request("/voucher-orders/" + id)); }
    catch (error) { if (error instanceof RequestError && error.status === 404) return null; throw error; }
  }

  async function voucher(id) {
    if (!uuid.test(id ?? "") || viewer.value?.role !== "CONSUMER") return { vouchers: [] };
    let item;
    try { item = heldView(await request("/me/vouchers/" + id)); }
    catch (error) { if (error instanceof RequestError && error.status === 404) return { vouchers: [] }; throw error; }
    if (item.status === "available") {
      try { item.pin = await request("/me/vouchers/" + id + "/pin", "POST"); }
      catch (error) {
        if (!(error instanceof RequestError) || error.status !== 409) throw error;
        item = heldView(await request("/me/vouchers/" + id));
      }
      const orders = await request("/voucher-orders");
      item.refundOrder = orders.find(order => order.status === "PAID" && order.heldId === id)?.id;
    }
    return voucherPatch([item]);
  }

  const loaders = {
    wallet, voucher,
    async order(id) { const item = await orderStatus(id); return voucherPatch(item ? [item] : []); },
    async offer(id, source) {
      if (!/^\d+$/.test(id ?? "")) return {};
      const result = await campaign(id, source);
      if (viewer.value?.role === "CONSUMER") {
        const owned = await wallet();
        return { ...result, vouchers: owned.vouchers };
      }
      return result;
    },
    async merchant(section) {
      const account = viewer.value;
      if (!(account?.canManageShops ?? (account?.role === "MERCHANT"))) return { merchant: "", merchantShops: [] };
      const shops = (await request("/merchant/shops")).map(shop => asShop(shop));
      const merchant = shops.some(shop => shop.id === state.merchant) ? state.merchant : shops[0]?.id || "";
      const patch = { merchant, merchantShops: shops, shops: merge(state.shops, shops), vouchers: [], merchantOffers: [] };
      if (!merchant) return patch;
      const tab = section || "redeem";
      if (tab === "offers") {
        patch.merchantOffers = (await request("/merchant/campaigns?shopId=" + merchant)).map(item => asOffer(item));
        patch.offers = merge(state.offers, patch.merchantOffers);
      } else if (tab === "orders") {
        const orders = (await request("/merchant/orders?shopId=" + merchant)).map(orderView);
        Object.assign(patch, await voucherPatch(orders));
      } else if (tab === "redeem") {
        const held = (await request("/merchant/redemptions?shopId=" + merchant)).map(heldView);
        Object.assign(patch, await voucherPatch(held));
      }
      patch.shops = merge(patch.shops, shops);
      return patch;
    }
  };

  const actions = {
    async claim(id) {
      if (!requireCustomer()) return;
      const offer = context().offerBy(id);
      if (!offer || offer.historyOnly) return;
      if (offer.kind === "FREE") {
        const item = await request("/vouchers/" + id + "/claim", "POST");
        context().push("voucher/" + item.id);
        context().toast("领券成功");
      } else {
        const item = await request("/voucher-order/seckill/" + id, "POST");
        rememberOrder(item.id);
        context().push(item.order?.heldId ? "voucher/" + item.order.heldId : "order/" + item.id);
        context().toast("抢购已受理");
      }
    },
    async pay(id) {
      if (!requireCustomer()) return;
      const order = await request("/voucher-orders/" + id + "/demo-payment", "POST");
      context().push("voucher/" + order.heldId);
      context().toast("模拟付款成功");
    },
    async "cancel-voucher"(id) {
      if (!requireCustomer()) return;
      await request("/voucher-orders/" + id + "/cancel", "POST");
      await context().refresh();
      context().toast("券单已取消");
    },
    async refund(id) {
      if (!requireCustomer() || !window.confirm("确认模拟退款并退回这张券？")) return;
      await request("/voucher-orders/" + id + "/demo-refund", "POST");
      await context().refresh();
      context().toast("退款已完成");
    },
    "refresh-voucher"() { return context().refresh(); },
    "open-merchant"(id) {
      const code = context().voucherBy(id)?.pin?.code;
      if (code) sessionStorage.setItem("xiangli-redemption-prefill", code);
      location.assign("/login?next=" + encodeURIComponent("/#merchant/redeem"));
    },
    async redeem() {
      const checked = state.redeemResult;
      if (!checked || checked.status !== "USABLE") return;
      const redeemed = await request("/merchant/redemptions", "POST", { shopId: Number(state.merchant), code: checked.code });
      state.redeemResult = null;
      context().resetCode();
      await context().refresh();
      context().toast(redeemed.status === "REDEEMED" ? "核销成功，券包已更新" : "请查询核销结果");
    },
    "offer-edit"(id) {
      const item = state.merchantOffers.find(offer => offer.id === id);
      if (!item) return;
      const ctx = context();
      ctx.open("编辑券活动", `<form class="stack" data-form="offer" data-id="${id}">
        ${item.kind === "FREE" && item.enabled ? ctx.field("可用库存", "stock", item.stock, 'type="number" min="' + item.stock + '" max="100000" required') : ""}
        <label><input type="checkbox" name="enabled" ${item.enabled ? "checked" : "disabled"}> 开放领取</label>
        <p class="error" data-error aria-live="polite"></p><button type="submit" class="button primary">保存活动</button></form>`);
    }
  };

  const forms = {
    async "redeem-check"(_form, data) {
      const code = String(data.get("code")).trim();
      context().checkCode(code);
      state.redeemResult = null;
      state.redeemError = "";
      try {
        const result = await request("/merchant/redemptions/check", "POST", { shopId: Number(state.merchant), code });
        state.redeemResult = { ...result, code };
        if (result.status === "REDEEMED") state.redeemError = "该券已核销，无需重复操作。";
      } catch (error) { state.redeemError = error.message; }
      context().render();
    },
    async offer(form, data) {
      const current = state.merchantOffers.find(item => item.id === form.dataset.id);
      if (!current?.enabled) return;
      const target = Number(data.get("stock") ?? current.stock);
      if (!data.has("enabled") && target !== current.stock) throw new Error("请分别提交补充库存或停用操作");
      if (target < current.stock) throw new Error("已发布的活动只支持补充普通券库存");
      if (!data.has("enabled")) await request("/merchant/campaigns/" + current.id + "/stop", "POST", { reason: "商户停止发券" });
      else if (target > current.stock) await request("/merchant/campaigns/" + current.id + "/stock", "POST", { additional: target - current.stock });
      context().close();
      await context().refresh();
      context().toast("活动已更新");
    },
    async shop(_form, data) {
      const shop = context().shopBy(state.merchant);
      const hours = String(data.get("hours")).trim().match(/^(\d{2}:\d{2})\s*[-–—]\s*(\d{2}:\d{2})$/);
      if (!hours || !hours.slice(1).every(time => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) {
        throw new Error("营业时间请使用 09:00–19:00 格式");
      }
      await request("/merchant/shops/" + state.merchant, "PATCH", {
        revision: shop.revision, address: String(data.get("address")).trim(), description: String(data.get("about")).trim(),
        opensAt: hours[1], closesAt: hours[2], paused: !data.has("open")
      });
      await context().refresh();
      context().toast("门店资料已保存");
    }
  };
  return { loaders, actions, forms };
}
