import "../../../assets/icons.css";
import "../../../assets/preview.css";
import "./live.css";
import { restore } from "../api.ts";


document.body.insertAdjacentHTML("afterbegin", '<a class="skip" href="#main">跳到主要内容</a>');
document.body.insertAdjacentHTML("beforeend", `
  <dialog id="dialog" aria-labelledby="dialog-title">
    <header class="between"><h2 id="dialog-title"></h2><button type="button" data-action="close" class="button icon" aria-label="关闭">×</button></header>
    <div id="dialog-body"></div>
  </dialog>
  <div id="toast" role="status" popover="manual" hidden></div>
`);
if (!globalThis.xiangliPortfolioSandbox) {
  await restore();
  globalThis.xiangliLive = (await import("./live.js")).live;
}
await import("../../../assets/preview.js");
