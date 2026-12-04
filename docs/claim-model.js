import { additionalCountrySources, HOUR, newClaimOrderNumber, products, sampleSources, shops, skus } from "./claim-data.js";

const entryReasons = new Set(["商家主动无法发货", "发货超时"]);
const sourceOrder = (a, b) => a.expiresAt - b.expiresAt || a.id.localeCompare(b.id);
export const groupKey = ({ product, country, currency }) => [product, country, currency].join("-");
const productKey = ({ product, currency }) => [product, currency].join("-");
export const lineKey = ({ sku, price }) => `${sku}-${price}`;
export const nowFor = (state) => Date.now() + state.offset;
export const isPending = (source, now) => !source.claimId && source.expiresAt > now;
const eligibleShop = (source, shop) => Boolean(shops[shop]) && source.merchantId !== shop
  && shops[shop].category === products[source.product].category[0];
export const totals = (lines) => lines.reduce((sum, line) => ({
  quantity: sum.quantity + line.quantity,
  amount: sum.amount + line.price * line.quantity,
}), { quantity: 0, amount: 0 });

export function enterPool(state, source) {
  const existing = state.sources.find((record) => record.id === source.id);
  if (existing || source.kind !== "original" || !entryReasons.has(source.reason)) {
    return { state, source: existing };
  }
  const record = { ...source, expiresAt: source.addedAt + 24 * HOUR };
  return { state: { ...state, sources: [...state.sources, record] }, source: record };
}

export function priceLines(sources) {
  const lines = new Map();
  for (const source of sources) {
    for (const item of source.items) {
      const key = lineKey(item);
      const quantity = item.quantity + (lines.get(key)?.quantity ?? 0);
      lines.set(key, { ...item, key, quantity });
    }
  }
  return [...lines.values()];
}

export function availableGroup(state, key, now, shop) {
  const sources = state.sources.filter((source) => groupKey(source) === key && isPending(source, now)
    && (!shop || eligibleShop(source, shop))).sort(sourceOrder);
  return {
    sources,
    lines: priceLines(sources),
    version: sources.map(({ id }) => id).join(","),
  };
}

function minTime(sources, field) {
  return Math.min(...sources.map((source) => source[field]));
}

export function poolGroups(state, shop, now) {
  const keys = new Set(state.sources
    .filter((source) => isPending(source, now) && eligibleShop(source, shop))
    .map(groupKey));
  return [...keys].map((key) => {
    const group = availableGroup(state, key, now, shop);
    const { product, country, currency, expiresAt } = group.sources[0];
    return {
      ...group, key, product, country, currency, expiresAt,
      paidAt: minTime(group.sources, "paidAt"), shipBy: minTime(group.sources, "shipBy"),
      similarity: products[product].similar[shop] ?? -1,
    };
  }).sort((a, b) => b.similarity - a.similarity || a.key.localeCompare(b.key));
}

export function countriesByQuantity(groups) {
  return [...groups].sort((a, b) => totals(b.lines).quantity - totals(a.lines).quantity || a.country.localeCompare(b.country));
}

export function groupProducts(groups) {
  const productsByKey = new Map();
  for (const group of groups) {
    const key = productKey(group);
    if (!productsByKey.has(key)) productsByKey.set(key, []);
    productsByKey.get(key).push(group);
  }
  return [...productsByKey].map(([key, sets]) => {
    const { product, currency, similarity } = sets[0];
    const sources = sets.flatMap((group) => group.sources).sort(sourceOrder);
    return {
      key, product, currency, similarity, sources, lines: priceLines(sources), countries: countriesByQuantity(sets),
      paidAt: minTime(sources, "paidAt"), shipBy: minTime(sources, "shipBy"), expiresAt: sources[0].expiresAt,
    };
  });
}

