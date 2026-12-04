export const HOUR = 60 * 60 * 1000;

export const shops = {
  b: { name: "示例商家 B", category: "家居生活" },
  c: { name: "示例商家 C", category: "家居生活" },
  d: { name: "示例商家 D", category: "运动户外" },
};

export const countries = { DE: "德国", FR: "法国", ES: "西班牙", IT: "意大利" };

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

export function originalOrderNumber({ id }) {
  const suffix = originalOrderSuffixes.get(id);
  return suffix ? orderNumberPrefix + suffix : id;
}

export function newClaimOrderNumber(issued) {
  const possibilities = 100_000;
  const start = Math.floor(Math.random() * possibilities);
  for (let offset = 0; offset < possibilities; offset += 1) {
    const suffix = String((start + offset) % possibilities).padStart(5, "0");
    const number = orderNumberPrefix + suffix;
    if (!reservedSuffixes.has(suffix) && !issued.has(number)) return number;
  }
  throw new Error("No claim order numbers are available");
}

export const products = {
  cup: { id: "81230001", name: "便携保温杯", category: ["家居生活", "餐饮具", "保温杯"], image: "cup-white", similar: { b: 98, c: 93 } },
  box: { id: "81230002", name: "双层密封饭盒", category: ["家居生活", "餐饮具", "饭盒"], image: "box", similar: { b: 91, c: 96 } },
  glass: { id: "81230003", name: "耐热玻璃水杯", category: ["家居生活", "餐饮具", "玻璃杯"], image: "glass", similar: { b: 87, c: 82 } },
  bowl: { id: "81230004", name: "素色陶瓷碗", category: ["家居生活", "餐饮具", "碗碟"], image: "bowl", similar: { b: 82, c: 89 } },
  tray: { id: "81230005", name: "竹制收纳托盘", category: ["家居生活", "居家收纳", "托盘"], image: "tray", similar: { b: 76, c: 78 } },
  jar: { id: "81230006", name: "密封储物罐", category: ["家居生活", "居家收纳", "储物罐"], image: "jar", similar: { b: 73 } },
  towel: { id: "81230007", name: "棉质方巾", category: ["家居生活", "家纺", "方巾"], image: "towel", similar: {} },
  rope: { id: "81230008", name: "可调节训练跳绳", category: ["运动户外", "健身训练", "跳绳"], image: "rope", similar: { d: 95 } },
};

export const skus = {
  white: { name: "白色 / 500ml", image: "cup-white" },
  blue: { name: "蓝色 / 750ml", image: "cup-blue" },
  ivory: { name: "奶白 / 双层", image: "box" },
  clear: { name: "透明 / 300ml", image: "glass" },
  ceramic: { name: "米白 / 直径 15cm", image: "bowl" },
  bamboo: { name: "原木色 / 中号", image: "tray" },
  jar: { name: "透明 / 500ml", image: "jar" },
  cotton: { name: "浅灰 / 30cm", image: "towel" },
  rope: { name: "深蓝 / 2.8m", image: "rope" },
};

export const similarSpecs = {
  cup: "灰绿 / 500ml",
  box: "浅粉 / 双层",
  glass: "雾灰 / 300ml",
  bowl: "浅绿 / 直径 15cm",
  tray: "浅木色 / 中号",
  jar: "雾白 / 500ml",
  rope: "紫灰 / 2.8m",
};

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

export const sampleSources = (now) => makeSources(samples, now);
export const additionalCountrySources = (now) => makeSources(countrySamples, now);

function makeSources(records, now) {
  return records.map(([number, product, country, hoursLeft, items, orderStatus], index) => {
    const expiresAt = now + Math.round(hoursLeft * HOUR);
    const addedAt = expiresAt - 24 * HOUR;
    return {
      id: `DEMO-S${number.toString().padStart(3, "0")}`,
      kind: "original", product, country, currency: "EUR", addedAt, expiresAt,
      paidAt: addedAt - 6 * HOUR, shipBy: expiresAt + 4 * HOUR,
      merchantId: ["a", "e", "f"][index % 3],
      merchant: `示例商家 ${["A", "E", "F"][index % 3]}`,
      owner: ["林同学", "周同学", "方同学"][index % 3],
      reason: index % 2 ? "商家主动无法发货" : "发货超时",
      items: items.map(([sku, price, quantity]) => ({ sku, price, quantity })),
      orderStatus,
    };
  });
}
