import { countries, HOUR, originalOrderNumber, products, shops, similarSpecs, skus } from "./claim-data.js";
import { totals } from "./claim-model.js";

export const statuses = { pending: "待发货", shipped: "已发货", signed: "已签收", cancelled: "已取消" };
export const myTabs = { all: "全部", ...statuses };
export const opsTabs = { pending: "待抢订单", claimed: "已抢订单", expired: "过期订单" };

const formats = new Map();
export function money(amount, currency) {
  if (!formats.has(currency)) {
    formats.set(currency, new Intl.NumberFormat("en-IE", { style: "currency", currency }));
  }
  return formats.get(currency).format(amount / 100);
}

const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const calendar = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
const time = (at) => clock.format(at);
export const date = (at) => calendar.format(at).replaceAll("/", "-");
export const stamp = (at) => `${date(at)} ${time(at)}`;
export const countryText = (code) => `${countries[code]} ${code}`;

export function countdown(at, now) {
  const seconds = Math.ceil((at - now) / 1000);
  if (seconds <= 0) return "已过期";
  const span = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, "0")).join(":");
  return at - now <= HOUR ? `即将到期 · ${span}` : span;
}

const countryOptions = Object.keys(countries).map((code) => [code, countryText(code)]);
const categoryOptions = [...new Set(Object.values(products).flatMap(({ category }) => category))].map((name) => [name, name]);
const shippingOptions = [["none", "暂无物流"], ["shipped", "运输中"], ["signed", "已签收"]];
const formatOptions = (options) => `<option value="">全部</option>${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}`;

const fields = {
  pool: [
    ["country", "目的国", countryOptions], ["category", "类目", categoryOptions],
    ["remaining", "剩余时间", [["1", "1 小时内"], ["6", "1–6 小时"], ["24", "6 小时以上"]]],
  ],
  mine: [
    ["order", "承接订单号", "输入订单号"], ["status", "发货状态", Object.entries(statuses)],
    ["shipping", "物流状态", shippingOptions], ["date", "接单日期", "date"],
  ],
  claimed: [
    ["source", "来源订单号", "输入原订单号"], ["order", "承接订单号", "输入新订单号"],
    ["merchant", "原商家", "输入原商家"], ["shop", "承接商家", "输入承接商家"],
    ["country", "目的国", countryOptions],
  ],
  pending: [
    ["source", "原订单号", "输入原订单号"], ["merchant", "原商家", "输入原商家"],
    ["reason", "入池原因", [["商家主动无法发货", "商家主动无法发货"], ["发货超时", "发货超时"]]],
    ["country", "目的国", countryOptions],
  ],
  expired: [
    ["source", "原订单号", "输入原订单号"], ["merchant", "原商家", "输入原商家"],
    ["country", "目的国", countryOptions],
  ],
};

export function filterForm(mode) {
  const controls = fields[mode].map(([key, label, options]) => {
    const control = Array.isArray(options)
      ? `<select name="${key}">${formatOptions(options)}</select>`
      : options === "date" ? `<input type="date" name="${key}">`
        : `<input type="search" name="${key}" placeholder="${options}">`;
    return `<label class="field">${label}${control}</label>`;
  });
  const additional = controls.slice(4).join("");
  return `<div class="filter-grid">${controls.slice(0, 4).join("")}</div>
    <div class="filter-actions"><button class="button button-primary" type="submit">查询</button>
    <button class="button button-secondary" type="reset">重置</button></div>
    ${additional ? `<details class="more-filters"><summary>更多筛选</summary><div class="filter-grid">${additional}</div></details>` : ""}`;
}

const includes = (value, search) => !search || value.toLowerCase().includes(search);
const equals = (value, filter) => !filter || value === filter;

export function filterPool(group, filters, now) {
  const limit = Number(filters.remaining);
  const lower = { 1: 0, 6: 1, 24: 6 };
  const left = (group.expiresAt - now) / HOUR;
  return equals(group.country, filters.country)
    && (!filters.category || products[group.product].category.includes(filters.category))
    && (!limit || (left > lower[limit] && left <= limit));
}

export function filterMine(order, filters) {
  return includes(order.number, filters.order) && equals(order.status, filters.status)
    && equals(order.shipping ? order.status : "none", filters.shipping)
    && equals(date(order.claimedAt), filters.date);
}