function allocate(sources, quantities) {
  const keys = [...quantities.keys()];
  const zero = keys.map(() => 0);
  const combinations = new Map([[zero.join(","), { amounts: zero, sources: [] }]]);
  // Visiting later records first lets an earlier source win each equal combination.
  for (const source of [...sources].reverse()) {
    const lines = priceLines([source]);
    if (lines.some((line) => !quantities.has(line.key))) continue;
    const added = keys.map((key) => lines.find((line) => line.key === key)?.quantity ?? 0);
    for (const combination of [...combinations.values()]) {
      const amounts = combination.amounts.map((quantity, index) => quantity + added[index]);
      combinations.set(amounts.join(","), { amounts, sources: [source, ...combination.sources] });
    }
  }
  const targets = [...quantities.values()];
  const match = combinations.get(targets.join(","));
  if (match) return { sources: match.sources };
  const distance = (amounts) => amounts.reduce((sum, amount, index) => sum + Math.abs(amount - targets[index]), 0);
  const choices = [...combinations.values()].filter(({ amounts }) => amounts.some((amount) => amount > 0))
    .sort((a, b) => distance(a.amounts) - distance(b.amounts)).slice(0, 4);
  return { choices };
}

function addClaim(state, sources, shop, requestId, now, status = "pending") {
  const id = `DEMO-C${state.nextOrder.toString().padStart(3, "0")}`;
  const number = newClaimOrderNumber(new Set(state.orders.map((order) => order.number)));
  const { product, country, currency } = sources[0];
  const order = {
    id, number, shop, requestId, product, country, currency, status,
    sourceIds: sources.map((source) => source.id),
    items: priceLines(sources), claimedAt: now, shipBy: minTime(sources, "shipBy"),
    shipping: ["shipped", "signed"].includes(status) ? shippingFor(id, now + HOUR) : undefined,
    refund: status === "cancelled" ? "处理中" : undefined,
  };
  const claimed = new Set(order.sourceIds);
  return {
    order,
    state: {
      ...state, nextOrder: state.nextOrder + 1, orders: [order, ...state.orders],
      sources: state.sources.map((source) => claimed.has(source.id) ? { ...source, claimId: id } : source),
    },
  };
}

export function initialState(now = Date.now()) {
  let state = { sources: [], orders: [], offset: 0, nextOrder: 1, generation: now, drafts: [] };
  for (const sample of sampleSources(now)) {
    const { orderStatus, ...source } = sample;
    const entered = enterPool(state, source);
    state = entered.state;
    if (orderStatus) state = addClaim(state, [entered.source], "b", source.id, now - 4 * HOUR, orderStatus).state;
  }
  return upgradeState(state, now);
}

export function upgradeState(state, now = nowFor(state)) {
  if ((state.dataVersion ?? 0) < 2) {
    for (const source of additionalCountrySources(now)) state = enterPool(state, source).state;
  }
  if (state.orders.every((order) => order.number)) {
    return state.dataVersion >= 3 ? state : { ...state, dataVersion: 3 };
  }

  const issued = new Set(state.orders.map((order) => order.number));
  const orders = state.orders.map((order) => {
    if (order.number) return order;
    const number = newClaimOrderNumber(issued);
    issued.add(number);
    return { ...order, number };
  });
  return { ...state, orders, dataVersion: 3 };
}

