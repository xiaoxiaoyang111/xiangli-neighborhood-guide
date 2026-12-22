import { standalone } from "./prototype/routes.ts";
import { configureSite, portfolioMode } from "./api.ts";

const path = location.pathname;
const patterns = [
  [/^\/shops\/(\d+)$/, "shop/$1"], [/^\/notes\/(\d+)$/, "note/$1"],
  [/^\/wallet\/([0-9a-f-]+)$/, "voucher/$1"], [/^\/orders\/([0-9a-f-]+)$/, "order/$1"],
  [/^\/notes$/, "notes"], [/^\/wallet$/, "wallet"], [/^\/me$/, "me"], [/^\/saved$/, "saved"],
  [/^\/merchant$/, "merchant/redeem"], [/^\/platform$/, "platform"]
];

if (path === "/try") {
  globalThis.xiangliPortfolioSandbox = true;
  await import("./prototype/bootstrap.js");
} else {
  await configureSite();
  if (portfolioMode.value && (standalone.has(path) || /^\/(?:merchant|platform|me|wallet|orders)(?:\/|$)/.test(path))) {
    location.replace("/");
  } else if (standalone.has(path)) {
    await import("./main.ts");
  } else {
    if (!location.hash && path !== "/") {
      const match = patterns.find(([pattern]) => pattern.test(path));
      globalThis.xiangliInitialRoute = match ? path.replace(...match) : "discover";
    }
    await import("./prototype/bootstrap.js");
  }
}