export function filterSources(source, filters) {
  return includes(originalOrderNumber(source), filters.source) && includes(source.merchant, filters.merchant)
    && equals(source.reason, filters.reason) && equals(source.country, filters.country);
}

export function filterClaimed(order, sources, filters) {
  return includes(order.number, filters.order) && includes(shops[order.shop].name, filters.shop)
    && equals(order.country, filters.country)
    && sources.some((source) => includes(originalOrderNumber(source), filters.source) && includes(source.merchant, filters.merchant));
}

export const sub = (value) => `<span class="record-id">${value}</span>`;
const imagePath = (image) => `./assets/claim/${image}.png`;
export const thumbnail = (image, size = 42) => `<img class="thumbnail" src="${imagePath(image)}" alt="" width="${size}" height="${size}">`;
const skuNames = (lines) => lines.map((line) => `${skus[line.sku].name} × ${line.quantity}`).join("、");
const numeric = (value) => `<td class="numeric">${value}</td>`;
const columns = (labels) => labels.map((column) => {
  const [label, className] = Array.isArray(column) ? column : [column, ""];
  return `<th scope="col" class="${className}">${label}</th>`;
}).join("");

function productCell(productId, lines, { prefix = "", showProductId = false } = {}) {
  const product = products[productId];
  return `<div class="item-cell">${thumbnail(product.image)}<div>
    <span class="record-name">${product.name}</span>${showProductId ? sub(`商品 ID ${product.id}`) : ""}${sub(prefix + skuNames(lines))}
    ${sub(product.category.join(" › "))}</div></div>`;
}

function button(label, action, id, style = "text") {
  return `<button class="button button-${style}" type="button" data-action="${action}" data-id="${id}">${label}</button>`;
}
const actionCell = (...buttons) => `<td class="action-cell"><div class="row-actions">${buttons.join("")}</div></td>`;
const selectionBox = (id, label, checked) => `<input type="checkbox" data-select="${id}" aria-label="${label}"${checked ? " checked" : ""}>`;
const deadline = (at, now) => `<span class="time-left" data-deadline="${at}" data-urgent="${at - now <= HOUR}">${countdown(at, now)}</span>`;
function itemPrices(group) {
  return group.lines.map((line) => {
    const sku = skus[line.sku];
    return `<div class="sku-price-row">
      <button type="button" class="sku-image-button" data-action="sku-preview" data-id="${group.key}:${line.key}"
        data-sku="${line.sku}" data-product="${group.product}" aria-label="放大查看 ${products[group.product].name} ${sku.name}（${money(line.price, group.currency)}）图片">
        ${thumbnail(sku.image, 28)}
      </button>
      <span>${sku.name} · <span class="sku-unit-price">${money(line.price, group.currency)}</span></span>
    </div>`;
  }).join("");
}

export function skuImagePreview(productId, skuId) {
  const product = products[productId];
  const sku = skus[skuId];
  return `<figure class="sku-preview">
    <img src="${imagePath(sku.image)}" alt="${product.name}，${sku.name}" width="288" height="288">
    <figcaption>${product.name}</figcaption>
  </figure>`;
}

function statusCell(order) {
  const classes = { pending: "badge-pending", shipped: "badge-active", signed: "badge-info", cancelled: "badge-inactive" };
  const shipping = order.shipping ? sub(`${order.shipping.number} · ${order.status === "signed" ? "已签收" : "运输中"}`) : sub("—");
  return `<span class="badge ${classes[order.status]}">${statuses[order.status]}</span>${shipping}`;
}

const amountCell = (items, currency) => {
  const amount = totals(items);
  return numeric(`${money(amount.amount, currency)}${sub(`${amount.quantity} 件`)}`);
};

