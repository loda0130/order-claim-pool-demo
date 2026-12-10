(() => {
  "use strict";

  const specs = new URL("https://raw.githubusercontent.com/loda0130/order-claim-pool-demo/main/specs/");

  async function read(name) {
    const response = await fetch(new URL(name, specs), {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("暂时无法读取仓库公开版本，请稍后重试。");
    return response.text();
  }

  globalThis.PublicProjectDocuments = {
    read,
    imageUrl: (name) => new URL(`references/prd-images/${name}`, specs),
  };
})();