function allocateCountry(state, { key, version, entries }, shop, confirmation, now) {
  const group = availableGroup(state, key, now, shop);
  const fail = (error, code) => ({ state, group, error, code, key });
  const knownSources = state.sources.filter((source) => groupKey(source) === key);
  if (!knownSources.some((source) => eligibleShop(source, shop))) {
    return fail("当前店铺没有这组商品的接单资格。", "permission");
  }
  const previousIds = version.split(",").filter(Boolean);
  const expired = knownSources.some((source) => previousIds.includes(source.id) && !source.claimId && source.expiresAt <= now);
  if (version !== group.version || !group.sources.length) {
    const error = expired ? "原单已到期，可抢量已更新。请核对剩余数量后再确认。" : "可抢余量已变化，请核对最新数量后再确认。";
    return fail(error, expired ? "expired" : "conflict");
  }
  if (!entries.length) return fail("请至少勾选一项 SKU。", "quantity");
  const quantities = new Map();
  for (const { key: lineId, value } of entries) {
    const line = group.lines.find((item) => item.key === lineId);
    if (!line) return fail("所选 SKU 已无可抢余量，请取消勾选。", "quantity");
    if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > line.quantity) {
      return fail(`${skus[line.sku].name}请输入 1 至 ${line.quantity} 的整数。`, "quantity");
    }
    quantities.set(lineId, Number(value));
  }
  if (confirmation !== "确认接单") return fail("请输入「确认接单」后提交。", "confirmation");
  const allocation = allocate(group.sources, quantities);
  if (allocation.sources) return allocation;
  const labels = group.lines.filter((line) => quantities.has(line.key));
  const choices = allocation.choices.map(({ amounts }) => [...quantities.keys()].map((lineId, index) => {
    const line = labels.find((entry) => entry.key === lineId);
    return `${skus[line.sku].name}（€${(line.price / 100).toFixed(2)}）${amounts[index]} 件`;
  }).join(" + "));
  const hint = choices.length ? `可组合：${choices.join("；")}。` : "请检查是否还有同一原单里的其他价格行或 SKU 需要一起勾选。";
  return fail(`无法按完整原单组合所选数量。${hint}`, "allocation");
}

export function submitClaim(state, request, now) {
  const { shop, id, confirmation, generation } = request;
  const existing = state.orders.filter((order) => order.requestId === id && order.shop === shop).reverse();
  if (existing.length) return { state, order: existing[0], orders: existing, duplicate: true };
  if (generation !== state.generation) {
    return { state, error: "演示数据已重置，请返回后重新打开接单窗口。", code: "reset" };
  }
  const parts = request.parts ?? [request];
  if (!parts.length) return { state, error: "请至少勾选一项 SKU。", code: "quantity" };
  const keys = new Set();
  const allocations = [];
  for (const part of parts) {
    if (keys.has(part.key)) return { state, error: "目的国重复，请重新打开接单窗口。", code: "quantity" };
    keys.add(part.key);
    const allocation = allocateCountry(state, part, shop, confirmation, now);
    if (allocation.error) return allocation;
    allocations.push(allocation.sources);
  }
  if (allocations.some(([first]) => productKey(first) !== productKey(allocations[0][0]))) {
    return { state, error: "请一次承接同一商品和币种的订单。", code: "quantity" };
  }

  const orders = [];
  for (const sources of allocations) {
    const result = addClaim(state, sources, shop, id, now);
    state = result.state;
    orders.push(result.order);
  }
  return { state, order: orders[0], orders };
}

export function simulateCompetingClaim(state, request, now) {
  const { key, shop, entries } = request;
  const competitor = shop === "b" ? "c" : "b";
  const sources = availableGroup(state, key, now, shop).sources.filter((source) => eligibleShop(source, competitor));
  const selected = new Set(entries.map((entry) => entry.key));
  const source = sources.find((record) => record.items.some((line) => selected.has(lineKey(line)))) ?? sources[0];
  if (!source) {
    return { state, error: "当前没有其他合资格商家可承接的原单。" };
  }
  return addClaim(state, [source], competitor, request.id, now);
}

function shippingFor(id, shippedAt) {
  return { number: `DEMO-TRACK-${id.slice(-3)}`, carrier: "示例物流", shippedAt };
}

export function updateOrders(state, ids, shop, action, now) {
  const uniqueIds = [...new Set(ids)];
  const orders = uniqueIds.map((id) => state.orders.find((order) => order.id === id));
  if (!orders.length || orders.some((order) => order?.shop !== shop || order.status !== "pending")) {
    return { state, error: "所选订单状态已变化，请重新选择待发货订单。" };
  }
  const updated = action === "ship" ? "shipped" : "cancelled";
  return {
    state: {
      ...state,
      orders: state.orders.map((order) => uniqueIds.includes(order.id) ? {
        ...order, status: updated,
        shipping: action === "ship" ? shippingFor(order.id, now) : undefined,
        refund: action === "cancel" ? "处理中" : undefined,
        cancelledAt: action === "cancel" ? now : undefined,
      } : order),
    },
  };
}