export function tableHead(mode) {
  const sets = {
    pool: [["商品 / 类目", "product-column"], ["图片匹配", "similar-column"], "目的国", ["抢单单价", "price-column"],
      ["可抢金额", "numeric"], ["剩余时间 / 时限", "time-column"], ["操作", "action-cell"]],
    mine: [[selectionBox("page", "选择本页待发货订单", false), "selection-cell"], ["承接单 / 接单时间", "order-column"],
      ["商品 / 规格", "product-column"], "目的国", ["金额 / 件数", "numeric"], ["发货 / 物流", "shipping-column"], ["操作", "action-cell"]],
    pending: [["原订单号", "source-order-column"], ["原商家", "merchant-column"], "入池原因", ["商品 / 类目", "product-column"], "目的国",
      ["剩余金额 / 件数", "numeric"], ["截止 / 剩余时间", "time-column"], ["操作", "action-cell"]],
    expired: [["原订单号", "source-order-column"], ["原商家", "merchant-column"], "入池原因", ["商品 / 类目", "product-column"], "目的国",
      ["过期金额 / 件数", "numeric"], ["到期时间", "time-column"], "退款状态", ["操作", "action-cell"]],
  };
  if (mode !== "claimed") return `<tr>${columns(sets[mode])}</tr>`;
  return `<tr class="grouped-head"><th scope="col" rowspan="2" class="product-column">商品 / 目的国</th>
    <th scope="colgroup" colspan="2">来源</th><th scope="colgroup" colspan="2">承接</th>
    <th scope="colgroup" colspan="2">履约</th><th scope="col" rowspan="2" class="action-cell">操作</th></tr>
    <tr>${columns(["原订单", "原商家", ["承接单 / 接单时间", "order-column"], ["金额 / 件数", "numeric"],
      ["最晚上网时间", "time-column"], ["发货 / 物流", "shipping-column"]])}</tr>`;
}

export function poolRow(group, now) {
  const similarity = group.similarity < 0 ? "—" : `<div class="item-cell">${thumbnail(`match-${group.product}`)}
    <div><strong>${group.similarity}%</strong>${sub(similarSpecs[group.product])}</div></div>`;
  const countryList = group.countries.map(({ country }) => `<span>${countryText(country)}</span>`).join("");
  const prefix = group.countries.length > 1 ? "各国合计 · " : "";
  return `<tr><td>${productCell(group.product, group.lines, { prefix })}</td><td>${similarity}</td>
    <td><div class="pool-countries">${countryList}</div></td><td class="sku-prices">${itemPrices(group)}</td>
    ${amountCell(group.lines, group.currency)}
    <td>${deadline(group.expiresAt, now)}${sub(`支付 ${stamp(group.paidAt)}`)}${sub(`最晚上网 ${stamp(group.shipBy)}`)}</td>
    ${actionCell(button("查看详情", "pool-detail", group.key), button("立即抢单", "claim", group.key, "primary"))}</tr>`;
}

export function mineRow(order, selected) {
  const pending = order.status === "pending";
  const actions = [button("商品详情", "order-product", order.id), button("复制商品", "copy", order.id)];
  if (pending) actions.unshift(button("去发货", "ship", order.id), button("取消订单", "cancel", order.id, "delete"));
  if (order.shipping) actions.unshift(button("查看物流", "logistics", order.id));
  return `<tr><td class="selection-cell">${pending ? selectionBox(order.id, `选择 ${order.number}`, selected) : ""}</td>
    <td><span class="record-name">${order.number}</span>${sub(stamp(order.claimedAt))}</td>
    <td>${productCell(order.product, order.items)}</td><td>${countryText(order.country)}</td>
    ${amountCell(order.items, order.currency)}<td>${statusCell(order)}${sub(`最晚上网 ${stamp(order.shipBy)}`)}
    ${order.refund ? sub(`模拟退款 · ${order.refund}`) : ""}</td>${actionCell(...actions)}</tr>`;
}

export function sourceRow(source, mode, now) {
  const expired = mode === "expired";
  return `<tr><td><span class="record-name">${originalOrderNumber(source)}</span></td>
    <td>${source.merchant}${sub(source.owner)}</td>
    <td>${source.reason}</td><td>${productCell(source.product, source.items, { showProductId: true })}</td><td>${countryText(source.country)}</td>
    ${amountCell(source.items, source.currency)}<td>${stamp(source.expiresAt)}${expired ? "" : sub(deadline(source.expiresAt, now))}</td>
    ${expired ? '<td><span class="badge badge-inactive">待处理</span></td>' : ""}
    ${actionCell(button("查看详情", "source-detail", source.id))}</tr>`;
}

