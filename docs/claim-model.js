globalThis.ClaimModel = (() => {
  "use strict";

  const {
    additionalCountrySources, HOUR, merchantListings, newClaimOrderNumber, profitableSampleSource, randomizeDemoQuantity, sampleSources,
    shops, skus, withDeliveryDetails, withDemoListingMatches, withSourceDetails,
  } = globalThis.ClaimData;

  const entryReasons = new Set(["商家主动无法发货", "发货超时"]);
  const nowFor = (state) => Date.now() + state.offset;
  const isPending = (source, now) => !source.claimId && source.expiresAt > now;
  const isListingActive = (state, id) => state.listingStatuses?.[id] !== "inactive";
  const isSkuActive = (listing, sku) => listing.skuAvailability[sku]?.active === true;
  const totals = (lines) => lines.reduce((sum, line) => ({
    quantity: sum.quantity + line.quantity,
    amount: sum.amount + (line.amount ?? line.price * line.quantity),
  }), { quantity: 0, amount: 0 });

  function sourceSku(source) {
    const sku = source.items[0]?.sku;
    if (!Object.hasOwn(skus, sku)
        || source.items.some((line) => line.sku !== sku || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)) return null;
    const { quantity } = totals(source.items);
    return Number.isSafeInteger(quantity) ? { sku, quantity } : null;
  }

  function enterPool(state, source) {
    const existing = state.sources.find((record) => record.id === source.id);
    if (existing || source.kind !== "original" || !entryReasons.has(source.reason) || !sourceSku(source)) {
      return { state, source: existing };
    }
    const record = withSourceDetails({ ...source, expiresAt: source.addedAt + 24 * HOUR });
    return { state: { ...state, sources: [...state.sources, record] }, source: record };
  }

  function claimableMatches(source) {
    if (!sourceSku(source)) return [];
    return Object.entries(source.matches)
      .filter(([id]) => merchantListings[id] && merchantListings[id].shop !== source.merchantId)
      .sort(([firstId, firstScore], [secondId, secondScore]) => secondScore - firstScore || firstId.localeCompare(secondId));
  }

  function offerFor(state, source, shop) {
    const match = claimableMatches(source).find(([id]) => {
      const listing = merchantListings[id];
      return listing.shop === shop && isListingActive(state, id) && listing.skus.some((sku) => isSkuActive(listing, sku));
    });
    if (!match) return;
    const original = sourceSku(source);
    const [listingId, similarity] = match;
    return {
      source, original, similarity, listing: merchantListings[listingId],
      version: [source.expiresAt, source.shipBy, source.income, original.sku, original.quantity, listingId].join("/"),
    };
  }

  function poolOrders(state, shop, now) {
    return state.sources.filter((source) => isPending(source, now)).map((source) => offerFor(state, source, shop))
      .filter(Boolean)
      .sort((a, b) => b.similarity - a.similarity || a.source.expiresAt - b.source.expiresAt || a.source.id.localeCompare(b.source.id));
  }

  function unusedOrderNumber(state) {
    return newClaimOrderNumber(new Set([...state.orders.map((order) => order.number), ...state.sources.map((source) => source.id)]));
  }

  function simulateOrderPush(state, shop, now) {
    const matches = state.sources.filter((source) => source.id.startsWith("DEMO-S"))
      .map((source) => offerFor(state, source, shop)).filter(Boolean);
    if (!matches.length) return { state };
    const template = matches[Math.floor(Math.random() * matches.length)];
    const { claimId, ...sample } = randomizeDemoQuantity(template.source, template.original);
    return enterPool(state, {
      ...sample, id: unusedOrderNumber(state), addedAt: now, paidAt: now - HOUR,
      dispatchBy: now + 26 * HOUR, shipBy: now + 28 * HOUR,
    });
  }

  function addClaim(state, offer, sku, requestId, now, status = "pending") {
    const id = `DEMO-C${state.nextOrder.toString().padStart(3, "0")}`;
    const number = unusedOrderNumber(state);
    const { source, listing, original } = offer;
    const { country, currency, product, shipBy } = source;
    const order = {
      id, number, shop: listing.shop, listingId: listing.id, requestId, product, country, currency, status,
      sourceIds: [source.id], items: [{ sku, quantity: original.quantity, amount: source.income }], claimedAt: now, shipBy,
      shipping: ["shipped", "signed"].includes(status) ? shippingFor(id, now + HOUR) : undefined,
      refund: status === "cancelled" ? "处理中" : undefined,
    };
    return {
      order,
      state: {
        ...state, nextOrder: state.nextOrder + 1, orders: [order, ...state.orders],
        sources: state.sources.map((record) => record.id === source.id ? { ...record, claimId: id } : record),
      },
    };
  }

  function initialState(now = Date.now()) {
    let state = { sources: [], orders: [], offset: 0, nextOrder: 1, generation: now, drafts: [] };
    for (const sample of sampleSources(now)) {
      const { orderStatus, ...source } = sample;
      const entered = enterPool(state, source);
      state = entered.state;
      if (orderStatus) {
        const offer = offerFor(state, entered.source, "b");
        state = addClaim(state, offer, offer.original.sku, source.id, now - 4 * HOUR, orderStatus).state;
      }
    }
    return upgradeState(state, now);
  }

  function upgradeState(state, now = nowFor(state)) {
    if ((state.dataVersion ?? 0) < 2) {
      for (const source of additionalCountrySources(now)) state = enterPool(state, source).state;
    }
    if ((state.dataVersion ?? 0) < 4) {
      state = { ...state, dataVersion: 4, sources: state.sources.map((source) => withSourceDetails(source, Boolean(source.claimId))) };
    }
    if (state.dataVersion < 5) {
      const sources = state.sources.map((source) => {
        const original = isPending(source, now) && sourceSku(source);
        return original ? randomizeDemoQuantity(source, original) : source;
      });
      state = { ...state, dataVersion: 5, sources };
    }
    if (state.dataVersion < 6) {
      state = { ...state, dataVersion: 6, sources: state.sources.map(withDemoListingMatches) };
    }
    if (state.dataVersion < 7) {
      state = { ...state, dataVersion: 7, sources: state.sources.map(withDeliveryDetails) };
    }
    if (state.dataVersion < 8) {
      state = enterPool(state, { ...profitableSampleSource(now), id: unusedOrderNumber(state) }).state;
      state = { ...state, dataVersion: 8 };
    }
    if (state.orders.every((order) => order.number)) return state;

    const issued = new Set([...state.orders.map((order) => order.number), ...state.sources.map((source) => source.id)]);
    const orders = state.orders.map((order) => {
      if (order.number) return order;
      const number = newClaimOrderNumber(issued);
      issued.add(number);
      return { ...order, number };
    });
    return { ...state, orders };
  }

  function submitClaim(state, { shop, id, generation, sourceId, version, sku, confirmation }, now) {
    const existing = state.orders.find((order) => order.requestId === id && order.shop === shop);
    if (existing) return { state, order: existing, duplicate: true };
    const fail = (error, code, offer) => ({ state, error, code, offer });
    if (generation !== state.generation) return fail("演示数据已重置，请返回列表重新选择订单。", "unavailable");

    const source = state.sources.find((record) => record.id === sourceId);
    if (!source || source.claimId) return fail("这笔订单已不可抢，请返回列表查看其他订单。", "unavailable");
    if (source.expiresAt <= now) return fail("这笔订单已到期，请返回列表查看其他订单。", "unavailable");
    const offer = offerFor(state, source, shop);
    if (!offer) return fail("本店当前没有匹配这笔订单的同款商品。", "unavailable");
    if (offer.version !== version) return fail("订单信息已变化。请核对最新信息后重新确认。", "changed", offer);
    if (!offer.listing.skus.includes(sku)) return fail("请选择一个用于履约的 SKU。", "sku");
    if (!isSkuActive(offer.listing, sku)) return fail("该 SKU 已下架，请选择其他在架 SKU。", "sku");
    if (confirmation !== "确认接单") return fail("请输入「确认接单」后提交。", "confirmation");

    return addClaim(state, offer, sku, id, now);
  }

  function simulateCompetingClaim(state, { sourceId, shop, id }, now) {
    const source = state.sources.find((record) => record.id === sourceId);
    const other = source && isPending(source, now)
      ? Object.keys(shops).filter((key) => key !== shop).map((key) => offerFor(state, source, key)).find(Boolean)
      : null;
    if (!other) return { state, error: "当前没有其他匹配商家可承接这笔订单。" };
    const sku = isSkuActive(other.listing, other.original.sku) ? other.original.sku
      : other.listing.skus.find((id) => isSkuActive(other.listing, id));
    return addClaim(state, other, sku, id, now);
  }

  function shippingFor(id, shippedAt) {
    return { number: `DEMO-TRACK-${id.slice(-3)}`, carrier: "示例物流", shippedAt };
  }

  function settlementFor(order) {
    if (order.status === "cancelled") return null;
    if (order.status === "signed") return { status: "settled", date: order.shipping.shippedAt + 2 * HOUR };
    return { status: "pending", date: (order.shipping?.shippedAt ?? order.shipBy) + 7 * 24 * HOUR };
  }

  function updateTrackingNumber(state, id, shop, value, previousNumber) {
    const order = state.orders.find((record) => record.id === id);
    if (!order || order.shop !== shop || order.status !== "shipped" || !order.shipping || order.shipping.number !== previousNumber) {
      return { state, error: "物流单号或订单状态已变化，请返回列表后重新选择。" };
    }
    const number = value.trim();
    if (!number || number.length > 64) return { state, error: "请输入 1–64 个字符的物流单号。" };
    if (number === previousNumber) return { state };
    return {
      state: {
        ...state,
        orders: state.orders.map((record) => record.id === id ? { ...record, shipping: { ...record.shipping, number } } : record),
      },
    };
  }

  function updateOrders(state, ids, shop, action, now) {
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

  return {
    nowFor, isPending, isListingActive, isSkuActive, totals, sourceSku, enterPool,
    poolOrders, claimableMatches, simulateOrderPush, initialState, upgradeState, submitClaim,
    simulateCompetingClaim, settlementFor, updateTrackingNumber, updateOrders,
  };
})();
