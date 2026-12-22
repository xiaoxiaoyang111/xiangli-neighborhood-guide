import { request, RequestError, viewer } from "../api.ts";
import { loadShop, time } from "./catalog.js";

const authorKey = id => viewer.value?.id === id ? "self" : String(id);

function realCheckins(sign) {
  const key = "xiangli-live-checkins:" + viewer.value.id;
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    const history = Array.isArray(raw) ? raw.filter(item => typeof item === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item)) : [];
    if (sign.signed && !history.includes(sign.date)) history.push(sign.date);
    history.sort();
    localStorage.setItem(key, JSON.stringify(history));
    return history;
  } catch { return sign.signed ? [sign.date] : []; }
}
export const asNote = note => ({
  id: String(note.id), author: authorKey(note.userId), title: note.title, body: note.content, shop: String(note.shopId),
  shopName: note.shopName, nickname: note.nickname, date: time(note.createdAt), likes: note.likes,
  liked: note.liked, following: note.following, hidden: false
});

export function community(state, context, merge, requireCustomer) {
  async function notePatch(notes) {
    const missing = [...new Set(notes.map(note => note.shop))].filter(id => !state.shops.some(shop => shop.id === id));
    const shops = await Promise.all(missing.map(loadShop));
    const names = Object.fromEntries(notes.map(note => [note.author, note.nickname]));
    return {
      notes: merge(state.notes, notes), shops: merge(state.shops, shops),
      following: [...new Set([...state.following, ...notes.filter(note => note.following).map(note => note.author)])],
      authorNames: { ...state.authorNames, ...names }
    };
  }

  async function noteDetail(id) {
    if (!/^\d+$/.test(id ?? "")) return { notes: state.notes.filter(note => note.id !== id) };
    try {
      const [note, images, comments] = await Promise.all([
        request("/blogs/" + id), request("/blogs/" + id + "/images"), request("/blogs/" + id + "/comments")
      ]);
      const converted = asNote(note);
      converted.images = images;
      converted.comments = comments;
      return notePatch([converted]);
    } catch (error) {
      if (error instanceof RequestError && error.status === 404) return { notes: state.notes.filter(note => note.id !== id) };
      throw error;
    }
  }

  async function following() {
    const authors = await request("/me/following");
    return {
      following: authors.map(author => String(author.id)),
      authorNames: { ...state.authorNames, ...Object.fromEntries(authors.map(author => [String(author.id), author.nickname])) }
    };
  }

  async function profile() {
    if (viewer.value?.role !== "CONSUMER") return {};
    const [followed, sign, held, notifications, reports] = await Promise.all([
      following(), request("/me/sign"), request("/me/vouchers"), request("/me/notifications"), request("/me/reports")
    ]);
    return { ...followed, sign, checks: realCheckins(sign),
      walletCount: held.filter(item => item.status === "USABLE").length, notifications, myReports: reports };
  }

  const loaders = {
    note: noteDetail,
    async notes() {
      const subscribed = context().getNoteTab() === "following";
      if (subscribed && viewer.value?.role !== "CONSUMER") return { feed: [] };
      const query = subscribed ? "/blogs?mode=following" : "/blogs";
      const list = (await request(query)).map(asNote);
      return { ...await notePatch(list), feed: list.map(note => note.id) };
    },
    async author(id) {
      if (id === "self" && viewer.value?.role !== "CONSUMER") return {};
      const list = [];
      const route = id === "self" ? "/blogs?mode=mine" : "/blogs?mode=all";
      for (let before; ;) {
        const page = await request(route + (before ? "&before=" + before : ""));
        list.push(...page.map(asNote).filter(note => note.author === id));
        if (page.length < 20) break;
        before = page.at(-1).id;
      }
      let common = [];
      if (id !== "self" && /^\d+$/.test(id ?? "") && viewer.value?.role === "CONSUMER" &&
        (list.length || state.authorNames[id])) {
        common = await request("/follows/" + id + "/common");
      }
      return { ...await notePatch(list), authorFeed: list.map(note => note.id),
        commonAuthors: common.map(author => author.nickname) };
    },
    async write() {
      if (viewer.value?.role !== "CONSUMER") return {};
      const shops = [];
      for (let page = 1; ; page += 1) {
        const result = await request("/shops?page=" + page);
        shops.push(...result.items.map(shop => ({ id: String(shop.id), name: shop.name })));
        if (!result.hasMore) break;
      }
      return { writingShops: shops };
    },
    async checkin() {
      if (viewer.value?.role !== "CONSUMER") return {};
      const sign = await request("/me/sign");
      return { sign, checks: realCheckins(sign) };
    },
    following: () => viewer.value?.role === "CONSUMER" ? following() : {},
    me: profile
  };

  async function updateRouteWithoutJump() { await context().refresh(); }

  const actions = {
    async like(id) {
      if (!requireCustomer()) return;
      const note = context().noteBy(id);
      if (!note) return;
      const result = asNote(await request("/blogs/" + id + "/like?enabled=" + !note.liked, "PUT"));
      state.notes = merge(state.notes, [{ ...note, ...result }]);
      context().render();
    },
    async follow(id) {
      if (!requireCustomer() || !/^\d+$/.test(id)) return;
      const active = state.following.includes(id);
      await request("/follows/" + id + "?enabled=" + !active, "PUT");
      state.following = active ? state.following.filter(item => item !== id) : [...state.following, id];
      state.notes = state.notes.map(note => note.author === id ? { ...note, following: !active } : note);
      if (context().path().page === "notes" && context().getNoteTab() === "following") await updateRouteWithoutJump();
      else context().render();
      context().toast(active ? "已取消关注" : "已关注作者");
    },
    async checkin() {
      if (!requireCustomer()) return;
      const sign = await request("/me/sign", "POST");
      state.sign = sign;
      state.checks = realCheckins(sign);
      context().render();
      context().toast("今日签到成功");
    },
    async "note-tab"(value) {
      if (value === "following" && !requireCustomer()) return;
      context().setNoteTab(value);
      await updateRouteWithoutJump();
    },
    "write-note"() { if (requireCustomer()) context().push("write"); },
    async "remove-note"(id) {
      if (!requireCustomer() || !window.confirm("删除这篇手记？")) return;
      await request("/me/content/BLOG/" + id, "DELETE");
      context().push("notes");
      context().toast("手记已删除");
    }
  };

  const forms = {
    async note(_form, data) {
      if (!requireCustomer()) return;
      const title = String(data.get("title")).trim(), content = String(data.get("body")).trim();
      if (!title || !content) throw new Error("请填写标题和正文");
      const imageIds = [];
      const file = data.get("image");
      if (file?.size) {
        if (file.size > 512000 || !["image/jpeg", "image/png"].includes(file.type)) {
          throw new Error("请选择不大于 500 KB 的 JPG 或 PNG 图片");
        }
        const payload = new FormData(); payload.set("image", file);
        imageIds.push((await request("/me/note-images", "POST", payload)).id);
      }
      const note = await request("/blogs", "POST", { title, content, shopId: Number(data.get("shop")), imageIds });
      context().setNoteTab("nearby");
      context().push("note/" + note.id);
      context().toast("手记已发布");
    },
    async review(form, data) {
      if (!requireCustomer()) return;
      await request("/shops/" + form.dataset.id + "/reviews", "POST", {
        rating: Number(data.get("score")), content: String(data.get("body")).trim()
      });
      context().close();
      await updateRouteWithoutJump();
      context().toast("评价已发布");
    },
    async report(form, data) {
      if (!requireCustomer()) return;
      const reason = [data.get("reason"), String(data.get("extra")).trim()].filter(Boolean).join(" · ");
      await request("/reports", "POST", { targetType: "BLOG", targetId: Number(form.dataset.id), reason });
      context().close();
      context().toast("举报已提交");
    },
    async comment(form, data) {
      if (!requireCustomer()) return;
      await request("/blogs/" + form.dataset.id + "/comments", "POST", { content: String(data.get("body")).trim() });
      await updateRouteWithoutJump();
      context().toast("评论已发布");
    }
  };
  return { loaders, actions, forms, notePatch };
}