export function claimedRow(order, sources) {
  return `<tr><td>${productCell(order.product, order.items)}${sub(countryText(order.country))}</td>
    <td>${sources.map(originalOrderNumber).join("<br>")}</td>
    <td>${[...new Set(sources.map(({ merchant }) => merchant))].join("<br>")}</td>
    <td><span class="record-name">${order.number}</span>${sub(shops[order.shop].name)}${sub(stamp(order.claimedAt))}</td>
    ${amountCell(order.items, order.currency)}<td>${stamp(order.shipBy)}</td><td>${statusCell(order)}</td>
    ${actionCell(button("查看详情", "claimed-detail", order.id))}</tr>`;
}

export function detailsList(entries) {
  return `<dl class="detail-grid">${entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
}

function detailTable(title, labels, rows) {
  return `<section class="detail-section"><h3>${title}</h3>
    <div class="table-scroll" role="region" aria-label="${title}" tabindex="0"><table><thead><tr>${columns(labels)}</tr></thead>
    <tbody>${rows.join("")}</tbody></table></div></section>`;
}

export function itemDetails(productId, destination, currency, lines, quantityLabel) {
  return `<div class="detail-product">${productCell(productId, lines)}${sub(destination)}</div>
    ${detailTable("SKU 明细", ["SKU / 规格", ["原定单价", "numeric"], [quantityLabel, "numeric"], ["金额", "numeric"]],
      lines.map((line) => `<tr><td><div class="item-cell">${thumbnail(skus[line.sku].image)}${skus[line.sku].name}</div></td>
      ${numeric(money(line.price, currency))}${numeric(`${line.quantity} 件`)}${numeric(money(line.price * line.quantity, currency))}</tr>`))}`;
}

export function poolDetails(group) {
  const timing = [["最早支付时间", stamp(group.paidAt)], ["最早入池时间", stamp(Math.min(...group.sources.map((source) => source.addedAt)))],
    ["最早到期时间", stamp(group.expiresAt)], ["最晚上网时间", stamp(group.shipBy)]];
  const destinations = group.countries.map(({ country }) => countryText(country)).join("、");
  const breakdown = group.sources.length > 1
    ? detailTable("原始时间明细", ["目的国", "SKU / 数量", "支付时间", "入池时间", "到期时间", "最晚上网时间"],
      group.sources.map((source) => `<tr><td>${countryText(source.country)}</td><td>${skuNames(source.items)}</td><td>${stamp(source.paidAt)}</td>
      <td>${stamp(source.addedAt)}</td><td>${stamp(source.expiresAt)}</td><td>${stamp(source.shipBy)}</td></tr>`)) : "";
  return detailsList(timing) + itemDetails(group.product, destinations, group.currency, group.lines, "剩余可抢") + breakdown;
}

export function sourceDetails(source, now) {
  return detailsList([
    ["原订单号", originalOrderNumber(source)], ["原商家 / 负责人", `${source.merchant} / ${source.owner}`], ["入池原因", source.reason],
    ["商品 ID", products[source.product].id],
    ["支付时间", stamp(source.paidAt)], ["入池时间", stamp(source.addedAt)], ["到期时间", stamp(source.expiresAt)],
    ["最晚上网时间", stamp(source.shipBy)], ["抢单状态", source.claimId ? "已承接" : source.expiresAt <= now ? "已过期 · 模拟退款待处理" : "待抢"],
  ]) + itemDetails(source.product, countryText(source.country), source.currency, source.items, "原单数量");
}

export function orderDetails(order, sources) {
  const entries = [["承接订单号", order.number], ["承接商家", shops[order.shop].name],
    ["接单时间", stamp(order.claimedAt)], ["最晚上网时间", stamp(order.shipBy)], ["履约状态", statusCell(order)]];
  if (order.refund) entries.push(["模拟退款", order.refund]);
  const allocations = sources ? detailTable("原单分配明细", ["原订单", "原商家 / 负责人", "SKU / 规格",
    ["原定单价", "numeric"], ["数量", "numeric"], ["金额", "numeric"]],
    sources.flatMap((source) => source.items.map((line) => `<tr><td>${originalOrderNumber(source)}</td><td>${source.merchant}${sub(source.owner)}</td>
    <td>${skus[line.sku].name}</td>${numeric(money(line.price, source.currency))}${numeric(`${line.quantity} 件`)}
    ${numeric(money(line.price * line.quantity, source.currency))}</tr>`))) : "";
  return detailsList(entries) + itemDetails(order.product, countryText(order.country), order.currency, order.items, "承接件数") + allocations;
}
