import { request, RequestError } from "../api.ts";

const DISTRICT_CENTER = { lng: 120.138, lat: 30.318 };
const PREVIEW_PINS = { "桥西日咖": [32, 30], "橘灯面包房": [40, 65], "河边小食堂": [74, 74],
  "留白咖啡窗": [21, 84], "小满甜点铺": [69, 20] };

export function time(value) {
  return Date.parse(value && !/(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value + "Z" : value);
}

function approximateMeters(shop, center) {
  const rad = Math.PI / 180;
  const latitude = (shop.latitude - center.lat) * rad;
  const longitude = (shop.longitude - center.lng) * rad * Math.cos((shop.latitude + center.lat) * rad / 2);
  return Math.round(6371000 * Math.hypot(latitude, longitude));
}

export function asShop(shop, center = DISTRICT_CENTER) {
  const location = PREVIEW_PINS[shop.name] || [
    Math.max(16, Math.min(86, 49 + (shop.longitude - 120.138) * 3050)),
    Math.max(19, Math.min(88, 43 + (30.318 - shop.latitude) * 2850))
  ];
  return {
    ...shop, id: String(shop.id), about: shop.description, photo: shop.photoIndex, location,
    hours: shop.opensAt.slice(0, 5) + "–" + shop.closesAt.slice(0, 5), price: shop.averageCents / 100,
    distance: shop.meters ?? approximateMeters(shop, center), ratings: []
  };
}

const availabilityText = {
  UPCOMING: "未开始", ENDED: "已结束", SOLD_OUT: "已领完", STOPPED: "已暂停"
};
export function asOffer(campaign, availability) {
  return {
    id: String(campaign.id), shop: String(campaign.shopId), title: campaign.title, rules: campaign.rules,
    price: campaign.priceCents, stock: campaign.stock, expires: time(campaign.usableUntil),
    salesEnd: time(campaign.endsAt), time: "门店营业时间内", kind: campaign.kind,
    enabled: campaign.status !== "STOPPED",
    availability: availabilityText[availability || campaign.status] || ""
  };
}

export async function loadOffers(id) {
  try {
    return (await request("/shops/" + id + "/vouchers")).map(({ campaign, availability }) => asOffer(campaign, availability));
  } catch (error) {
    if (error instanceof RequestError && error.status === 404) return [];
    throw error;
  }
}

export async function listShops(position) {
  const center = position || DISTRICT_CENTER;
  const params = new URLSearchParams({ sort: "distance", ...center });
  const shops = [];
  for (let page = 1; ; page += 1) {
    params.set("page", String(page));
    const results = await request("/shops/nearby?" + params);
    shops.push(...results.items.map(shop => asShop(shop, center)));
    if (!results.hasMore) break;
  }
  return shops;
}

export async function loadShop(id) {
  if (!/^\d+$/.test(id ?? "")) return null;
  try { return asShop(await request("/shops/" + id)); }
  catch (error) { if (error instanceof RequestError && error.status === 404) return null; throw error; }
}
