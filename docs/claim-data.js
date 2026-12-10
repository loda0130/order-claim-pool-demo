globalThis.ClaimData = (() => {
  "use strict";

  const HOUR = 60 * 60 * 1000;

  const shops = {
    b: { name: "示例商家 B", category: "家居生活", owner: "林同学" },
    c: { name: "示例商家 C", category: "家居生活", owner: "周同学" },
    d: { name: "示例商家 D", category: "运动户外", owner: "方同学" },
  };

  const countries = { DE: "德国", FR: "法国", ES: "西班牙", IT: "意大利" };

  // Keep displayed order numbers stable for existing browser data.
  const orderNumberPrefix = "G202612030319048024";
  const originalOrderSuffixes = new Map([
    ["DEMO-S011", "64602"], ["DEMO-S012", "64428"], ["DEMO-S013", "48805"],
    ["DEMO-S014", "12095"], ["DEMO-S015", "82128"], ["DEMO-S016", "32452"],
    ["DEMO-S017", "77772"], ["DEMO-S018", "65480"], ["DEMO-S019", "82514"],
    ["DEMO-S020", "56253"], ["DEMO-S021", "26984"], ["DEMO-S022", "14698"],
    ["DEMO-S023", "98016"], ["DEMO-S024", "48451"], ["DEMO-S025", "53607"],
    ["DEMO-S026", "67701"], ["DEMO-S027", "41270"], ["DEMO-S028", "90400"],
  ]);
  const reservedSuffixes = new Set(originalOrderSuffixes.values());

  function originalOrderNumber({ id }) {
    const suffix = originalOrderSuffixes.get(id);
    return suffix ? orderNumberPrefix + suffix : id;
  }

  function newClaimOrderNumber(issued) {
    const possibilities = 100_000;
    const start = Math.floor(Math.random() * possibilities);
    for (let offset = 0; offset < possibilities; offset += 1) {
      const suffix = String((start + offset) % possibilities).padStart(5, "0");
      const number = orderNumberPrefix + suffix;
      if (!reservedSuffixes.has(suffix) && !issued.has(number)) return number;
    }
    throw new Error("No claim order numbers are available");
  }

  const products = {
    cup: { id: "81230001", name: "便携保温杯", category: ["家居生活", "餐饮具", "保温杯"], image: "cup-white" },
    box: { id: "81230002", name: "双层密封饭盒", category: ["家居生活", "餐饮具", "饭盒"], image: "box" },
    glass: { id: "81230003", name: "耐热玻璃水杯", category: ["家居生活", "餐饮具", "玻璃杯"], image: "glass" },
    bowl: { id: "81230004", name: "素色陶瓷碗", category: ["家居生活", "餐饮具", "碗碟"], image: "bowl" },
    tray: { id: "81230005", name: "竹制收纳托盘", category: ["家居生活", "居家收纳", "托盘"], image: "tray" },
    jar: { id: "81230006", name: "密封储物罐", category: ["家居生活", "居家收纳", "储物罐"], image: "jar" },
    towel: { id: "81230007", name: "棉质方巾", category: ["家居生活", "家纺", "方巾"], image: "towel" },
    rope: { id: "81230008", name: "可调节训练跳绳", category: ["运动户外", "健身训练", "跳绳"], image: "rope" },
  };

  const skus = {
    white: { name: "白色 / 500ml", image: "cup-white" },
    blue: { name: "蓝色 / 750ml", image: "cup-blue" },
    ivory: { name: "奶白 / 双层", image: "box" },
    clear: { name: "透明 / 300ml", image: "glass" },
    ceramic: { name: "米白 / 直径 15cm", image: "bowl" },
    bamboo: { name: "原木色 / 中号", image: "tray" },
    jar: { name: "透明 / 500ml", image: "jar" },
    cotton: { name: "浅灰 / 30cm", image: "towel" },
    rope: { name: "深蓝 / 2.8m", image: "rope" },
    sage: { name: "灰绿 / 500ml", image: "match-cup" },
    blush: { name: "浅粉 / 双层", image: "match-box" },
    frosted: { name: "雾灰 / 300ml", image: "match-glass" },
    greenBowl: { name: "浅绿 / 直径 15cm", image: "match-bowl" },
    violetRope: { name: "紫灰 / 2.8m", image: "match-rope" },
  };

  const listingSamples = [
    ["83210001", "b", "cup", "match-cup", ["white", "blue", "sage"], 899],
    ["83220001", "c", "cup", "cup-blue", ["white", "blue"], 949],
    ["83210002", "b", "box", "match-box", ["ivory", "blush"], 799],
    ["83220002", "c", "box", "box", ["ivory", "blush"], 849],
    ["83210003", "b", "glass", "match-glass", ["clear", "frosted"], 599],
    ["83210004", "b", "bowl", "match-bowl", ["ceramic", "greenBowl"], 649],
    ["83210005", "b", "tray", "match-tray", ["bamboo"], 1099],
    ["83210006", "b", "jar", "match-jar", ["jar"], 899],
    ["83230008", "d", "rope", "match-rope", ["rope", "violetRope"], 749],
    ["83210007", "b", "cup", "match-cup", ["white", "sage"], 929],
    ["83210008", "b", "cup", "cup-blue", ["white", "blue"], 979],
    ["83220007", "c", "cup", "match-cup", ["white"], 899],
    ["83220008", "c", "cup", "cup-blue", ["white", "blue"], 1029],
  ];

  // Illustrative dimensions in centimetres.
  const sizeCharts = {
    cup: { measures: ["杯身直径", "高度"], sizes: { white: [7.2, 19], blue: [7.8, 24], sage: [7.2, 19] } },
    box: { measures: ["长度", "高度"], sizes: { ivory: [18, 11], blush: [18, 11] } },
    glass: { measures: ["杯口直径", "高度"], sizes: { clear: [7, 10], frosted: [7, 10] } },
    bowl: { measures: ["碗口直径", "高度"], sizes: { ceramic: [15, 6], greenBowl: [15, 6] } },
    tray: { measures: ["长度", "宽度"], sizes: { bamboo: [28, 19] } },
    jar: { measures: ["罐身直径", "高度"], sizes: { jar: [8, 13] } },
    towel: { measures: ["长度", "宽度"], sizes: { cotton: [30, 30] } },
    rope: { measures: ["绳长", "手柄长度"], sizes: { rope: [280, 14], violetRope: [280, 14] } },
  };

  const demoShippingByShop = {
    b: { DE: 199, FR: 249, ES: 299, IT: 279 },
    c: { DE: 229, FR: 269, ES: 319, IT: 299 },
    d: { DE: 179, FR: 229, ES: 279, IT: 249 },
  };
  const demoStock = {
    "83210001": { white: 0, blue: 1, sage: 8 }, "83220001": { white: 6, blue: 3 },
    "83210002": { ivory: 1, blush: 4 }, "83220002": { ivory: 5, blush: 2 },
    "83210003": { clear: 4, frosted: 2 }, "83210004": { ceramic: 5, greenBowl: 1 },
    "83210005": { bamboo: 3 }, "83210006": { jar: 4 }, "83230008": { rope: 6, violetRope: 2 },
    "83210007": { white: 2, sage: 4 }, "83210008": { white: 5, blue: 3 },
    "83220007": { white: 8 }, "83220008": { white: 3, blue: 2 },
  };
  const demoOffShelfSku = { "83210002": "blush" };
  const merchantListings = Object.fromEntries(listingSamples.map(([id, shop, product, image, options, salePrice]) => [
    id, {
      id, shop, product, image, skus: options, detail: `detail-${product}`,
      salePrice, currency: "EUR", shippingFees: demoShippingByShop[shop],
      skuAvailability: Object.fromEntries(options.map((sku) => [sku, { stock: demoStock[id]?.[sku], active: demoOffShelfSku[id] !== sku }])),
    },
  ]));

  // Recorded same-product results from the simulated image matching at cancellation.
  const matchesBySku = {
    white: { "83210001": 98, "83220001": 96 },
    blue: { "83210001": 97, "83220001": 94 },
    ivory: { "83210002": 94, "83220002": 98 },
    clear: { "83210003": 93 },
    ceramic: { "83210004": 92 },
    bamboo: { "83210005": 90 },
    jar: { "83210006": 89 },
    rope: { "83230008": 96 },
  };

  // One fictional source has extra lower-ranked listings to demonstrate the full-list dialog.
  function withDemoListingMatches(source) {
    if (source.id !== "DEMO-S011") return source;
    const extraMatches = { "83210007": 93, "83220007": 92, "83210008": 91, "83220008": 90 };
    return { ...source, matches: { ...extraMatches, ...source.matches } };
  }

  // Illustrative routing areas and order-level coupon / promotion amounts, in cents.
  const areas = {
    DE: ["巴伐利亚州", "慕尼黑", "米尔贝茨霍芬区", "80807"],
    FR: ["布列塔尼大区", "坎佩尔", "凯尔方特恩区", "29000"],
    ES: ["加利西亚自治区", "圣地亚哥-德孔波斯特拉", "丰蒂尼亚斯区", "15707"],
    IT: ["拉齐奥大区", "罗马", "蒙特韦尔德区", "00152"],
  };
  const differentAreas = {
    "DEMO-S012": ["石勒苏益格-荷尔斯泰因州", "韦斯特兰", "叙尔特岛", "25980"],
    "DEMO-S027": ["科西嘉大区", "阿雅克肖", "老城区", "20000"],
  };
  const sourceDiscounts = {
    "DEMO-S011": [500, 450],
    "DEMO-S012": [100, 300],
    "DEMO-S013": [250, 0],
    "DEMO-S014": [100, 0],
    "DEMO-S015": [150, 200],
    "DEMO-S016": [100, 40],
    "DEMO-S017": [200, 75],
    "DEMO-S019": [0, 160],
    "DEMO-S021": [300, 100],
    "DEMO-S022": [0, 150],
    "DEMO-S025": [200, 400],
    "DEMO-S026": [100, 0],
    "DEMO-S027": [0, 225],
    "DEMO-S028": [50, 0],
    "DEMO-S029": [150, 100],
  };

  function withSourceDetails(source, historical = false) {
    const [region, city, district, postalCode] = differentAreas[source.id] ?? areas[source.country] ?? ["—", "—", "—", "—"];
    const gross = source.items.reduce((sum, { price, quantity }) => sum + price * quantity, 0);
    const [coupon, promotion] = historical ? [0, 0] : sourceDiscounts[source.id] ?? [0, 0];
    const discounts = source.discounts ?? { coupon, promotion };
    return withDeliveryDetails({
      ...source,
      destination: source.destination ?? { region, city, district, postalCode },
      discounts,
      income: source.income ?? gross - discounts.coupon - discounts.promotion,
      matches: source.matches ?? matchesBySku[source.items[0]?.sku] ?? {},
    });
  }

  function withDeliveryDetails(source) {
    return {
      ...source,
      dispatchBy: source.dispatchBy ?? source.shipBy - 2 * HOUR,
      destination: { streetAddress: "示例街 18 号", ...source.destination },
    };
  }

  function randomizeDemoQuantity(source, original) {
    if (!originalOrderSuffixes.has(source.id)) return source;
    const quantity = 1 + Math.floor(Math.random() * 3);
    const gross = source.items.reduce((sum, line) => sum + line.price * line.quantity, 0);
    const price = Math.round(gross / original.quantity);
    const coupon = Math.round(source.discounts.coupon * quantity / original.quantity);
    const promotion = Math.round(source.discounts.promotion * quantity / original.quantity);
    return {
      ...source,
      items: [{ sku: original.sku, price, quantity }],
      discounts: { coupon, promotion },
      income: price * quantity - coupon - promotion,
    };
  }

  // The two white sources share an expiry to exercise the order-number tie break.
  const samples = [
    [11, "cup", "DE", 2.3, [["white", 800, 10]]],
    [12, "cup", "DE", 2.3, [["white", 800, 10]]],
    [13, "cup", "DE", 3.5, [["blue", 900, 6]]],
    [14, "box", "FR", 5, [["ivory", 700, 2]], "shipped"],
    [15, "box", "FR", 5, [["ivory", 700, 4]]],
    [16, "glass", "ES", 0.2, [["clear", 530, 3]]],
    [17, "bowl", "IT", 9, [["ceramic", 460, 4], ["ceramic", 490, 2]]],
    [18, "tray", "DE", 12, [["bamboo", 950, 6]]],
    [19, "jar", "FR", 17, [["jar", 780, 3]]],
    [20, "towel", "DE", 15, [["cotton", 350, 8]]],
    [21, "rope", "DE", 7, [["rope", 660, 5]]],
    [22, "box", "ES", -0.5, [["ivory", 700, 3]]],
    [23, "glass", "DE", 6, [["clear", 530, 2]], "signed"],
    [24, "tray", "FR", 8, [["bamboo", 950, 2]], "cancelled"],
  ];

  const countrySamples = [
    [25, "cup", "FR", 4, [["white", 800, 8]]],
    [26, "cup", "IT", 6, [["white", 800, 5]]],
    [27, "cup", "FR", 4, [["blue", 900, 4]]],
    [28, "cup", "IT", 6, [["blue", 900, 2]]],
  ];

  const sampleSources = (now) => makeSources(samples, now);
  const additionalCountrySources = (now) => makeSources(countrySamples, now);

  function profitableSampleSource(now) {
    const [source] = makeSources([[29, "cup", "FR", 24, [["white", 1450, 2]]]], now);
    return { ...source, matches: { "83210001": 99, "83220001": 97 } };
  }

  function makeSources(records, now) {
    return records.map(([number, product, country, hoursLeft, items, orderStatus], index) => {
      const expiresAt = now + Math.round(hoursLeft * HOUR);
      const addedAt = expiresAt - 24 * HOUR;
      return withSourceDetails({
        id: `DEMO-S${number.toString().padStart(3, "0")}`,
        kind: "original", product, country, currency: "EUR", addedAt, expiresAt,
        paidAt: addedAt - 6 * HOUR, shipBy: expiresAt + 4 * HOUR,
        merchantId: ["a", "e", "f"][index % 3],
        merchant: `示例商家 ${["A", "E", "F"][index % 3]}`,
        owner: ["林同学", "周同学", "方同学"][index % 3],
        reason: index % 2 ? "商家主动无法发货" : "发货超时",
        items: items.map(([sku, price, quantity]) => ({ sku, price, quantity })),
        orderStatus,
      });
    });
  }

  return {
    HOUR, shops, countries, originalOrderNumber, newClaimOrderNumber,
    products, skus, merchantListings, sizeCharts, withSourceDetails, withDeliveryDetails, withDemoListingMatches, randomizeDemoQuantity,
    sampleSources, additionalCountrySources, profitableSampleSource,
  };
})();
