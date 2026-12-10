globalThis.ClaimViews = (() => {
  "use strict";

  const { countries, HOUR, merchantListings, originalOrderNumber, products, shops, sizeCharts, skus } = globalThis.ClaimData;
  const { isSkuActive, settlementFor, sourceSku, totals } = globalThis.ClaimModel;

  const statuses = { pending: "待发货", shipped: "已发货", signed: "已签收", cancelled: "已取消" };
  const myTabs = { all: "全部", ...statuses };
  const opsTabs = { pending: "待抢订单", claimed: "已抢订单", expired: "过期订单" };

  const formats = new Map();
  function money(amount, currency) {
    if (!formats.has(currency)) {
      formats.set(currency, new Intl.NumberFormat("en-IE", { style: "currency", currency }));
    }
    return formats.get(currency).format(amount / 100);
  }

  const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const calendar = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
  const time = (at) => clock.format(at);
  const date = (at) => calendar.format(at).replaceAll("/", "-");
  const stamp = (at) => `${date(at)} ${time(at)}`;
  const countryText = (code) => `${countries[code]} ${code}`;

  function fulfillmentDeadlineText(at, now) {
    const minutes = Math.ceil((at - now) / 60000);
    if (minutes <= 0) return "发货及物流上网时限已过";
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes % 1440 / 60);
    const remainder = minutes % 60;
    const duration = [days && `${days} 天`, hours && `${hours} 小时`, remainder && `${remainder} 分钟`].filter(Boolean).join(" ");
    return `请在 ${duration}内发货并完成物流上网`;
  }

  function fulfillmentDeadline(at, now) {
    return `<span class="fulfillment-deadline" data-fulfillment-by="${at}" title="截止时间 ${stamp(at)}">${fulfillmentDeadlineText(at, now)}</span>`;
  }

  function countdown(at, now) {
    const seconds = Math.ceil((at - now) / 1000);
    if (seconds <= 0) return "已过期";
    const span = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((value) => String(value).padStart(2, "0")).join(":");
    return at - now <= HOUR ? `即将到期 · ${span}` : span;
  }

  const countryOptions = Object.keys(countries).map((code) => [code, countryText(code)]);
  const shippingOptions = [["none", "暂无物流"], ["shipped", "运输中"], ["signed", "已签收"]];
  const yesNoOptions = [["yes", "是"], ["no", "否"]];
  const formatOptions = (options, placeholder = "全部") => `<option value="">${placeholder}</option>${options.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}`;

  const fields = {
    pool: [
      ["country", "目的地", countryOptions],
      ["remaining", "剩余时间", [["1", "1 小时内"], ["6", "1–6 小时"], ["24", "6 小时以上"]]],
      ["amountOrder", "抢单金额排序", [["desc", "从高到低"], ["asc", "从低到高"]], "按相似度"],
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
    orders: [
      ["order", "子订单号", "输入子订单号"], ["shop", "商家名称", "输入商家名称"],
      ["status", "发货状态", Object.entries(statuses)],
      ["sale", "商品销售类型", [["presale", "预售"], ["regular", "现货"]]],
      ["presale", "预售订单", yesNoOptions], ["claim", "抢单订单", yesNoOptions],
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

  function filterForm(mode) {
    const controls = fields[mode].map(([key, label, options, placeholder]) => {
      const control = Array.isArray(options)
        ? `<select name="${key}">${formatOptions(options, placeholder)}</select>`
        : options === "date" ? `<input type="date" name="${key}">`
          : `<input type="search" name="${key}" placeholder="${options}">`;
      return `<label class="field">${label}${control}</label>`;
    });
    const visibleCount = mode === "orders" ? controls.length : 4;
    const additional = controls.slice(visibleCount).join("");
    return `<div class="filter-grid">${controls.slice(0, visibleCount).join("")}</div>
      <div class="filter-actions"><button class="button button-primary" type="submit">查询</button>
      <button class="button button-secondary" type="reset">重置</button></div>
      ${additional ? `<details class="more-filters"><summary>更多筛选</summary><div class="filter-grid">${additional}</div></details>` : ""}`;
  }

  const includes = (value, search) => !search || value.toLowerCase().includes(search);
  const equals = (value, filter) => !filter || value === filter;
  const isClaimOrder = (order) => order.sourceIds.length > 0;

  function filterPool({ source }, filters, now) {
    const limit = Number(filters.remaining);
    const lower = { 1: 0, 6: 1, 24: 6 };
    const left = (source.expiresAt - now) / HOUR;
    return equals(source.country, filters.country)
      && (!limit || (left > lower[limit] && left <= limit));
  }

  function filterMine(order, filters) {
    return includes(order.number, filters.order) && equals(order.status, filters.status)
      && equals(order.shipping ? order.status : "none", filters.shipping)
      && equals(date(order.claimedAt), filters.date);
  }

  function filterSources(source, filters) {
    return includes(originalOrderNumber(source), filters.source) && includes(source.merchant, filters.merchant)
      && equals(source.reason, filters.reason) && equals(source.country, filters.country);
  }

  function filterClaimed(order, sources, filters) {
    return includes(order.number, filters.order) && includes(shops[order.shop].name, filters.shop)
      && equals(order.country, filters.country)
      && sources.some((source) => includes(originalOrderNumber(source), filters.source) && includes(source.merchant, filters.merchant));
  }

  function filterOpsOrder(order, filters) {
    const presale = Boolean(merchantListings[order.listingId]?.presale);
    return includes(order.number, filters.order) && includes(shops[order.shop].name, filters.shop)
      && equals(order.status, filters.status) && equals(presale ? "presale" : "regular", filters.sale)
      && equals(presale ? "yes" : "no", filters.presale)
      && equals(isClaimOrder(order) ? "yes" : "no", filters.claim);
  }

  const sub = (value) => `<span class="record-id">${value}</span>`;
  const escapeText = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const assetVersion = new URL(document.currentScript.src).search;
  const imagePath = (image) => `./assets/claim/${image}.png${assetVersion}`;
  const thumbnail = (image, size = 42) => `<img class="thumbnail" src="${imagePath(image)}" alt="" width="${size}" height="${size}">`;

  function listingPresale(listing) {
    if (!listing?.presale) return "";
    return `<div class="listing-presale"><span class="badge badge-pending">预售</span>${presalePeriod(listing)}</div>`;
  }

  function presalePeriod(listing) {
    if (!listing?.presale) return "";
    const { startsAt, endsAt } = listing.presale;
    return `<span class="presale-period" aria-label="预售起止时间"><time datetime="${startsAt}">${stamp(Date.parse(startsAt))}</time>
      <span>至</span> <time datetime="${endsAt}">${stamp(Date.parse(endsAt))}</time></span>`;
  }
  const skuNames = (lines) => lines.map((line) => `${skus[line.sku].name} × ${line.quantity}`).join("、");
  const numeric = (value) => `<td class="numeric">${value}</td>`;
  const columns = (labels) => labels.map((column) => {
    const [label, className] = Array.isArray(column) ? column : [column, ""];
    return `<th scope="col" class="${className}">${label}</th>`;
  }).join("");

  function productCell(productId, lines, { productCode, image = products[productId].image, listing, showCategory = true } = {}) {
    const product = products[productId];
    return `<div class="item-cell">${thumbnail(image)}<div>
      <span class="record-name">${product.name}</span>${productCode ? sub(`商品 ID ${productCode}`) : ""}${listingPresale(listing)}${sub(skuNames(lines))}
      ${showCategory ? sub(product.category.join(" › ")) : ""}</div></div>`;
  }

  function button(label, action, id, style = "text") {
    return `<button class="button button-${style}" type="button" data-action="${action}" data-id="${id}">${label}</button>`;
  }
  const actionCell = (...buttons) => `<td class="action-cell"><div class="row-actions">${buttons.join("")}</div></td>`;
  const selectionBox = (id, label, checked) => `<input type="checkbox" data-select="${id}" aria-label="${label}"${checked ? " checked" : ""}>`;
  const deadline = (at, now) => `<span class="time-left" data-deadline="${at}" data-urgent="${at - now <= HOUR}">${countdown(at, now)}</span>`;
  function destinationText(source) {
    const { region, city, district, postalCode } = source.destination;
    return `<strong>${countryText(source.country)}</strong>${sub(escapeText(region))}${sub(`${escapeText(city)} · ${escapeText(district)}`)}${sub(`邮编 ${escapeText(postalCode)}`)}`;
  }

  function originalSkuSummary({ source, original }, preview = false) {
    const product = products[source.product];
    const sku = skus[original.sku];
    const image = thumbnail(sku.image, preview ? 88 : 80);
    return `<div class="original-sku">
      ${preview ? skuPreviewButton(source, original.sku, image) : image}
      <div>
        <span class="record-name">${product.name}</span>${sub(`${sku.name} × ${orderQuantity(original.quantity)}`)}
        ${orderAmount(source)}
      </div>
    </div>`;
  }

  function orderQuantity(quantity) {
    return `<strong class="order-quantity${quantity >= 2 ? " quantity-highlight" : ""}">${quantity}</strong> 件`;
  }

  function orderAmount(source) {
    const amount = money(source.income, source.currency);
    return `<details class="order-amount">
      <summary aria-label="订单金额 ${amount}，查看说明"><span>订单金额</span><span class="order-amount-icon" aria-hidden="true">?</span>
        <strong class="order-amount-value">${amount}</strong></summary>
      <p>订单金额按原订单扣除店铺券及平台优惠后的金额计算。抢单后，平台不会额外发放任何补贴。</p>
    </details>`;
  }

  function skuPreviewButton(source, sku, image) {
    return `<button type="button" class="sku-image-button" data-action="sku-preview" data-id="${source.id}"
      data-sku="${sku}" data-product="${source.product}" aria-label="放大查看 ${products[source.product].name} ${skus[sku].name} 图片">${image}</button>`;
  }

  function skuChoices(listing, selected, requiredQuantity) {
    return listing.skus.map((id) => {
      const sku = skus[id];
      const active = isSkuActive(listing, id);
      const { stock } = listing.skuAvailability[id];
      return `<label class="sku-choice">
        <input type="radio" name="fulfillment-sku" value="${id}"${!active ? " disabled" : id === selected ? " checked" : ""}>
        ${thumbnail(sku.image, 76)}
        <span>${sku.name}</span>
        <span class="badge ${active ? "badge-active" : "badge-inactive"}">${active ? "在架" : "已下架"}</span>
        <span class="sku-stock${active && stock < requiredQuantity ? " sku-stock-short" : ""}">库存 ${stock === undefined ? "—" : `${stock} 件`}</span>
      </label>`;
    }).join("");
  }

  function galleryImage(src, label) {
    return `<figure class="comparison-figure"><img src="${imagePath(src)}" alt="${label}" width="288" height="288">
      <figcaption>${label}</figcaption></figure>`;
  }

  function comparisonDetails({ source, original, listing }) {
    const sourceSkuInfo = skus[original.sku];
    const originalName = products[source.product].name;
    const listingName = products[listing.product].name;
    return `<div class="comparison-grid">
      <section class="comparison-original">
        <h3>原订单 SKU</h3>
        ${galleryImage(sourceSkuInfo.image, `${originalName} · ${sourceSkuInfo.name}`)}
        ${sizeChart(source.product, [original.sku])}
      </section>
      <section class="comparison-catalog">
        <h3>本店匹配商品</h3>
        <p class="comparison-name">${listingName} ${sub(`商品 ID ${listing.id}`)}</p>
        ${listingGallery(listing, true)}
      </section>
    </div>`;
  }

  function sizeChart(productId, skuIds) {
    const chart = sizeCharts[productId];
    const available = skuIds.filter((id) => chart?.sizes[id]);
    if (!available.length) return "";
    return `<figure class="size-chart">
      <figcaption><strong>尺码图</strong><span>示例尺寸 · cm</span></figcaption>
      <table aria-label="SKU 尺寸（厘米）">
        <thead><tr><th scope="col">规格</th>${chart.measures.map((measure) => `<th scope="col">${measure}</th>`).join("")}</tr></thead>
        <tbody>${available.map((id) => `<tr><th scope="row"><span class="size-chart-sku">${thumbnail(skus[id].image, 28)}${skus[id].name}</span></th>
          ${chart.sizes[id].map((value) => `<td>${value}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
    </figure>`;
  }

  function listingGallery(listing, includeSizeChart = false) {
    const name = products[listing.product].name;
    return `<h4>全部 SKU</h4>
      <div class="comparison-gallery">${listing.skus.map((id) => galleryImage(skus[id].image, skus[id].name)).join("")}</div>
      ${includeSizeChart ? sizeChart(listing.product, listing.skus) : ""}
      <h4>主图</h4>${galleryImage(listing.image, `${name}主图`)}
      <h4>详情图</h4>${galleryImage(listing.detail, `${name}详情图`)}`;
  }

  function skuImagePreview(productId, skuId) {
    const product = products[productId];
    const sku = skus[skuId];
    return `<figure class="sku-preview">
      <img src="${imagePath(sku.image)}" alt="${product.name}，${sku.name}" width="288" height="288">
      <figcaption>${product.name}</figcaption>
    </figure>`;
  }

  function orderStatusBadge(order) {
    const classes = { pending: "badge-pending", shipped: "badge-active", signed: "badge-info", cancelled: "badge-inactive" };
    return `<span class="badge ${classes[order.status]}">${statuses[order.status]}</span>`;
  }

  function shippingSummary(order, linkTracking) {
    const number = order.shipping && escapeText(order.shipping.number);
    const tracking = order.shipping && (linkTracking ? button(number, "logistics", order.id) : number);
    return tracking ? sub(`${tracking} · ${order.status === "signed" ? "已签收" : "运输中"}`) : sub("—");
  }

  function statusCell(order, linkTracking = false) {
    return orderStatusBadge(order) + shippingSummary(order, linkTracking);
  }

  function settlementCell(order) {
    const settlement = settlementFor(order);
    if (!settlement) return "";
    const settled = settlement.status === "settled";
    return `<span class="badge ${settled ? "badge-active" : "badge-pending"}">${settled ? "已结算" : "待结算"}</span>
      ${sub(`${settled ? "结算" : "待结算"} ${date(settlement.date)}`)}`;
  }

  const amountCell = (items, currency, income) => {
    const amount = totals(items);
    return numeric(`${money(income ?? amount.amount, currency)}${sub(`${amount.quantity} 件`)}`);
  };

  function destinationSalePrice({ salePrice, shippingFees }, destination) {
    if (destination === "DE") return salePrice;
    const germanFee = shippingFees?.DE;
    const destinationFee = shippingFees?.[destination];
    if ([salePrice, germanFee, destinationFee].every(Number.isSafeInteger)) {
      return salePrice - germanFee + destinationFee;
    }
  }

  function profitLossAmount({ source, original, listing }) {
    const price = destinationSalePrice(listing, source.country);
    if (source.currency === listing.currency && [source.income, price, original.quantity].every(Number.isSafeInteger)) {
      return source.income - price * original.quantity;
    }
  }

  function listingPrices(listing, destination) {
    const { salePrice, currency, shippingFees } = listing;
    const format = (value) => Number.isSafeInteger(value) ? money(value, currency) : "—";
    return {
      germanPrice: format(salePrice), germanShipping: format(shippingFees?.DE),
      destinationShipping: format(shippingFees?.[destination]), destinationPrice: format(destinationSalePrice(listing, destination)),
    };
  }

  function matchingPriceCell(offer) {
    const { source: { country: destination }, listing } = offer;
    const prices = listingPrices(listing, destination);
    const entries = [["德国销售价格", prices.germanPrice], ["德国运费", prices.germanShipping]];
    if (destination !== "DE") {
      const country = countries[destination];
      entries.push([`${country}运费`, prices.destinationShipping], [`${country}销售价格`, prices.destinationPrice]);
    }
    const profitLoss = profitLossAmount(offer);
    const display = Number.isSafeInteger(profitLoss)
      ? `${profitLoss > 0 ? "+" : ""}${money(profitLoss, listing.currency)}` : "—";
    return `<td><dl class="match-price">${entries.map(([label, amount]) =>
      `<dt>${label}</dt><dd>${amount}</dd>`).join("")}
      <dt class="match-profit" title="按原单收入减去目的国销售价格乘以件数估算">盈亏金额</dt>
      <dd class="match-profit" data-profit-loss="${Math.sign(profitLoss)}">${display}</dd></dl></td>`;
  }

  function tableHead(mode) {
    const sets = {
      pool: [["商品 / 规格", "product-column"], ["图片匹配", "similar-column"], ["匹配商品价格", "match-price-column"], ["目的地", "destination-column"],
        ["抢单 / 发货时限", "time-column"], ["操作", "action-cell"]],
      mine: [[selectionBox("page", "选择本页待发货订单", false), "selection-cell"], ["承接单 / 接单时间", "order-column"],
        ["商品 / 规格", "product-column"], "目的国", ["金额 / 件数", "numeric"], ["发货 / 物流", "shipping-column"],
        ["结算", "settlement-column"], ["操作", "action-cell"]],
      pending: [["原订单号", "source-order-column"], ["原单商品/类目", "product-column"], ["原商家", "merchant-column"],
        ["入池原因", "source-reason-column"], ["可抢单商品", "claimable-products-column"], ["目的国", "source-country-column"],
        ["剩余金额 / 件数", "numeric"], ["截止 / 剩余时间", "time-column"], ["操作", "action-cell"]],
      expired: [["原订单号", "source-order-column"], ["原商家", "merchant-column"], "入池原因", ["商品 / 类目", "product-column"], "目的国",
        ["过期金额 / 件数", "numeric"], ["到期时间", "time-column"], "退款状态", ["操作", "action-cell"]],
      orders: [["子订单号", "order-column ops-order-number"], ["商家名称", "merchant-column"], ["商品 ID", "ops-product-code"],
        ["商品", "ops-order-product"], "规格", ["数量", "numeric"], ["收入金额", "numeric"], ["操作", "action-cell"]],
    };
    if (mode !== "claimed") return `<tr>${columns(sets[mode])}</tr>`;
    return `<tr class="grouped-head"><th scope="col" rowspan="2" class="product-column">SKU 对比 / 目的国</th>
      <th scope="colgroup" colspan="2">来源</th><th scope="colgroup" colspan="2">承接</th>
      <th scope="colgroup" colspan="2">履约</th><th scope="col" rowspan="2" class="action-cell">操作</th></tr>
      <tr>${columns(["原订单", "原商家", ["承接单 / 接单时间", "order-column"], ["金额 / 件数", "numeric"],
        ["最晚上网时间", "time-column"], ["发货 / 物流", "shipping-column"]])}</tr>`;
  }

  function poolRow(offer, now) {
    const { source, listing, similarity } = offer;
    return `<tr><td>${originalSkuSummary(offer, true)}</td>
      <td><div class="item-cell">${thumbnail(listing.image, 50)}<div>
        <strong>${similarity}%</strong>${sub(`商品 ID ${listing.id}`)}${listingPresale(listing)}
        ${button("对比图片", "compare-images", source.id)}
      </div></div></td>
      ${matchingPriceCell(offer)}
      <td class="destination-cell">${destinationText(source)}</td>
      <td>${deadline(source.expiresAt, now)}${fulfillmentDeadline(source.shipBy, now)}</td>
      ${actionCell(button("查看详情", "pool-detail", source.id), button("立即抢单", "claim", source.id, "primary"))}</tr>`;
  }

  function reminderItems(offers) {
    return offers.map(({ source, original }) => `<li class="reminder-item">
      ${thumbnail(skus[original.sku].image, 36)}
      <div><span class="record-name">${products[source.product].name}</span>
        ${sub(`${skus[original.sku].name} × ${original.quantity} 件 · ${countryText(source.country)}`)}
      </div>
      <strong class="reminder-income">${money(source.income, source.currency)}</strong>
    </li>`).join("");
  }

  function mineActions(order, actionStyle = "text") {
    if (order.status === "pending") return [button("标记发货", "ship", order.id, actionStyle), button("取消订单", "cancel", order.id, "delete")];
    if (order.status === "shipped" && order.shipping) return [button("修改单号", "tracking", order.id, actionStyle)];
    return [];
  }

  function mineRow(order, selected, now) {
    const pending = order.status === "pending";
    const productCode = order.listingId ?? products[order.product].id;
    const image = order.listingId ? skus[order.items[0].sku].image : undefined;
    return `<tr><td class="selection-cell">${pending ? selectionBox(order.id, `选择 ${order.number}`, selected) : ""}</td>
      <td><span class="record-name">${order.number}</span>${sub(stamp(order.claimedAt))}</td>
      <td>${productCell(order.product, order.items, { productCode, image, listing: merchantListings[order.listingId], showCategory: false })}</td><td>${countryText(order.country)}</td>
      ${amountCell(order.items, order.currency)}<td class="shipping-cell">${statusCell(order, true)}${pending ? fulfillmentDeadline(order.shipBy, now) : ""}
      ${order.refund ? sub(`模拟退款 · ${order.refund}`) : ""}</td><td>${settlementCell(order)}</td>${actionCell(...mineActions(order))}</tr>`;
  }

  function appPoolCard({ source, original, listing, similarity }, now) {
    const product = products[source.product];
    const sku = skus[original.sku];
    return `<article class="app-order-card">
      <header class="app-card-header">
        <span class="app-destination">${countryText(source.country)}</span>
        <span class="app-countdown">剩余 ${deadline(source.expiresAt, now)}</span>
      </header>
      <div class="app-product">${skuPreviewButton(source, original.sku, thumbnail(sku.image, 68))}
        <div><h3>${product.name}</h3><span>${sku.name} · ${orderQuantity(original.quantity)}</span></div>
      </div>
      <div class="app-card-metrics">
        ${orderAmount(source)}
        <div class="app-match"><span>相似度 <strong>${similarity}%</strong></span>${sub(`商品 ID ${listing.id}`)}${listingPresale(listing)}</div>
      </div>
      ${fulfillmentDeadline(source.shipBy, now)}
      <footer class="app-card-actions">${button("对比图片", "compare-images", source.id)}${button("查看详情", "pool-detail", source.id)}
        ${button("立即抢单", "claim", source.id, "primary")}</footer>
    </article>`;
  }

  function appMineCard(order, selected, now) {
    const product = products[order.product];
    const listing = merchantListings[order.listingId];
    const image = listing ? skus[order.items[0].sku].image : product.image;
    const settlement = settlementCell(order);
    return `<article class="app-order-card">
      <header class="app-card-header app-mine-header">
        <div><strong class="app-order-number">${order.number}</strong>${sub(stamp(order.claimedAt))}</div>${orderStatusBadge(order)}
      </header>
      <div class="app-product">${thumbnail(image, 64)}<div><h3>${product.name}</h3>
        <span>${skuNames(order.items)} · ${countryText(order.country)}</span>
        ${sub(`商品 ID ${order.listingId ?? product.id}`)}${listingPresale(listing)}</div>
      </div>
      <div class="app-card-metrics">
        <div><span class="app-caption">承接金额</span><strong class="app-price">${money(totals(order.items).amount, order.currency)}</strong></div>
        ${settlement ? `<div class="app-settlement">${settlement}</div>` : ""}
      </div>
      <div class="app-order-shipping">${order.status === "pending" ? fulfillmentDeadline(order.shipBy, now) : ""}
        ${order.shipping ? shippingSummary(order, true) : ""}${order.refund ? sub(`模拟退款 · ${order.refund}`) : ""}</div>
      <footer class="app-card-actions">
        ${order.status === "pending" ? `<label class="app-order-select">${selectionBox(order.id, `选择 ${order.number}`, selected)}选择</label>` : ""}
        ${button("查看详情", "claimed-detail", order.id)}${mineActions(order, "primary").reverse().join("")}
      </footer>
    </article>`;
  }

  const claimablePreviewCount = 5;

  function claimableProductList(matches) {
    if (!matches.length) return '<p class="claimable-products-empty">暂无可抢单商品</p>';
    const items = matches.map(([id]) => {
      const { name, owner } = shops[merchantListings[id].shop];
      return `<li><strong>${id}</strong><span>${name}</span><span>${owner}</span></li>`;
    });
    return `<ul class="claimable-product-list">${items.join("")}</ul>`;
  }

  function sourceRow(source, mode, now, claimable = []) {
    const expired = mode === "expired";
    const lines = sourceLines(source);
    const number = originalOrderNumber(source);
    const splitAt = Math.ceil(number.length / 2);
    const numberText = expired || number.length <= 12 ? escapeText(number)
      : `${escapeText(number.slice(0, splitAt))}<br>${escapeText(number.slice(splitAt))}`;
    const product = `<td>${productCell(source.product, lines, { productCode: products[source.product].id })}</td>`;
    const preview = expired ? "" : `<td>${claimableProductList(claimable.slice(0, claimablePreviewCount))}
      ${button("查看详情", "claimable-products", source.id)}</td>`;
    return `<tr><td><span class="record-name">${numberText}</span></td>
      ${expired ? "" : product}<td>${source.merchant}${sub(source.owner)}</td>
      <td>${source.reason}</td>${expired ? product : preview}<td>${countryText(source.country)}</td>
      ${amountCell(lines, source.currency, source.income)}<td>${stamp(source.expiresAt)}${expired ? "" : sub(deadline(source.expiresAt, now))}</td>
      ${expired ? '<td><span class="badge badge-inactive">待处理</span></td>' : ""}
      ${actionCell(button("查看详情", "source-detail", source.id))}</tr>`;
  }

  function claimedSkuImages(items, title) {
    const names = [...new Set(items.map(({ sku }) => sku))];
    return `<div><strong>${title}</strong>${names.length ? names.map((sku) =>
      `<figure>${thumbnail(skus[sku].image, 88)}<figcaption>${skus[sku].name}</figcaption></figure>`).join("") : sub("暂无 SKU")}</div>`;
  }

  function claimedRow(order, sources) {
    return `<tr><td><span class="record-name">${products[order.product].name}</span>${sub(countryText(order.country))}
      <div class="claimed-sku-pair">${claimedSkuImages(sources.flatMap(sourceLines), "原单 SKU")}${claimedSkuImages(order.items, "抢单 SKU")}</div></td>
      <td>${sources.map(originalOrderNumber).join("<br>")}</td>
      <td>${[...new Set(sources.map(({ merchant }) => merchant))].join("<br>")}</td>
      <td><span class="record-name">${order.number}</span>${sub(shops[order.shop].name)}${sub(stamp(order.claimedAt))}</td>
      ${amountCell(order.items, order.currency)}<td>${stamp(order.shipBy)}</td><td>${statusCell(order)}</td>
      ${actionCell(button("查看详情", "claimed-detail", order.id))}</tr>`;
  }

  function orderDeadline(label, at) {
    return `<div class="ops-order-deadline"><span>${label}</span>
      <time datetime="${new Date(at).toISOString()}">${stamp(at)}</time></div>`;
  }

  function opsOrderRow(order, sources) {
    const product = products[order.product];
    const amount = totals(order.items);
    const listing = merchantListings[order.listingId];
    // The sample shows a three-day gap. The demo only stores the tracking deadline.
    const demoDispatchBy = order.shipBy - 3 * 24 * HOUR;
    return `<tr class="ops-order-summary"><td colspan="8"><div class="ops-order-meta">
      <span>原订单 <strong>${sources.map(originalOrderNumber).join("、") || "—"}</strong></span>
      <span>接单时间 <strong>${stamp(order.claimedAt)}</strong></span>
      <span>目的国 <strong>${countryText(order.country)}</strong></span>
      <span>发货状态 <strong>${statuses[order.status]}</strong></span>
    </div></td></tr>
    <tr>
      <td class="ops-order-number">
        <div class="ops-order-badges"${!isClaimOrder(order) && !listing?.presale ? " hidden" : ""}>
          ${isClaimOrder(order) ? '<span class="badge">抢单订单</span>' : ""}
          ${listing?.presale ? '<span class="badge">预售订单</span>' : ""}
        </div>
        <span class="record-name">${order.number}</span>
        <div class="ops-order-deadlines">
          ${orderDeadline("最晚发货日", demoDispatchBy)}
          ${orderDeadline("最晚上网日", order.shipBy)}
        </div>
      </td>
      <td>${shops[order.shop].name}</td>
      <td><strong>${order.listingId ?? product.id}</strong>${presalePeriod(listing)}</td>
      <td><div class="item-cell">${thumbnail(skus[order.items[0].sku].image)}<span>${product.name}</span></div></td>
      <td>${order.items.map(({ sku }) => skus[sku].name).join("、")}</td>
      ${numeric(`${amount.quantity} 件`)}${numeric(money(amount.amount, order.currency))}
      ${actionCell(button("查看详情", "claimed-detail", order.id))}
    </tr>`;
  }

  function detailsList(entries) {
    return `<dl class="detail-grid">${entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
  }

  function detailTable(title, labels, rows) {
    return `<section class="detail-section"><h3>${title}</h3>
      <div class="table-scroll" role="region" aria-label="${title}" tabindex="0"><table><thead><tr>${columns(labels)}</tr></thead>
      <tbody>${rows.join("")}</tbody></table></div></section>`;
  }

  function claimableSourceSummary(source) {
    const product = products[source.product];
    const original = sourceSku(source);
    const sku = skus[original?.sku];
    return `<section class="claim-original claimable-source">
      <h3>原单商品</h3>
      <div class="original-sku">${thumbnail(sku?.image ?? product.image, 80)}<div>
        <span class="record-name">${product.name}</span>
        ${detailsList([
          ["SKU 规格", sku?.name ?? "—"], ["数量", `${totals(source.items).quantity} 件`],
          ["抢单金额", money(source.income, source.currency)], ["目的国", countryText(source.country)],
        ])}
      </div></div>
    </section>`;
  }

  function claimableProductTable(source, matches) {
    if (!matches.length) return '<p class="claimable-products-empty">暂无可抢单商品</p>';
    const destination = source.country;
    const rows = matches.map(([id]) => {
      const listing = merchantListings[id];
      const { name, owner } = shops[listing.shop];
      const prices = listingPrices(listing, destination);
      let salePrice = prices.germanPrice;
      let shipping = `<div>德国 ${prices.germanShipping}</div>`;
      if (destination !== "DE") {
        const country = countries[destination];
        salePrice += sub(`${country} ${prices.destinationPrice}`);
        shipping += `<div>${country} ${prices.destinationShipping}</div>`;
      }
      return `<tr><td>${thumbnail(listing.image, 48)}</td><td><strong>${id}</strong></td><td>${name}${sub(owner)}</td>
        ${numeric(salePrice)}<td class="claimable-shipping">${shipping}</td>
        <td><span class="badge" data-listing-status="${id}"></span></td>
        ${actionCell(button("商品详情", "claimable-listing-detail", id))}</tr>`;
    });
    return detailTable("可抢单商品明细", [["主图", "claimable-image-column"], ["商品 ID", "claimable-id-column"],
      "店铺 / 负责小二", ["销售价格", "numeric"], ["国家运费", "claimable-shipping"], "状态（实时）", ["操作", "action-cell"]], rows);
  }

  function claimableListingDetails(listing) {
    const { name, owner } = shops[listing.shop];
    return detailsList([["商品 ID", listing.id], ["店铺名称", name], ["负责小二", owner],
      ["销售价格", money(listing.salePrice, listing.currency)]])
      + `<section class="comparison-catalog">${listingGallery(listing)}</section>`;
  }

  function itemDetails(productId, destination, currency, lines, quantityLabel, showCategory = true) {
    return `<div class="detail-product">${productCell(productId, lines, { image: lines.length === 1 ? skus[lines[0].sku].image : undefined, showCategory })}${sub(destination)}</div>
      ${detailTable("SKU 明细", ["SKU / 规格", [quantityLabel, "numeric"], ["收入金额", "numeric"]],
        lines.map((line) => `<tr><td><div class="item-cell">${thumbnail(skus[line.sku].image)}${skus[line.sku].name}</div></td>
        ${numeric(`${line.quantity} 件`)}${numeric(money(totals([line]).amount, currency))}</tr>`))}`;
  }

  function poolDetails(offer, now) {
    const { source, listing } = offer;
    const { coupon, promotion } = source.discounts;
    return originalSkuSummary(offer) + detailsList([
      ["原订单号", originalOrderNumber(source)], ["目的地", destinationText(source)], ["本店匹配商品 ID", listing.id],
      ["抢单截止时间", stamp(source.expiresAt)], ["发货及物流上网", fulfillmentDeadline(source.shipBy, now)],
      ["优惠券抵扣", money(coupon, source.currency)], ["活动优惠", money(promotion, source.currency)],
    ]);
  }

  function sourceLines(source) {
    const original = sourceSku(source);
    return original ? [{ ...original, amount: source.income }] : source.items;
  }

  function sourceDetails(source, now) {
    return detailsList([
      ["原订单号", originalOrderNumber(source)], ["原商家 / 负责人", `${source.merchant} / ${source.owner}`], ["入池原因", source.reason],
      ["商品 ID", products[source.product].id],
      ["支付时间", stamp(source.paidAt)], ["入池时间", stamp(source.addedAt)], ["到期时间", stamp(source.expiresAt)],
      ["最晚上网时间", stamp(source.shipBy)], ["抢单状态", source.claimId ? "已承接" : source.expiresAt <= now ? "已过期 · 模拟退款待处理" : "待抢"],
    ]) + itemDetails(source.product, countryText(source.country), source.currency, sourceLines(source), "原单数量");
  }

  function orderDetails(order, sources, merchantNow) {
    const merchant = merchantNow !== undefined;
    const entries = [["承接订单号", order.number], ["承接商家", shops[order.shop].name],
      ["接单时间", stamp(order.claimedAt)]];
    if (!merchant) entries.push(["最晚上网时间", stamp(order.shipBy)]);
    else if (order.status === "pending") entries.push(["发货及物流上网", fulfillmentDeadline(order.shipBy, merchantNow)]);
    entries.push(["履约状态", statusCell(order)]);
    if (order.listingId) entries.push(["承接商品 ID", order.listingId + listingPresale(merchantListings[order.listingId])]);
    if (order.refund) entries.push(["模拟退款", order.refund]);
    const allocations = sources ? detailTable("原单分配明细", ["原订单", "原商家 / 负责人", "SKU / 规格",
      ["数量", "numeric"], ["收入金额", "numeric"]],
      sources.flatMap((source) => sourceLines(source).map((line) => `<tr><td>${originalOrderNumber(source)}</td><td>${source.merchant}${sub(source.owner)}</td>
        <td>${skus[line.sku].name}</td>${numeric(`${line.quantity} 件`)}
        ${numeric(money(totals([line]).amount, source.currency))}</tr>`))) : "";
    return detailsList(entries) + itemDetails(order.product, countryText(order.country), order.currency, order.items, "承接件数", !merchant) + allocations;
  }

  return {
    statuses, myTabs, opsTabs, money, date,
    stamp, countryText, countdown, fulfillmentDeadline, fulfillmentDeadlineText, filterForm, filterPool,
    filterMine, filterSources, filterClaimed, filterOpsOrder, sub, escapeText, listingPresale,
    thumbnail, destinationText, originalSkuSummary, skuChoices, comparisonDetails,
    skuImagePreview, tableHead, poolRow, reminderItems, mineRow, appPoolCard, appMineCard,
    sourceRow, claimableSourceSummary, claimableProductTable, claimableListingDetails, claimedRow, opsOrderRow, detailsList, itemDetails, poolDetails,
    sourceDetails, orderDetails,
  };
})();
